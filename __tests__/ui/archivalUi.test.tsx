import React from "react";
import { AccessibilityInfo, Linking, Pressable, Share, Text } from "react-native";
import TestRenderer, { act, type ReactTestInstance } from "react-test-renderer";
import type { MobileFileSpec, ZipResolution } from "../../src/types/contracts";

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
  "../../src/data/legisSync",
  () => ({
    lookupWiAddress: jest.fn(async () => ({ assembly: "76", senate: "26" })),
  }),
  { virtual: true },
);

const mockResolveZip = jest.fn(
  (zipInput: string): ZipResolution => ({
    zip: zipInput.trim(),
    valid: /^\d{5}$/.test(zipInput.trim()),
    found: true,
    place: "Madison (Downtown)",
    matches: [
      {
        slug: "madison",
        name: "City of Madison",
        short_name: "Madison",
        primary_body: "Common Council",
        certain: false,
      },
      {
        slug: "dane",
        name: "Dane County",
        short_name: "Dane",
        primary_body: "Board of Supervisors",
        certain: false,
      },
    ],
    recommended_slug: "madison",
    check_address_url: "https://www.cityofmadison.com/clerk/elections-voting/voter-registration/find-your-polling-place",
    county_lookup_url: "https://board.countyofdane.com/Supervisors",
    message:
      "ZIP 53703 overlaps City of Madison and Dane County. ZIP codes do not follow government lines.",
  }),
);

jest.mock(
  "../../src/data/zipResolver",
  () => ({
    resolveZip: (zipInput: string) => mockResolveZip(zipInput),
  }),
  { virtual: true },
);

jest.mock(
  "../../src/audio/readAloudController",
  () => ({
    MACHINE_AUDIO_DISCLAIMER:
      "Machine-read audio. Verify quotes against the original document.",
    readAloudController: {
      subscribe: () => () => {},
    },
  }),
  { virtual: true },
);

import { ContentGate } from "../../src/components/ContentGate";
import { FreshnessLine } from "../../src/components/FreshnessLine";
import { GapBanner } from "../../src/components/GapBanner";
import { ProvenanceHeader } from "../../src/components/ProvenanceHeader";
import { ReadAloudBar } from "../../src/components/ReadAloudBar";
import {
  ADDRESS_PRIVACY_PROMPT,
  ZIP_CAVEAT_TEXT,
  ZipFinderModal,
} from "../../src/components/ZipFinderModal";
import {
  resolveActiveButtonStyle,
  resolveThemePalette,
  ThemeProvider,
  useTheme,
} from "../../src/theme/ThemeContext";
import { TOKENS } from "../../src/theme/tokens";

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace("#", "");
  return [
    Number.parseInt(clean.slice(0, 2), 16),
    Number.parseInt(clean.slice(2, 4), 16),
    Number.parseInt(clean.slice(4, 6), 16),
  ];
}

function relativeLuminance(hex: string): number {
  const [r, g, b] = hexToRgb(hex).map((c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrastRatio(hexA: string, hexB: string): number {
  const l1 = relativeLuminance(hexA);
  const l2 = relativeLuminance(hexB);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

function collectText(root: ReactTestInstance): string {
  const texts = root.findAllByType(Text);
  return texts
    .map((node: ReactTestInstance) => {
      const children = node.props.children;
      if (Array.isArray(children)) return children.join("");
      return children === null || children === undefined ? "" : String(children);
    })
    .join("\n");
}

function findButtonByLabel(
  root: ReactTestInstance,
  labelSubstring: string,
): ReactTestInstance {
  const buttons = root.findAllByType(Pressable);
  const found = buttons.find((b: ReactTestInstance) =>
    String(b.props.accessibilityLabel ?? "")
      .toLowerCase()
      .includes(labelSubstring.toLowerCase()),
  );
  if (!found) {
    throw new Error(`Pressable with label containing "${labelSubstring}" not found`);
  }
  return found;
}

function assertMinTouchTarget(node: ReactTestInstance) {
  const styleProp = node.props.style;
  const flat = Array.isArray(styleProp)
    ? Object.assign({}, ...styleProp.filter(Boolean))
    : (styleProp ?? {});
  expect(flat.minHeight).toBeGreaterThanOrEqual(44);
  expect(flat.minWidth).toBeGreaterThanOrEqual(44);
}

describe("ThemeContext & GG-RRPM-02 contrast", () => {
  it("enforces WCAG AA contrast for dark and light activeButtonStyle (GG-RRPM-02)", () => {
    const darkBtn = resolveActiveButtonStyle(TOKENS.dark);
    expect(darkBtn.container.backgroundColor).toBe(TOKENS.dark.accent);
    expect(darkBtn.text.color).toBe(TOKENS.dark["on-accent"]);
    expect(darkBtn.text.color).not.toBe(TOKENS.dark.link);
    expect(
      contrastRatio(darkBtn.container.backgroundColor, darkBtn.text.color),
    ).toBeGreaterThanOrEqual(4.5);

    const lightBtn = resolveActiveButtonStyle(TOKENS.light);
    expect(lightBtn.container.backgroundColor).toBe(TOKENS.light.accent);
    expect(lightBtn.text.color).toBe(TOKENS.light["on-accent"]);
    expect(
      contrastRatio(lightBtn.container.backgroundColor, lightBtn.text.color),
    ).toBeGreaterThanOrEqual(4.5);
  });

  it("supports mode toggling and reduceMotion via ThemeProvider", async () => {
    const spy = jest
      .spyOn(AccessibilityInfo, "isReduceMotionEnabled")
      .mockResolvedValueOnce(true);

    let latestTheme: ReturnType<typeof useTheme> | null = null;
    function Probe() {
      const theme = useTheme();
      latestTheme = theme;
      return (
        <Pressable
          accessibilityLabel="Switch to light"
          onPress={() => theme.setMode("light")}
        >
          <Text>{theme.resolvedScheme}</Text>
        </Pressable>
      );
    }

    let renderer!: TestRenderer.ReactTestRenderer;
    await act(async () => {
      renderer = TestRenderer.create(
        <ThemeProvider initialMode="dark">
          <Probe />
        </ThemeProvider>,
      );
    });

    expect(latestTheme!.isDark).toBe(true);
    expect(latestTheme!.colors.accent).toBe(resolveThemePalette("dark", "default").colors.accent);
    expect(latestTheme!.reduceMotion).toBe(true);

    const btn = findButtonByLabel(renderer.root, "Switch to light");
    await act(async () => {
      btn.props.onPress();
    });
    expect(latestTheme!.isDark).toBe(false);
    expect(latestTheme!.colors.accent).toBe(resolveThemePalette("light", "default").colors.accent);
    spy.mockRestore();
  });
});

describe("ContentGate", () => {
  it("blocks document children until user explicitly taps Show document", async () => {
    let renderer!: TestRenderer.ReactTestRenderer;
    await act(async () => {
      renderer = TestRenderer.create(
        <ThemeProvider initialMode="light">
          <ContentGate
            gate={true}
            notice={{
              heading: "Sensitive Record Notice",
              body: "Contains unredacted descriptions of police force.",
            }}
          >
            <Text>SENSITIVE_READER_BODY</Text>
          </ContentGate>
        </ThemeProvider>,
      );
    });

    const beforeText = collectText(renderer.root);
    expect(beforeText).toContain("Sensitive Record Notice");
    expect(beforeText).toContain("Contains unredacted descriptions of police force.");
    expect(beforeText).not.toContain("SENSITIVE_READER_BODY");

    const showBtn = findButtonByLabel(renderer.root, "Show document");
    assertMinTouchTarget(showBtn);

    await act(async () => {
      showBtn.props.onPress();
    });

    const afterText = collectText(renderer.root);
    expect(afterText).toContain("SENSITIVE_READER_BODY");
  });
});

describe("GapBanner", () => {
  it("clearly distinguishes Unavailable from None listed", async () => {
    let unavailableTree!: TestRenderer.ReactTestRenderer;
    let emptyTree!: TestRenderer.ReactTestRenderer;
    await act(async () => {
      unavailableTree = TestRenderer.create(
        <ThemeProvider initialMode="light">
          <GapBanner
            kind="unavailable"
            subject="Sponsors"
            reason="Legistar API did not return sponsor metadata."
          />
        </ThemeProvider>,
      );
      emptyTree = TestRenderer.create(
        <ThemeProvider initialMode="light">
          <GapBanner
            kind="none_listed"
            subject="Sponsors"
            reason="Zero sponsors listed on this ordinance."
          />
        </ThemeProvider>,
      );
    });

    const unavailText = collectText(unavailableTree.root);
    expect(unavailText).toContain("Unavailable");
    expect(unavailText).toContain("Legistar API did not return sponsor metadata.");
    expect(unavailText).not.toContain("None listed");

    const emptyText = collectText(emptyTree.root);
    expect(emptyText).toContain("None listed");
    expect(emptyText).toContain("Zero sponsors listed on this ordinance.");
    expect(emptyText).not.toContain("Unavailable");
  });

  it("renders None listed as one quiet sentence, with no badge", async () => {
    let tree!: TestRenderer.ReactTestRenderer;
    await act(async () => {
      tree = TestRenderer.create(
        <ThemeProvider>
          <GapBanner kind="none_listed" subject="Favorites" reason="No favorites yet." />
        </ThemeProvider>,
      );
    });
    expect(tree.root.findAllByType(Text)).toHaveLength(1);
    expect(collectText(tree.root)).toBe("Favorites: None listed. No favorites yet.");
  });
});

describe("ZipFinderModal", () => {
  it("renders certain: false caveat and opt-in address privacy prompt", async () => {
    const onSelect = jest.fn();
    const onLookupAddress = jest.fn(async () => ({ assembly: "76" }));

    let renderer!: TestRenderer.ReactTestRenderer;
    await act(async () => {
      renderer = TestRenderer.create(
        <ThemeProvider initialMode="light">
          <ZipFinderModal
            visible={true}
            onClose={() => {}}
            onSelectJurisdiction={onSelect}
            onLookupAddress={onLookupAddress}
          />
        </ThemeProvider>,
      );
    });

    const initialText = collectText(renderer.root);
    expect(initialText).toContain(ZIP_CAVEAT_TEXT);
    expect(initialText).toContain(ADDRESS_PRIVACY_PROMPT);

    const zipInput = renderer.root.findByProps({
      accessibilityLabel: "5-digit ZIP code",
    });
    await act(async () => {
      zipInput.props.onChangeText("53703");
    });

    const checkBtn = findButtonByLabel(renderer.root, "Check ZIP code");
    assertMinTouchTarget(checkBtn);
    await act(async () => {
      checkBtn.props.onPress();
    });

    const resultText = collectText(renderer.root);
    expect(mockResolveZip).toHaveBeenCalledWith("53703");
    expect(resultText).toContain("certain: false");
    expect(resultText).toContain("ZIP codes do not follow government lines");

    const switchMadison = findButtonByLabel(renderer.root, "Switch to City of Madison");
    assertMinTouchTarget(switchMadison);
    await act(async () => {
      switchMadison.props.onPress();
    });
    expect(onSelect).toHaveBeenCalledWith("madison");

    // Opt-in street lookup
    const optInBtn = findButtonByLabel(
      renderer.root,
      "Look up districts by street address",
    );
    await act(async () => {
      optInBtn.props.onPress();
    });
    const streetInput = renderer.root.findByProps({
      accessibilityLabel: "Street address",
    });
    await act(async () => {
      streetInput.props.onChangeText("210 Martin Luther King Jr Blvd");
    });
    const submitAddr = findButtonByLabel(
      renderer.root,
      "Look up districts for this street address",
    );
    await act(async () => {
      submitAddr.props.onPress();
    });
    expect(onLookupAddress).toHaveBeenCalledWith({
      street: "210 Martin Luther King Jr Blvd",
      city: "Madison",
      zip: "53703",
    });
  });
});

describe("ProvenanceHeader", () => {
  const originalHash = "a".repeat(64);
  const viewHash = "b".repeat(64);
  const fileSpec: MobileFileSpec = {
    url: "https://glassgovernment.org/library/docs/sample.pdf",
    download_url: "https://glassgovernment.org/library/docs/sample.pdf",
    sha256: originalHash,
    view_url: "https://glassgovernment.org/library/docs/sample-view.pdf",
    view_sha256: viewHash,
    bytes: 102400,
    ext: "pdf",
    mime: "application/pdf",
  };

  it("splits into a top part (title, facts) and a details part (source, file check, cite)", async () => {
    const render = async (part: "top" | "details") => {
      let r!: TestRenderer.ReactTestRenderer;
      await act(async () => {
        r = TestRenderer.create(
          <ThemeProvider initialMode="light">
            <ProvenanceHeader
              part={part}
              title="ALPR Contract"
              agency="Madison Police Department"
              citation="MPD ALPR Contract (2026)."
              archiveUrl="https://glassgovernment.org/library/alpr-contract/"
              file={fileSpec}
            />
          </ThemeProvider>,
        );
      });
      return collectText(r.root);
    };
    const top = await render("top");
    expect(top).toContain("ALPR Contract");
    expect(top).toContain("Agency: Madison Police Department");
    expect(top).not.toContain("Official source");
    expect(top).not.toContain("Cite");
    const details = await render("details");
    expect(details).not.toContain("Agency: Madison Police Department");
    expect(details).toContain("Official source");
    expect(details).toContain("File check, SHA-256:");
    expect(details).toContain("Cite");
  });

  it("shows derivative view_sha256 badge and reveals both 64-char hashes on tap", async () => {
    let renderer!: TestRenderer.ReactTestRenderer;
    await act(async () => {
      renderer = TestRenderer.create(
        <ThemeProvider initialMode="light">
          <ProvenanceHeader
            title="ALPR Contract"
            agency="Madison Police Department"
            date="2026-04-01"
            collection="Surveillance"
            citation="MPD ALPR Contract (2026)."
            archiveUrl="https://glassgovernment.org/library/alpr-contract/"
            file={fileSpec}
          />
        </ThemeProvider>,
      );
    });

    const initial = collectText(renderer.root);
    expect(initial).toContain("Derivative viewing copy");
    expect(initial).not.toContain(originalHash);

    const hashBtn = findButtonByLabel(renderer.root, "File check, SHA-256");
    assertMinTouchTarget(hashBtn);
    await act(async () => {
      hashBtn.props.onPress();
    });

    const expanded = collectText(renderer.root);
    expect(expanded).toContain(originalHash);
    expect(expanded).toContain(viewHash);
  });

  it("omits SHA-256 rows for file: null text-only records", async () => {
    let renderer!: TestRenderer.ReactTestRenderer;
    await act(async () => {
      renderer = TestRenderer.create(
        <ThemeProvider initialMode="light">
          <ProvenanceHeader
            title="Federal Register Entry"
            agency="FTC"
            date="2026-05-01"
            file={null}
          />
        </ThemeProvider>,
      );
    });

    const text = collectText(renderer.root);
    expect(text).toContain("Federal Register Entry");
    expect(text).not.toContain("SHA-256:");
  });

  it("shares the record canonical URL via the native OS share sheet", async () => {
    const shareSpy = jest
      .spyOn(Share, "share")
      .mockResolvedValue({ action: "sharedAction" } as never);

    let renderer!: TestRenderer.ReactTestRenderer;
    await act(async () => {
      renderer = TestRenderer.create(
        <ThemeProvider initialMode="light">
          <ProvenanceHeader
            slug="alpr-contract"
            title="ALPR Contract"
            agency="Madison Police Department"
          />
        </ThemeProvider>,
      );
    });

    const shareBtn = findButtonByLabel(renderer.root, "Share record link for ALPR Contract");
    assertMinTouchTarget(shareBtn);
    await act(async () => {
      shareBtn.props.onPress();
    });

    expect(shareSpy).toHaveBeenCalledWith({
      message: "https://glassgovernment.org/library/alpr-contract/",
      url: "https://glassgovernment.org/library/alpr-contract/",
      title: "ALPR Contract",
    });
    expect(collectText(renderer.root)).toContain("Record link ready to share");
    shareSpy.mockRestore();
  });

  it("surfaces file.snapshot web-archive handoff with allowlist enforcement", async () => {
    const openSpy = jest.spyOn(Linking, "openURL").mockResolvedValue(true as never);
    const snapshotFile: MobileFileSpec = {
      ...fileSpec,
      ext: "wacz",
      mime: "application/wacz",
      snapshot: {
        kind: "wacz",
        captured: "2026-01-31",
        source: "wayback",
        page_url: "https://glassgovernment.org/library/archived-page/",
      },
    };

    let renderer!: TestRenderer.ReactTestRenderer;
    await act(async () => {
      renderer = TestRenderer.create(
        <ThemeProvider initialMode="light">
          <ProvenanceHeader
            slug="archived-page"
            title="Archived Agency Page"
            file={snapshotFile}
          />
        </ThemeProvider>,
      );
    });

    const text = collectText(renderer.root);
    expect(text).toContain("Archived web page (WACZ, captured 2026-01-31 from wayback).");
    expect(text).not.toContain("—");

    const openBtn = findButtonByLabel(renderer.root, "Open archived page in browser");
    assertMinTouchTarget(openBtn);
    await act(async () => {
      openBtn.props.onPress();
    });
    expect(openSpy).toHaveBeenCalledWith("https://glassgovernment.org/library/archived-page/");

    const blockedFile: MobileFileSpec = {
      ...snapshotFile,
      snapshot: {
        kind: "html",
        captured: "2026-02-01",
        source: "mirror",
        page_url: "https://evil.example/phish",
      },
    };
    let blockedRenderer!: TestRenderer.ReactTestRenderer;
    await act(async () => {
      blockedRenderer = TestRenderer.create(
        <ThemeProvider initialMode="light">
          <ProvenanceHeader
            slug="blocked-page"
            title="Blocked Page"
            file={blockedFile}
          />
        </ThemeProvider>,
      );
    });
    expect(collectText(blockedRenderer.root)).toContain("Archived page link blocked by allowlist");
    openSpy.mockRestore();
  });

  it("preserves active CitePanel style tab across parent re-renders with identical citation strings", async () => {
    const citationsObj = { mla: "MLA Cite.", chicago: "Chicago Cite.", apa: "APA Cite." };
    let renderer!: TestRenderer.ReactTestRenderer;
    await act(async () => {
      renderer = TestRenderer.create(
        <ThemeProvider initialMode="light">
          <ProvenanceHeader
            title="Test Record"
            citation="Single Cite."
            citations={{ ...citationsObj }}
          />
        </ThemeProvider>,
      );
    });

    await act(async () => {
      findButtonByLabel(renderer.root, "Cite").props.onPress();
    });

    const chicagoTab = renderer.root.findAllByType(Pressable).find(
      (n) => n.props.accessibilityRole === "tab" && n.props.accessibilityLabel === "Chicago 17th",
    );
    expect(chicagoTab).toBeDefined();
    await act(async () => {
      chicagoTab!.props.onPress();
    });

    // Re-render with a new inline citations object identity carrying identical values
    await act(async () => {
      renderer.update(
        <ThemeProvider initialMode="light">
          <ProvenanceHeader
            title="Test Record"
            citation="Single Cite."
            citations={{ ...citationsObj }}
          />
        </ThemeProvider>,
      );
    });

    const selectedChicago = renderer.root.findAllByType(Pressable).find(
      (n) => n.props.accessibilityRole === "tab" && n.props.accessibilityLabel === "Chicago 17th",
    );
    expect(selectedChicago?.props.accessibilityState).toEqual({ selected: true });
    expect(renderer.root.findByProps({ testID: "cite-reference" }).props.children).toBe("Chicago Cite.");
  });
});

describe("ReadAloudBar & FreshnessLine", () => {
  it("renders machine-audio disclaimer and accessible 44pt controls", async () => {
    const onTogglePlay = jest.fn();
    const onSelectRate = jest.fn();

    let renderer!: TestRenderer.ReactTestRenderer;
    await act(async () => {
      renderer = TestRenderer.create(
        <ThemeProvider initialMode="dark">
          <ReadAloudBar
            isPlaying={false}
            currentPage={2}
            totalPages={10}
            rate={1.0}
            voiceName="Samantha"
            onTogglePlay={onTogglePlay}
            onPrevPage={() => {}}
            onNextPage={() => {}}
            onSelectRate={onSelectRate}
          />
        </ThemeProvider>,
      );
    });

    const text = collectText(renderer.root);
    expect(text).toContain(
      "Machine-read audio. Verify quotes against the original document.",
    );
    expect(text).toContain("Page 2 of 10");

    const playBtn = findButtonByLabel(renderer.root, "Play reading aloud");
    assertMinTouchTarget(playBtn);
    const speedBtn = findButtonByLabel(renderer.root, "Speed 1.25x");
    assertMinTouchTarget(speedBtn);

    await act(async () => {
      playBtn.props.onPress();
      speedBtn.props.onPress();
    });
    expect(onTogglePlay).toHaveBeenCalledTimes(1);
    expect(onSelectRate).toHaveBeenCalledWith(1.25);
  });

  it("keeps speed and voice behind More in the compact player", async () => {
    let renderer!: TestRenderer.ReactTestRenderer;
    await act(async () => {
      renderer = TestRenderer.create(
        <ThemeProvider initialMode="light">
          <ReadAloudBar
            compact
            isPlaying={false}
            currentPage={1}
            totalPages={3}
            rate={1.0}
            onTogglePlay={() => {}}
            onPrevPage={() => {}}
            onNextPage={() => {}}
            onSelectRate={() => {}}
          />
        </ThemeProvider>,
      );
    });
    expect(collectText(renderer.root)).toContain("Machine-read audio");
    expect(renderer.root.findAllByProps({ accessibilityLabel: "Speed 1.25x" })).toHaveLength(0);
    const more = findButtonByLabel(renderer.root, "More: speed and voice");
    assertMinTouchTarget(more);
    await act(async () => more.props.onPress());
    assertMinTouchTarget(findButtonByLabel(renderer.root, "Speed 1.25x"));
    expect(collectText(renderer.root)).toContain("Verify quotes against the original document.");
  });

  it("renders FreshnessLine mode badges cleanly", async () => {
    let renderer!: TestRenderer.ReactTestRenderer;
    await act(async () => {
      renderer = TestRenderer.create(
        <ThemeProvider initialMode="light">
          <FreshnessLine timestamp="2026-12-04T12:00:00Z" mode="stale" />
        </ThemeProvider>,
      );
    });
    expect(collectText(renderer.root)).toContain("Stale copy");
  });
});
