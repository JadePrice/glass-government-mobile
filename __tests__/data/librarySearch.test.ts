import { initDatabase } from "../../src/data/db";
import {
  buildSearchResults,
  clearRecentSearches,
  emptySuggestions,
  filterSuggestions,
  loadRecentSearches,
  matchCountLine,
  rememberSearch,
  resultsNotice,
  snippetParts,
  snippetText,
  topMatchSuggestions,
} from "../../src/data/librarySearch";
import type { SearchHit, StoredRecord } from "../../src/types/contracts";
import { InMemorySqliteAdapter } from "../helpers/inMemoryDb";

function rec(slug: string, extra: Partial<StoredRecord> = {}): StoredRecord {
  return {
    slug, title: slug, citation: "", agency: "", date: "", summary: "", notes: "", verified: "",
    archive_url: "", group: "G", facets: {}, browse: {}, badge: "", badge_kind: "", added: "",
    sort_title: slug, display: {}, file: null, pages_url: null, thumb_url: null, download_state: "none",
    local_pdf_path: null, local_pdf_sha256: null, verified_at: null, last_read_page: 1, ...extra,
  };
}
function hit(key: string, extra: Partial<SearchHit> = {}): SearchHit {
  return { kind: "record", key, title: key, subtitle: "", snippet: "", score: 1, page_n: null, loose: false, ...extra };
}

describe("excerpts", () => {
  it("bolds the engine's [marked] words and never shows the brackets", () => {
    expect(snippetParts("...the [Axon] body [camera] contract")).toEqual([
      { text: "...the ", hit: false },
      { text: "Axon", hit: true },
      { text: " body ", hit: false },
      { text: "camera", hit: true },
      { text: " contract", hit: false },
    ]);
    expect(snippetText("the [Axon] contract")).toBe("the Axon contract");
  });
  it("shows an unpaired bracket as typed", () => {
    expect(snippetText("see [1 and more")).toBe("see [1 and more");
  });
});

describe("results", () => {
  const pool = [
    rec("a", { title: "Flock camera contract", catalog_n: 2 }),
    rec("b", { title: "Budget memo", summary: "mentions flock camera once", catalog_n: 0 }),
    rec("c", { title: "Unrelated", catalog_n: 1 }),
    rec("d", { title: "Cameras in parks", catalog_n: 3 }),
  ];
  it("puts whole-query matches first in list order, then ranked hits, each once, only from the pool", () => {
    const hits = [hit("d", { snippet: "[camera]" }), hit("a", { snippet: "[flock] [camera]" }), hit("zz")];
    const out = buildSearchResults(pool, hits, "flock camera");
    expect(out.map((r) => r.record.slug)).toEqual(["b", "a", "d"]);
    expect(out[1].hit?.snippet).toBe("[flock] [camera]");
    expect(out[0].hit).toBeNull();
  });
  it("says so when only the looser match found anything", () => {
    const loose = buildSearchResults(pool, [hit("c", { loose: true })], "zebra camera");
    expect(resultsNotice(loose, "zebra camera")).toBe(
      'No record has all the words in "zebra camera". Showing records with some of them.',
    );
    const exact = buildSearchResults(pool, [hit("c"), hit("d", { loose: true })], "zebra camera");
    expect(resultsNotice(exact, "zebra camera")).toBeNull();
  });
  it("counts like the website", () => {
    expect(matchCountLine(12, 489)).toBe("12 of 489 records match");
  });
});

describe("suggestions", () => {
  const records = [
    rec("1", { agency: "Madison Police Department", group: "Madison Police", browse: { type: ["Policy"] } }),
    rec("2", { agency: "Madison Police Department", group: "Madison Police", browse: { type: ["Report"] } }),
    rec("3", { agency: "Federal Bureau of Investigation", group: "COINTELPRO", browse: { type: ["FBI file"] } }),
  ];
  it("offers agencies, collections and record types whose name holds the words, with counts", () => {
    expect(filterSuggestions(records, "madison")).toEqual([
      { label: "Agencies", items: [{ kind: "filter", label: "Madison Police Department", value: "Madison Police Department", filter: "agency", count: 2 }] },
      { label: "Collections", items: [{ kind: "filter", label: "Madison Police", value: "Madison Police", filter: "collection", count: 2 }] },
    ]);
    expect(filterSuggestions(records, "fbi")).toEqual([
      { label: "Record types", items: [{ kind: "filter", label: "FBI file", value: "FBI file", filter: "type", count: 1 }] },
    ]);
  });
  it("offers the top five matches", () => {
    const top = topMatchSuggestions([1, 2, 3, 4, 5, 6].map((n) => hit(`r${n}`)));
    expect(top[0].label).toBe("Top matches");
    expect(top[0].items.map((i) => i.value)).toEqual(["r1", "r2", "r3", "r4", "r5"]);
  });
  it("with nothing typed, offers recent searches and the newest records", () => {
    const groups = emptySuggestions(["axon"], [rec("old", { date: "1970-01-01" }), rec("new", { date: "2026-11-19" }), rec("undated")]);
    expect(groups.map((g) => g.label)).toEqual(["Recent searches", "Recent documents"]);
    expect(groups[1].items.map((i) => i.value)).toEqual(["new", "old"]);
  });
});

describe("recent searches", () => {
  it("keeps the last five on this device, newest first, each once, and clears", async () => {
    const db = new InMemorySqliteAdapter();
    await initDatabase(db);
    for (const q of ["a", "b", "c", "a", "d", "e", "f", "  "]) await rememberSearch(db, q);
    expect(await loadRecentSearches(db)).toEqual(["f", "e", "d", "a", "c"]);
    await clearRecentSearches(db);
    expect(await loadRecentSearches(db)).toEqual([]);
  });
});
