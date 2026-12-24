import type { PageTextEntry } from "../types/contracts";
import {
  addListener,
  getVoices as nativeGetVoices,
  pause as nativePause,
  resume as nativeResume,
  setRate as nativeSetRate,
  speakPage as nativeSpeakPage,
  stop as nativeStop,
  type SpeakPagePayload,
  type TtsMediaSessionEventName,
  type TtsMediaSessionEvents,
  type VoiceOption,
} from "../../modules/tts-media-session";

export const MACHINE_AUDIO_DISCLAIMER =
  "Machine-read audio. Verify quotes against the original document.";

export type ReadAloudStatus = "idle" | "playing" | "paused" | "error";

export interface ReadAloudState {
  status: ReadAloudStatus;
  slug: string | null;
  title: string;
  currentPage: number;
  totalPages: number;
  rate: number;
  voiceId: string | null;
  error: string | null;
  disclaimer: string;
}

export interface BridgeSubscription {
  remove(): void;
}

export interface ReadAloudBridge {
  speakPage(payload: SpeakPagePayload): Promise<void>;
  pause(): Promise<void>;
  resume(): Promise<void>;
  stop(): Promise<void>;
  setRate(rate: number): Promise<void>;
  getVoices(): Promise<VoiceOption[]>;
  addListener<K extends TtsMediaSessionEventName>(
    eventName: K,
    cb: TtsMediaSessionEvents[K]
  ): BridgeSubscription;
}

export interface LoadDocumentOptions {
  slug: string;
  title: string;
  pages: PageTextEntry[];
  startPage?: number;
  /** Stop after this page instead of reading to the end (e.g. "this page only"). */
  endPage?: number;
}

export interface ReadAloudController {
  loadDocument(
    slug: string,
    title: string,
    pages: PageTextEntry[],
    startPage?: number
  ): boolean;
  loadDocument(options: LoadDocumentOptions): boolean;
  play(startPage?: number): Promise<void>;
  pause(): Promise<void>;
  resume(): Promise<void>;
  stop(): Promise<void>;
  nextPage(): Promise<void>;
  prevPage(): Promise<void>;
  goToPage(n: number): Promise<void>;
  setRate(rate: number): Promise<void>;
  setVoice(voiceId: string | null): Promise<void>;
  getVoices(): Promise<VoiceOption[]>;
  subscribe(listener: (state: ReadAloudState) => void): () => void;
  getState(): ReadAloudState;
  dispose(): void;
}

const MIN_RATE = 0.5;
const MAX_RATE = 2.0;
const DEFAULT_RATE = 1.0;

function clampRate(rate: number): number {
  if (!Number.isFinite(rate)) {
    return DEFAULT_RATE;
  }
  return Math.min(MAX_RATE, Math.max(MIN_RATE, Math.round(rate * 100) / 100));
}

function clampPage(page: number, totalPages: number): number {
  if (totalPages <= 0) return 0;
  if (!Number.isFinite(page)) return 1;
  return Math.min(totalPages, Math.max(1, Math.floor(page)));
}

const defaultBridge: ReadAloudBridge = {
  speakPage: nativeSpeakPage,
  pause: nativePause,
  resume: nativeResume,
  stop: nativeStop,
  setRate: nativeSetRate,
  getVoices: nativeGetVoices,
  addListener,
};

export function createReadAloudController(
  bridge: ReadAloudBridge = defaultBridge
): ReadAloudController {
  let loadedPages: PageTextEntry[] = [];
  let hasStartedCurrentPage = false;
  let playbackGeneration = 0;
  let disposed = false;

  const listeners = new Set<(state: ReadAloudState) => void>();

  let state: ReadAloudState = {
    status: "idle",
    slug: null,
    title: "",
    currentPage: 0,
    totalPages: 0,
    rate: DEFAULT_RATE,
    voiceId: null,
    error: null,
    disclaimer: MACHINE_AUDIO_DISCLAIMER,
  };

  function notify(): void {
    const snapshot = { ...state };
    for (const listener of listeners) {
      listener(snapshot);
    }
  }

  async function speakCurrentPage(): Promise<void> {
    if (disposed || loadedPages.length === 0 || state.currentPage < 1) {
      return;
    }

    const pageIndex = state.currentPage - 1;
    const entry = loadedPages[pageIndex];
    if (!entry) {
      return;
    }

    const trimmedText = entry.text.trim();
    const spokenText =
      trimmedText.length > 0
        ? trimmedText
        : `Page ${state.currentPage} has no extracted text.`;

    const gen = ++playbackGeneration;
    hasStartedCurrentPage = true;
    state = {
      ...state,
      status: "playing",
      error: null,
    };
    notify();

    try {
      await bridge.speakPage({
        text: spokenText,
        title: state.title,
        page: state.currentPage,
        totalPages: state.totalPages,
        rate: state.rate,
        voiceId: state.voiceId ?? undefined,
      });
    } catch (err) {
      if (gen !== playbackGeneration || disposed) {
        return;
      }
      hasStartedCurrentPage = false;
      state = {
        ...state,
        status: "error",
        error:
          err instanceof Error ? err.message : "Failed to start machine-read audio.",
      };
      notify();
    }
  }

  // Last page to read before stopping; null reads to the end.
  let endPage: number | null = null;

  const subscriptions: BridgeSubscription[] = [
    bridge.addListener("onPageFinished", (event) => {
      if (disposed || state.status !== "playing") {
        return;
      }
      if (typeof event?.page === "number" && event.page !== state.currentPage) {
        return;
      }

      if (state.currentPage < Math.min(state.totalPages, endPage ?? state.totalPages)) {
        state = {
          ...state,
          currentPage: state.currentPage + 1,
          error: null,
        };
        void speakCurrentPage();
      } else {
        hasStartedCurrentPage = false;
        playbackGeneration += 1;
        state = {
          ...state,
          status: "idle",
          error: null,
        };
        notify();
        void bridge.stop().catch(() => {});
      }
    }),
    bridge.addListener("onRemotePlay", () => {
      if (disposed) return;
      if (state.status === "paused" && hasStartedCurrentPage) {
        void controller.resume();
      } else if (loadedPages.length > 0) {
        void controller.play();
      }
    }),
    bridge.addListener("onRemotePause", () => {
      if (disposed) return;
      if (state.status === "playing") {
        void controller.pause();
      }
    }),
    bridge.addListener("onRemoteNextPage", () => {
      if (disposed) return;
      void controller.nextPage();
    }),
    bridge.addListener("onRemotePrevPage", () => {
      if (disposed) return;
      void controller.prevPage();
    }),
    // Android only: the service ended itself (app swiped away while paused).
    bridge.addListener("onStopped", () => {
      if (disposed) return;
      hasStartedCurrentPage = false;
      playbackGeneration += 1;
      state = { ...state, status: "idle", error: null };
      notify();
    }),
    bridge.addListener("onError", (event) => {
      if (disposed) return;
      hasStartedCurrentPage = false;
      playbackGeneration += 1;
      state = {
        ...state,
        status: "error",
        error: event?.message || "Audio playback failed.",
      };
      notify();
      void bridge.stop().catch(() => {}); // else the media notification stays up
    }),
  ];

  const controller: ReadAloudController = {
    loadDocument(
      slugOrOptions: string | LoadDocumentOptions,
      maybeTitle?: string,
      maybePages?: PageTextEntry[],
      maybeStartPage: number = 1
    ): boolean {
      const slug =
        typeof slugOrOptions === "string" ? slugOrOptions : slugOrOptions.slug;
      const title =
        typeof slugOrOptions === "string"
          ? (maybeTitle ?? "")
          : slugOrOptions.title;
      const pages =
        typeof slugOrOptions === "string"
          ? (maybePages ?? [])
          : slugOrOptions.pages;
      const startPage: number =
        typeof slugOrOptions === "string"
          ? maybeStartPage
          : (slugOrOptions.startPage ?? 1);
      endPage =
        typeof slugOrOptions === "string" || typeof slugOrOptions.endPage !== "number"
          ? null
          : slugOrOptions.endPage;

      playbackGeneration += 1;
      if (state.status === "playing" || state.status === "paused") {
        void bridge.stop().catch(() => {});
      }
      hasStartedCurrentPage = false;

      if (!Array.isArray(pages) || pages.length === 0) {
        loadedPages = [];
        state = {
          ...state,
          status: "error",
          slug,
          title,
          currentPage: 0,
          totalPages: 0,
          error:
            "No extracted text is available for this document. Read Aloud requires OCR text.",
          disclaimer: MACHINE_AUDIO_DISCLAIMER,
        };
        notify();
        return false;
      }

      const sortedPages = [...pages].sort((a, b) => a.n - b.n);
      const hasAnyText = sortedPages.some((page) => page.text.trim().length > 0);
      if (!hasAnyText) {
        loadedPages = [];
        state = {
          ...state,
          status: "error",
          slug,
          title,
          currentPage: 0,
          totalPages: 0,
          error: "Extracted pages contain no readable text for Read Aloud.",
          disclaimer: MACHINE_AUDIO_DISCLAIMER,
        };
        notify();
        return false;
      }

      loadedPages = sortedPages;
      const totalPages = sortedPages.length;
      const initialPage = clampPage(startPage, totalPages);

      state = {
        ...state,
        status: "idle",
        slug,
        title,
        currentPage: initialPage,
        totalPages,
        error: null,
        disclaimer: MACHINE_AUDIO_DISCLAIMER,
      };
      notify();
      return true;
    },

    async play(startPage?: number): Promise<void> {
      if (disposed) return;
      if (loadedPages.length === 0 || !state.slug) {
        state = {
          ...state,
          status: "error",
          error:
            state.error ??
            "No document with readable text is loaded for Read Aloud.",
        };
        notify();
        return;
      }

      if (typeof startPage === "number" && Number.isFinite(startPage)) {
        const clamped = clampPage(startPage, state.totalPages);
        if (clamped !== state.currentPage) {
          state = {
            ...state,
            currentPage: clamped,
          };
          hasStartedCurrentPage = false;
        }
      }

      if (state.status === "paused" && hasStartedCurrentPage) {
        await controller.resume();
        return;
      }

      await speakCurrentPage();
    },

    async pause(): Promise<void> {
      if (disposed || state.status !== "playing") return;
      state = {
        ...state,
        status: "paused",
      };
      notify();
      try {
        await bridge.pause();
      } catch (err) {
        state = {
          ...state,
          status: "error",
          error: err instanceof Error ? err.message : "Failed to pause audio.",
        };
        notify();
      }
    },

    async resume(): Promise<void> {
      if (disposed || state.status !== "paused") return;
      if (!hasStartedCurrentPage) {
        await speakCurrentPage();
        return;
      }
      state = {
        ...state,
        status: "playing",
        error: null,
      };
      notify();
      try {
        await bridge.resume();
      } catch (err) {
        state = {
          ...state,
          status: "error",
          error: err instanceof Error ? err.message : "Failed to resume audio.",
        };
        notify();
      }
    },

    async stop(): Promise<void> {
      if (disposed) return;
      playbackGeneration += 1;
      hasStartedCurrentPage = false;
      state = {
        ...state,
        status: "idle",
        error: null,
      };
      notify();
      try {
        await bridge.stop();
      } catch {
        // Ignore stop errors when native session is already inactive.
      }
    },

    async nextPage(): Promise<void> {
      if (disposed || loadedPages.length === 0) return;
      if (state.currentPage >= state.totalPages) {
        await controller.stop();
        return;
      }
      await controller.goToPage(state.currentPage + 1);
    },

    async prevPage(): Promise<void> {
      if (disposed || loadedPages.length === 0) return;
      if (state.currentPage <= 1) {
        await controller.goToPage(1);
        return;
      }
      await controller.goToPage(state.currentPage - 1);
    },

    async goToPage(n: number): Promise<void> {
      if (disposed || loadedPages.length === 0) return;
      const targetPage = clampPage(n, state.totalPages);
      const shouldSpeak = state.status === "playing";
      playbackGeneration += 1;
      hasStartedCurrentPage = false;

      state = {
        ...state,
        currentPage: targetPage,
        error: null,
      };

      if (shouldSpeak) {
        await speakCurrentPage();
      } else {
        notify();
      }
    },

    async setRate(rate: number): Promise<void> {
      if (disposed) return;
      const clamped = clampRate(rate);
      state = {
        ...state,
        rate: clamped,
      };
      notify();
      try {
        await bridge.setRate(clamped);
      } catch {
        // Native engine will still receive clamped rate on next speakPage.
      }
    },

    async setVoice(voiceId: string | null): Promise<void> {
      if (disposed) return;
      state = {
        ...state,
        voiceId,
      };
      if (state.status === "playing") {
        await speakCurrentPage();
      } else {
        notify();
      }
    },

    async getVoices(): Promise<VoiceOption[]> {
      return bridge.getVoices();
    },

    subscribe(listener: (nextState: ReadAloudState) => void): () => void {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },

    getState(): ReadAloudState {
      return { ...state };
    },

    dispose(): void {
      if (disposed) return;
      disposed = true;
      playbackGeneration += 1;
      for (const sub of subscriptions) {
        sub.remove();
      }
      subscriptions.length = 0;
      listeners.clear();
      if (state.status === "playing" || state.status === "paused") {
        void bridge.stop().catch(() => {});
      }
    },
  };

  return controller;
}

export const readAloudController = createReadAloudController();
