import vectors from "../../fixtures/reader-vectors.golden.json";
import { parseDelimited } from "../../src/reader/contracts/delimited";
import { CITE_PAGE_FALLBACK, CITE_UNRESOLVED } from "../../src/reader/contracts/messages";
import { searchPages } from "../../src/reader/contracts/search";
import { SPREAD_MIN_WIDTH, spreadPagesFor, type SpreadPairing } from "../../src/reader/contracts/spread";

// Every expected value here was computed by the web engine itself
// (reading-room-reader/contract/gen_mobile_vectors.js). Do not edit the
// fixture by hand: rerun tools/refresh-contract.sh.

describe("reader vectors from the web engine", () => {
  it("search matches the engine on every case", () => {
    expect(vectors.search.cases.length).toBeGreaterThan(10);
    for (const c of vectors.search.cases) {
      expect({ query: c.query, limit: c.limit, result: searchPages(vectors.search.pages, c.query, c.limit) }).toEqual({
        query: c.query,
        limit: c.limit,
        result: c.result,
      });
    }
  });

  it("CSV/TSV parsing matches the engine on every case", () => {
    for (const c of vectors.csv) {
      const got = parseDelimited(c.text, c.delimiter);
      expect({ name: c.name, rows: got.rows, detected: got.delimiter }).toEqual({
        name: c.name,
        rows: c.rows,
        detected: c.detected,
      });
    }
  });

  it("spread pairing matches the engine for both pairings", () => {
    expect(vectors.spread.length).toBe(42);
    for (const c of vectors.spread) {
      expect([c.pairing, c.total, c.n, spreadPagesFor(c.n, c.total, c.pairing as SpreadPairing)]).toEqual([
        c.pairing,
        c.total,
        c.n,
        c.pages,
      ]);
    }
  });

  it("uses the engine's wording and limits", () => {
    expect(CITE_PAGE_FALLBACK).toBe(vectors.messages.cite_page_fallback);
    expect(CITE_UNRESOLVED).toBe(vectors.messages.cite_unresolved);
    expect(SPREAD_MIN_WIDTH).toBe(vectors.limits.spread_min_width);
  });
});
