import React from "react";
import { Pressable, Text } from "react-native";
import TestRenderer, { act, type ReactTestInstance } from "react-test-renderer";
import type { SearchHit } from "../../src/types/contracts";

const mockSearchAll = jest.fn<Promise<SearchHit[]>, [unknown, unknown]>();
const mockListRecords = jest.fn<Promise<unknown[]>, [unknown]>(async () => []);

jest.mock(
  "../../src/data/db",
  () => ({
    getAppDb: async () => ({}),
  }),
  { virtual: true },
);

jest.mock(
  "../../src/data/roomSync",
  () => ({
    listRecords: (db: unknown) => mockListRecords(db),
  }),
  { virtual: true },
);

jest.mock(
  "../../src/data/librarySearch",
  () => ({
    ...jest.requireActual("../../src/data/librarySearch"),
    loadRecentSearches: async () => [],
    rememberSearch: async (_db: unknown, q: string) => [q],
    clearRecentSearches: async () => {},
  }),
  { virtual: true },
);

jest.mock(
  "../../src/search/fts",
  () => ({
    expandCivicQuery: () => [],
    searchAll: (db: unknown, opts: unknown) => mockSearchAll(db, opts),
  }),
  { virtual: true },
);

import SearchScreen, { agenciesFromSubtitle, agencyLabelFromSubtitle } from "../../app/(tabs)/search/index";
import { ThemeProvider } from "../../src/theme/ThemeContext";

function collectText(root: ReactTestInstance): string[] {
  return root.findAllByType(Text).map((node) => {
    const ch = node.props.children;
    if (Array.isArray(ch)) return ch.join("");
    return ch === null || ch === undefined ? "" : String(ch);
  });
}

describe("SearchScreen tight vs loose grouping", () => {
  beforeEach(() => {
    jest.useFakeTimers();
    mockSearchAll.mockReset();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it("renders tight hits first and loose hits under 'Mentions both words, far apart'", async () => {
    mockSearchAll.mockResolvedValue([
      {
        kind: "record",
        key: "loose-doc",
        title: "Loose Far Apart Record",
        subtitle: "FBI",
        snippet: "axon ... body",
        score: 2,
        page_n: 1,
        loose: true,
      },
      {
        kind: "record",
        key: "tight-doc",
        title: "Axon Body Camera Contract",
        subtitle: "City of Madison",
        snippet: "Axon body cameras",
        score: 10,
        page_n: null,
        loose: false,
      },
    ]);

    let renderer!: TestRenderer.ReactTestRenderer;
    await act(async () => {
      renderer = TestRenderer.create(
        <ThemeProvider initialMode="light">
          <SearchScreen />
        </ThemeProvider>,
      );
    });

    const input = renderer.root.findByProps({
      accessibilityLabel: "Search records and meetings",
    });
    await act(async () => {
      input.props.onChangeText("axon body");
    });

    await act(async () => {
      jest.advanceTimersByTime(250);
      await Promise.resolve();
    });

    const texts = collectText(renderer.root);
    const tightIdx = texts.indexOf("Axon Body Camera Contract");
    const headerIdx = texts.indexOf("Mentions both words, far apart");
    const looseIdx = texts.indexOf("Loose Far Apart Record");

    expect(tightIdx).toBeGreaterThan(-1);
    expect(headerIdx).toBeGreaterThan(tightIdx);
    expect(looseIdx).toBeGreaterThan(headerIdx);
    expect(texts.join("\n")).not.toContain("—");
  });

  it("splits agency pills on middle-dot ' · ' and matches 'City of Madison' record hits cleanly", async () => {
    expect(agencyLabelFromSubtitle("City of Madison · ALPR Contracts")).toBe("City of Madison");
    expect(agencyLabelFromSubtitle("FBI • Records")).toBe("FBI");
    expect(agenciesFromSubtitle("Wisconsin Department of Corrections; Wisconsin Statewide Intelligence Center · Fusion")).toEqual([
      "Wisconsin Department of Corrections",
      "Wisconsin Statewide Intelligence Center",
    ]);

    mockSearchAll.mockResolvedValue([
      {
        kind: "record",
        key: "madison-rec",
        title: "Madison ALPR Record",
        subtitle: "City of Madison · ALPR",
        snippet: "contract",
        score: 10,
        page_n: null,
        loose: false,
      },
      {
        kind: "record",
        key: "bend-rec",
        title: "Bend Axon Record",
        subtitle: "City of Bend · Axon",
        snippet: "axon",
        score: 9,
        page_n: null,
        loose: false,
      },
    ]);

    let renderer!: TestRenderer.ReactTestRenderer;
    await act(async () => {
      renderer = TestRenderer.create(
        <ThemeProvider initialMode="light">
          <SearchScreen />
        </ThemeProvider>,
      );
    });

    const input = renderer.root.findByProps({
      accessibilityLabel: "Search records and meetings",
    });
    await act(async () => {
      input.props.onChangeText("alpr");
    });
    await act(async () => {
      jest.advanceTimersByTime(250);
      await Promise.resolve();
    });

    const madisonPill = renderer.root.findAllByType(Pressable).find(
      (n) => n.props.accessibilityLabel === "Filter search results: City of Madison",
    );
    expect(madisonPill).toBeDefined();
    await act(async () => {
      madisonPill!.props.onPress();
    });

    const filteredTexts = collectText(renderer.root);
    expect(filteredTexts).toContain("Madison ALPR Record");
    expect(filteredTexts).not.toContain("Bend Axon Record");
  });

  it("shows common suggestions and recently added records when query is empty", async () => {
    mockListRecords.mockResolvedValueOnce([
      {
        slug: "recent-1",
        title: "Newly Added Surveillance Contract",
        agency: "City of Madison",
        added: "2026-12-18",
        date: "2026-12-18",
      },
    ]);
    mockSearchAll.mockResolvedValue([]);

    let renderer!: TestRenderer.ReactTestRenderer;
    await act(async () => {
      renderer = TestRenderer.create(
        <ThemeProvider initialMode="light">
          <SearchScreen />
        </ThemeProvider>,
      );
      await Promise.resolve();
    });

    const texts = collectText(renderer.root);
    expect(texts).toContain("Common suggestions");
    expect(texts).toContain("ALPR");
    expect(texts).toContain("Recently added");
    expect(texts).toContain("Newly Added Surveillance Contract");

    const alprChip = renderer.root.findAllByType(Pressable).find(
      (n) => n.props.accessibilityLabel === "Search for ALPR",
    );
    expect(alprChip).toBeDefined();
    await act(async () => {
      alprChip!.props.onPress();
    });
    const input = renderer.root.findByProps({
      accessibilityLabel: "Search records and meetings",
    });
    expect(input.props.value).toBe("ALPR");
  });
});
