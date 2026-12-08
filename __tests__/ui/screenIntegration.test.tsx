import React from "react";
import { Pressable, Text } from "react-native";
import TestRenderer, { act, type ReactTestInstance } from "react-test-renderer";

const mockRedirectRender = jest.fn(({ href }: { href: string }) => (
  <Text>{`REDIRECT:${href}`}</Text>
));

jest.mock(
  "expo-router",
  () => ({
    Redirect: (props: { href: string }) => mockRedirectRender(props),
  }),
  { virtual: true },
);

const mockLookupWiAddress = jest.fn();

jest.mock(
  "../../src/data/allowlist",
  () => ({
    isAllowedExternalUrl: (url: string) =>
      /^https:\/\/(www\.)?(glassgovernment\.org|legis\.glassgovernment\.org|madison\.legistar\.com|dane\.legistar\.com|madison\.legistar1\.com|dane\.legistar1\.com|cityofmadison\.com|danecounty\.gov)/i.test(
        url,
      ),
    resolveLibraryUrl: (pathOrUrl: string) =>
      pathOrUrl.startsWith("http")
        ? pathOrUrl
        : `https://glassgovernment.org${pathOrUrl.startsWith("/") ? "" : "/"}${pathOrUrl}`,
  }),
  { virtual: true },
);

jest.mock(
  "../../src/data/db",
  () => ({
    getAppDb: async () => ({}),
  }),
  { virtual: true },
);

jest.mock(
  "../../src/data/dossiers",
  () => ({
    listStarredBodies: jest.fn(async () => []),
    toggleStarredBody: jest.fn(async () => false),
    addToDossier: jest.fn(async () => undefined),
    createDossier: jest.fn(async () => ({ id: "d1", name: "Test" })),
    listDossiers: jest.fn(async () => []),
  }),
  { virtual: true },
);

jest.mock(
  "../../src/reminders/localReminders",
  () => ({
    addMeetingToCalendar: jest.fn(async () => ({ added: true, calendarEventId: "e1" })),
    cancelMeetingReminder: jest.fn(async () => undefined),
    scheduleMeetingReminder: jest.fn(async () => ({
      scheduled: true,
      notificationId: "n1",
      triggerAt: "2026-12-10T17:00:00Z",
    })),
  }),
  { virtual: true },
);

jest.mock(
  "../../src/data/legisSync",
  () => ({
    lookupWiAddress: (...args: unknown[]) => mockLookupWiAddress(...args),
    fetchLiveUpcoming: jest.fn(async () => ({ data: null, mode: "stale", retrievedAt: null })),
    listMeetings: jest.fn(async () => []),
    syncStaticLegistar: jest.fn(async () => ({ eventsCount: 0, itemsCount: 0, asOf: "" })),
    fetchItemVotes: jest.fn(async () => ({ data: [], mode: "live", retrievedAt: null })),
    fetchLiveMeeting: jest.fn(async () => ({ data: null, mode: "stale", retrievedAt: null })),
    getStaticMeetingItems: jest.fn(async () => []),
  }),
  { virtual: true },
);

import IndexScreen from "../../app/index";
import { parseLiveUpcoming } from "../../app/(tabs)/meetings/index";
import { normalizeVotes } from "../../app/meeting/[jurisdiction]/[id]";
import { createReadAloudController, type ReadAloudBridge } from "../../src/audio/readAloudController";
import { ZipFinderModal } from "../../src/components/ZipFinderModal";
import {
  getBundledFontFamilies,
  getPlatformFontFamilies,
  ThemeProvider,
  useTheme,
} from "../../src/theme/ThemeContext";

function collectText(root: ReactTestInstance): string {
  return root
    .findAllByType(Text)
    .map((node) => {
      const ch = node.props.children;
      if (Array.isArray(ch)) return ch.join("");
      return ch === null || ch === undefined ? "" : String(ch);
    })
    .join("\n");
}

function findButtonByLabel(root: ReactTestInstance, labelPart: string): ReactTestInstance {
  const buttons = root.findAllByType(Pressable);
  const found = buttons.find((b) =>
    String(b.props.accessibilityLabel ?? "")
      .toLowerCase()
      .includes(labelPart.toLowerCase()),
  );
  if (!found) {
    throw new Error(`Button matching "${labelPart}" not found`);
  }
  return found;
}

describe("Native routing & screen integration regressions", () => {
  const mountedRenderers: TestRenderer.ReactTestRenderer[] = [];

  const createMounted = (el: React.ReactElement): TestRenderer.ReactTestRenderer => {
    const r = TestRenderer.create(el);
    mountedRenderers.push(r);
    return r;
  };

  beforeEach(() => {
    mockRedirectRender.mockClear();
    mockLookupWiAddress.mockReset();
  });

  afterEach(async () => {
    while (mountedRenderers.length > 0) {
      const r = mountedRenderers.pop()!;
      await act(async () => {
        r.unmount();
      });
    }
  });

  it("redirects root / route to /(tabs)/library", async () => {
    let renderer!: TestRenderer.ReactTestRenderer;
    await act(async () => {
      renderer = createMounted(<IndexScreen />);
    });

    expect(mockRedirectRender).toHaveBeenCalledWith({ href: "/(tabs)/library" });
    expect(collectText(renderer.root)).toContain("REDIRECT:/(tabs)/library");
  });

  it("switches ThemeProvider fontFamilies cleanly when fontsLoaded toggles", async () => {
    let fallbackFonts: ReturnType<typeof useTheme>["fontFamilies"] | null = null;
    let bundledFonts: ReturnType<typeof useTheme>["fontFamilies"] | null = null;

    function FontProbe({ target }: { target: "fallback" | "bundled" }) {
      const { fontFamilies } = useTheme();
      if (target === "fallback") fallbackFonts = fontFamilies;
      else bundledFonts = fontFamilies;
      return <Text>{fontFamilies.body}</Text>;
    }

    await act(async () => {
      createMounted(
        <ThemeProvider fontsLoaded={false}>
          <FontProbe target="fallback" />
        </ThemeProvider>,
      );
      createMounted(
        <ThemeProvider fontsLoaded={true}>
          <FontProbe target="bundled" />
        </ThemeProvider>,
      );
    });

    expect(fallbackFonts).toEqual(getPlatformFontFamilies());
    expect(bundledFonts).toEqual(getBundledFontFamilies());
    expect(bundledFonts).toEqual({
      body: "AtkinsonHyperlegible-Regular",
      display: "AtkinsonHyperlegible-Regular",
      mono: "AtkinsonHyperlegibleMono-Regular",
    });
  });

  it("unwraps LiveFetchResult cleanly in ZipFinderModal for both success and failure", async () => {
    mockLookupWiAddress
      .mockResolvedValueOnce({
        data: { assembly: "76", senate: "26" },
        mode: "live",
        retrievedAt: "2026-12-04T12:00:00Z",
      })
      .mockResolvedValueOnce({
        data: null,
        mode: "stale",
        retrievedAt: null,
        rateLimited: true,
        error: "Rate limited (429)",
      });

    let renderer!: TestRenderer.ReactTestRenderer;
    await act(async () => {
      renderer = createMounted(
        <ThemeProvider initialMode="light">
          <ZipFinderModal
            visible={true}
            onClose={() => {}}
            onSelectJurisdiction={() => {}}
          />
        </ThemeProvider>,
      );
    });

    const optIn = findButtonByLabel(renderer.root, "Opt in to street address");
    await act(async () => {
      optIn.props.onPress();
    });

    const streetInput = renderer.root.findByProps({ accessibilityLabel: "Street address" });
    await act(async () => {
      streetInput.props.onChangeText("210 Martin Luther King Jr Blvd");
    });

    const submitBtn = findButtonByLabel(renderer.root, "Submit street address");
    await act(async () => {
      submitBtn.props.onPress();
    });

    const successText = collectText(renderer.root);
    expect(successText).toContain("assembly: 76");
    expect(successText).toContain("senate: 26");
    expect(successText).not.toContain('"mode":"live"');

    await act(async () => {
      submitBtn.props.onPress();
    });

    const failureText = collectText(renderer.root);
    expect(failureText).toContain("Rate limited (429)");
    expect(failureText).not.toContain("assembly: 76");
  });

  it("unwraps LiveFetchResult envelopes in parseLiveUpcoming and normalizeVotes", () => {
    const parsedOk = parseLiveUpcoming({
      mode: "live",
      retrievedAt: "2026-12-04T18:00:00Z",
      data: {
        meetings: [
          { id: 101, registration: { state: "open" } },
          { event_id: "102", registration_state: "closed" },
        ],
        scheduled: [{ id: 103, registration: { state: "unavailable" } }],
        source: { mode: "cached", retrieved_at: "2026-12-04T17:59:00Z" },
      },
    });

    expect(parsedOk.failed).toBe(false);
    expect(parsedOk.mode).toBe("cached");
    expect(parsedOk.retrievedAt).toBe("2026-12-04T17:59:00Z");
    expect(parsedOk.regMap.get("101")).toBe("open");
    expect(parsedOk.regMap.get("102")).toBe("closed");
    expect(parsedOk.regMap.get("103")).toBe("unavailable");

    const parsedFail = parseLiveUpcoming({
      data: null,
      mode: "stale",
      retrievedAt: null,
      error: "Network error",
    });
    expect(parsedFail.failed).toBe(true);
    expect(parsedFail.error).toBe("Network error");
    expect(parsedFail.regMap.size).toBe(0);

    const unwrappedVotes = normalizeVotes({
      mode: "live",
      retrievedAt: "2026-12-04T18:00:00Z",
      data: [{ person_name: "Alder Example", value_name: "Aye", sort: 1 }],
    });
    expect(unwrappedVotes).toEqual([
      { person_name: "Alder Example", value_name: "Aye", sort: 1 },
    ]);
  });

  it("supports ReadAloudController pause/resume without resetting and voice list mapping", async () => {
    const speakCalls: Array<{ page: number; voiceId?: string }> = [];
    let resumeCount = 0;

    const bridge: ReadAloudBridge = {
      speakPage: async (payload) => {
        speakCalls.push({ page: payload.page, voiceId: payload.voiceId });
      },
      pause: async () => {},
      resume: async () => {
        resumeCount += 1;
      },
      stop: async () => {},
      setRate: async () => {},
      getVoices: async () => [
        { id: "voice-1", name: "Samantha", language: "en-US" },
      ],
      addListener: () => ({ remove: () => {} }),
    };

    const controller = createReadAloudController(bridge);
    controller.loadDocument({
      slug: "alpr-contract",
      title: "ALPR Contract",
      pages: [
        { n: 1, provenance: "ocr", text: "Page one text." },
        { n: 2, provenance: "ocr", text: "Page two text." },
      ],
      startPage: 2,
    });

    const voices = await controller.getVoices();
    expect(voices).toEqual([{ id: "voice-1", name: "Samantha", language: "en-US" }]);

    await controller.play(2);
    expect(controller.getState().status).toBe("playing");
    expect(speakCalls).toHaveLength(1);

    await controller.pause();
    expect(controller.getState().status).toBe("paused");
    expect(controller.getState().currentPage).toBe(2);

    await controller.resume();
    expect(controller.getState().status).toBe("playing");
    expect(resumeCount).toBe(1);
    expect(speakCalls).toHaveLength(1);

    controller.dispose();
  });
});
