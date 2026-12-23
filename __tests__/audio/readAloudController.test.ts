import type {
  SpeakPagePayload,
  TtsMediaSessionEventName,
  TtsMediaSessionEvents,
  VoiceOption,
} from "../../modules/tts-media-session";
import {
  createReadAloudController,
  MACHINE_AUDIO_DISCLAIMER,
  type ReadAloudBridge,
} from "@/audio/readAloudController";
import type { PageTextEntry } from "@/types/contracts";

function createMockBridge() {
  const listeners = new Map<
    TtsMediaSessionEventName,
    Set<(...args: unknown[]) => void>
  >();

  const speakCalls: SpeakPagePayload[] = [];
  const rateCalls: number[] = [];
  let pauseCalls = 0;
  let resumeCalls = 0;
  let stopCalls = 0;
  let activeSubCount = 0;

  const voices: VoiceOption[] = [
    { id: "en-us-1", name: "Samantha", language: "en-US" },
  ];

  const bridge: ReadAloudBridge = {
    async speakPage(payload) {
      speakCalls.push(payload);
    },
    async pause() {
      pauseCalls += 1;
    },
    async resume() {
      resumeCalls += 1;
    },
    async stop() {
      stopCalls += 1;
    },
    async setRate(rate) {
      rateCalls.push(rate);
    },
    async getVoices() {
      return voices;
    },
    addListener<K extends TtsMediaSessionEventName>(
      eventName: K,
      cb: TtsMediaSessionEvents[K]
    ) {
      let bucket = listeners.get(eventName);
      if (!bucket) {
        bucket = new Set();
        listeners.set(eventName, bucket);
      }
      const fn = cb as (...args: unknown[]) => void;
      bucket.add(fn);
      activeSubCount += 1;
      return {
        remove: () => {
          if (bucket?.delete(fn)) {
            activeSubCount -= 1;
          }
        },
      };
    },
  };

  function emit<K extends TtsMediaSessionEventName>(
    eventName: K,
    ...args: Parameters<TtsMediaSessionEvents[K]>
  ) {
    const bucket = listeners.get(eventName);
    if (!bucket) return;
    for (const cb of bucket) {
      cb(...args);
    }
  }

  return {
    bridge,
    emit,
    getSpeakCalls: () => speakCalls,
    getRateCalls: () => rateCalls,
    getPauseCalls: () => pauseCalls,
    getResumeCalls: () => resumeCalls,
    getStopCalls: () => stopCalls,
    getActiveSubCount: () => activeSubCount,
  };
}

const SAMPLE_PAGES: PageTextEntry[] = [
  {
    n: 1,
    provenance: "ocr",
    text: "Automated license plate reader subscription agreement.",
  },
  {
    n: 2,
    provenance: "ocr",
    text: "Data retention period is thirty days.",
  },
  {
    n: 3,
    provenance: "ocr",
    text: "Signed by municipal procurement officer.",
  },
];

describe("readAloudController", () => {
  it("exposes the mandatory machine-read audio disclaimer", () => {
    const mock = createMockBridge();
    const controller = createReadAloudController(mock.bridge);

    expect(MACHINE_AUDIO_DISCLAIMER).toBe(
      "Machine-read audio. Verify quotes against the original document."
    );
    expect(controller.getState().disclaimer).toBe(MACHINE_AUDIO_DISCLAIMER);

    controller.dispose();
  });

  it("refuses documents without OCR text and sets an honest error", async () => {
    const mock = createMockBridge();
    const controller = createReadAloudController(mock.bridge);

    const loaded = controller.loadDocument(
      "un-ocred-scan",
      "Un-OCR'd Scan",
      []
    );
    expect(loaded).toBe(false);

    const state = controller.getState();
    expect(state.status).toBe("error");
    expect(state.totalPages).toBe(0);
    expect(state.error).toContain("OCR");
    expect(state.disclaimer).toBe(MACHINE_AUDIO_DISCLAIMER);

    await controller.play();
    expect(mock.getSpeakCalls()).toHaveLength(0);

    const blankLoaded = controller.loadDocument("blank-ocr", "Blank OCR", [
      { n: 1, provenance: "ocr", text: "   \n " },
    ]);
    expect(blankLoaded).toBe(false);
    expect(controller.getState().status).toBe("error");

    controller.dispose();
  });

  it("supports play, pause, resume, and stop transitions", async () => {
    const mock = createMockBridge();
    const controller = createReadAloudController(mock.bridge);

    expect(
      controller.loadDocument(
        "flock-safety-contract",
        "Flock Safety Contract",
        SAMPLE_PAGES
      )
    ).toBe(true);

    await controller.play();
    expect(controller.getState().status).toBe("playing");
    expect(controller.getState().currentPage).toBe(1);
    expect(mock.getSpeakCalls()).toEqual([
      {
        text: SAMPLE_PAGES[0].text,
        title: "Flock Safety Contract",
        page: 1,
        totalPages: 3,
        rate: 1.0,
        voiceId: undefined,
      },
    ]);

    await controller.pause();
    expect(controller.getState().status).toBe("paused");
    expect(mock.getPauseCalls()).toBe(1);

    await controller.resume();
    expect(controller.getState().status).toBe("playing");
    expect(mock.getResumeCalls()).toBe(1);

    await controller.stop();
    expect(controller.getState().status).toBe("idle");
    expect(mock.getStopCalls()).toBe(1);

    controller.dispose();
  });

  it("stops after endPage when one is given (this page only)", async () => {
    const mock = createMockBridge();
    const controller = createReadAloudController(mock.bridge);
    controller.loadDocument({ slug: "s", title: "T", pages: SAMPLE_PAGES, startPage: 2, endPage: 2 });
    await controller.play(2);
    expect(controller.getState().currentPage).toBe(2);
    mock.emit("onPageFinished", { page: 2 });
    await Promise.resolve();
    expect(controller.getState().status).toBe("idle");
    expect(mock.getSpeakCalls()).toHaveLength(1);

    // A later load without endPage reads on again.
    controller.loadDocument({ slug: "s", title: "T", pages: SAMPLE_PAGES, startPage: 1 });
    await controller.play(1);
    mock.emit("onPageFinished", { page: 1 });
    await Promise.resolve();
    expect(controller.getState().currentPage).toBe(2);
    expect(controller.getState().status).toBe("playing");
  });

  it("auto-advances pages on onPageFinished and stops cleanly after the last page", async () => {
    const mock = createMockBridge();
    const controller = createReadAloudController(mock.bridge);

    controller.loadDocument(
      "flock-safety-contract",
      "Flock Safety Contract",
      SAMPLE_PAGES
    );

    await controller.play();
    expect(controller.getState().currentPage).toBe(1);

    // Stale event for wrong page is ignored
    mock.emit("onPageFinished", { page: 2 });
    await Promise.resolve();
    expect(controller.getState().currentPage).toBe(1);

    // Page 1 finishes -> advances to page 2
    mock.emit("onPageFinished", { page: 1 });
    await Promise.resolve();
    expect(controller.getState().currentPage).toBe(2);
    expect(controller.getState().status).toBe("playing");
    expect(mock.getSpeakCalls()).toHaveLength(2);
    expect(mock.getSpeakCalls()[1].page).toBe(2);

    // Page 2 finishes -> advances to page 3
    mock.emit("onPageFinished", { page: 2 });
    await Promise.resolve();
    expect(controller.getState().currentPage).toBe(3);
    expect(mock.getSpeakCalls()).toHaveLength(3);

    // Page 3 (last) finishes -> transitions to idle
    mock.emit("onPageFinished", { page: 3 });
    await Promise.resolve();
    expect(controller.getState().status).toBe("idle");
    expect(controller.getState().currentPage).toBe(3);

    controller.dispose();
  });

  it("handles lock-screen remote next, prev, pause, and play events", async () => {
    const mock = createMockBridge();
    const controller = createReadAloudController(mock.bridge);

    controller.loadDocument(
      "flock-safety-contract",
      "Flock Safety Contract",
      SAMPLE_PAGES
    );

    await controller.play();
    expect(controller.getState().currentPage).toBe(1);

    mock.emit("onRemoteNextPage");
    await Promise.resolve();
    expect(controller.getState().currentPage).toBe(2);
    expect(controller.getState().status).toBe("playing");

    mock.emit("onRemotePrevPage");
    await Promise.resolve();
    expect(controller.getState().currentPage).toBe(1);
    expect(controller.getState().status).toBe("playing");

    mock.emit("onRemotePause");
    await Promise.resolve();
    expect(controller.getState().status).toBe("paused");
    expect(mock.getPauseCalls()).toBe(1);

    mock.emit("onRemotePlay");
    await Promise.resolve();
    expect(controller.getState().status).toBe("playing");
    expect(mock.getResumeCalls()).toBe(1);

    controller.dispose();
  });

  it("clamps playback rate between 0.5 and 2.0 and cleans up subscriptions on dispose", async () => {
    const mock = createMockBridge();
    const controller = createReadAloudController(mock.bridge);

    expect(mock.getActiveSubCount()).toBe(7);

    await controller.setRate(0.1);
    expect(controller.getState().rate).toBe(0.5);

    await controller.setRate(4.0);
    expect(controller.getState().rate).toBe(2.0);

    await controller.setRate(Number.NaN);
    expect(controller.getState().rate).toBe(1.0);

    expect(mock.getRateCalls()).toEqual([0.5, 2.0, 1.0]);

    controller.dispose();
    expect(mock.getActiveSubCount()).toBe(0);
  });

  it("ends the native session when speech fails", async () => {
    const mock = createMockBridge();
    const controller = createReadAloudController(mock.bridge);
    controller.loadDocument("contract", "Contract", SAMPLE_PAGES);
    await controller.play();
    const before = mock.getStopCalls();
    mock.emit("onError", { message: "Speech failed." });
    expect(controller.getState()).toMatchObject({ status: "error", error: "Speech failed." });
    expect(mock.getStopCalls()).toBe(before + 1);
    controller.dispose();
  });

  it("speaks the page again after the paused service ended itself", async () => {
    const mock = createMockBridge();
    const controller = createReadAloudController(mock.bridge);
    controller.loadDocument("contract", "Contract", SAMPLE_PAGES);
    await controller.play(2);
    await controller.pause();
    mock.emit("onStopped");
    expect(controller.getState()).toMatchObject({ status: "idle", currentPage: 2 });
    await controller.play();
    // A resume would reach a service that no longer has the text.
    expect(mock.getResumeCalls()).toBe(0);
    expect(mock.getSpeakCalls().map((c) => c.page)).toEqual([2, 2]);
    controller.dispose();
  });
});
