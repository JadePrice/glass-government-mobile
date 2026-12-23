import React from "react";
import { Modal, Platform, Pressable, StyleSheet, View } from "react-native";
import TestRenderer, { act } from "react-test-renderer";

import type { PowerMap } from "../../src/types/contracts";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const STATUS_BAR = 52;

jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 52, bottom: 24, left: 0, right: 0 }),
}));
jest.mock(
  "expo-router",
  () => ({ useLocalSearchParams: () => ({ slug: "m" }), router: { push: () => {} } }),
  { virtual: true },
);
jest.mock("../../src/data/db", () => ({ getAppDb: async () => ({}) }), { virtual: true });
jest.mock("../../src/data/roomSync", () => ({ listRecords: async () => [] }));

const mockMap: PowerMap = {
  slug: "m",
  title: "Map",
  description: "A map.",
  web_url: "https://glassgovernment.org/library/power-map/m/",
  actors: [
    { id: "a", name: "Vendor", actor_type: "vendor" },
    { id: "b", name: "Agency", actor_type: "agency" },
  ],
  edges: [
    {
      from: "a", to: "b", relation: "contracts_with", label: "A study.", status: "inactive",
      evidence: [{ citation: "c", url: "https://glassgovernment.org/library/x/", locator: "p. 2",
        quote: "q", claim: "c", verified_at: "2026-11-26" }],
    },
  ],
  open_questions: [],
};
jest.mock("../../src/data/powerMaps", () => {
  const actual = jest.requireActual("../../src/data/powerMaps");
  return { ...actual, getPowerMap: async () => mockMap };
});

/* eslint-disable @typescript-eslint/no-require-imports */
const { ThemeProvider } = require("../../src/theme/ThemeContext");
const { OnboardingModal } = require("../../src/components/OnboardingModal");
const { FeedsAndExportsSheet } = require("../../src/components/FeedsAndExportsSheet");
const { LegistarCatalogSheet } = require("../../src/components/LegistarCatalogSheet");
const { ZipFinderModal } = require("../../src/components/ZipFinderModal");
const PowerMapScreen = require("../../app/power-map/[slug]").default as React.ComponentType;
/* eslint-enable @typescript-eslint/no-require-imports */

const noop = () => {};

/** Top padding of the outermost view inside the open modal. */
async function topPadding(element: React.ReactElement, openWith: RegExp | null = null): Promise<number> {
  let r!: TestRenderer.ReactTestRenderer;
  await act(async () => {
    r = TestRenderer.create(<ThemeProvider fontsLoaded={true}>{element}</ThemeProvider>);
  });
  await act(async () => {});
  if (openWith) {
    const opener = r.root
      .findAllByType(Pressable)
      .find((p) => openWith.test(p.props.accessibilityLabel ?? ""));
    if (!opener) throw new Error(`No button matches ${openWith}`);
    await act(async () => opener.props.onPress());
  }
  const modal = r.root.findByType(Modal as unknown as React.ComponentType);
  const outer = modal.findAllByType(View)[0];
  const style = StyleSheet.flatten(outer.props.style) as { paddingTop?: number };
  await act(async () => r.unmount());
  return style.paddingTop ?? 0;
}

const pageSheets: [string, React.ReactElement, RegExp | null][] = [
  ["Feeds and Exports", <FeedsAndExportsSheet visible onClose={noop} />, null],
  ["Legistar Catalog", <LegistarCatalogSheet visible entries={[]} onClose={noop} onSelectJurisdiction={noop} />, null],
  ["Find Your Jurisdiction", <ZipFinderModal visible onClose={noop} onSelectJurisdiction={noop} />, null],
  ["power map records", <PowerMapScreen />, /record/i],
];

describe("sheets leave room for the status bar", () => {
  const originalOS = Platform.OS;
  afterEach(() => {
    Platform.OS = originalOS;
  });

  it.each(["android", "ios"] as const)("welcome screen on %s", async (os) => {
    Platform.OS = os;
    expect(await topPadding(<OnboardingModal visible onClose={noop} />)).toBe(STATUS_BAR);
  });

  it.each(pageSheets)("%s: padded on Android, where it fills the screen", async (_n, el, open) => {
    Platform.OS = "android";
    expect(await topPadding(el, open)).toBe(STATUS_BAR);
  });

  it.each(pageSheets)("%s: no extra gap on iOS, where it is a card", async (_n, el, open) => {
    Platform.OS = "ios";
    expect(await topPadding(el, open)).toBe(0);
  });
});
