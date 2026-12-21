import { createHash } from "crypto";
import catalogGolden from "../../fixtures/mobile-catalog.golden.json";
import manifestGolden from "../../fixtures/mobile-manifest.golden.json";
import vocabGolden from "../../fixtures/search-vocab.golden.json";
import { initDatabase, migrateSchema } from "../../src/data/db";
import {
  agencyOptions,
  buildCollectionSummaries,
  orderGroupsNewestFirst,
  recordAgencies,
  sortRecordsFlat,
} from "../../src/data/libraryView";
import { listRecords, MANIFEST_URL, syncReadingRoom } from "../../src/data/roomSync";
import type { StoredRecord } from "../../src/types/contracts";
import { InMemorySqliteAdapter } from "../helpers/inMemoryDb";

const sha256 = (text: string) => createHash("sha256").update(text, "utf8").digest("hex");

function response(body: unknown): Response {
  const text = typeof body === "string" ? body : JSON.stringify(body);
  return { ok: true, status: 200, headers: new Headers(), text: async () => text, json: async () => JSON.parse(text) } as unknown as Response;
}

function rec(slug: string, extra: Partial<StoredRecord>): StoredRecord {
  return {
    slug,
    title: slug,
    citation: "",
    agency: "",
    date: "",
    summary: "",
    notes: "",
    verified: "",
    archive_url: "",
    group: "G",
    facets: {},
    browse: {},
    badge: "",
    badge_kind: "",
    added: "",
    sort_title: slug,
    display: {},
    file: null,
    pages_url: null,
    thumb_url: null,
    download_state: "none",
    local_pdf_path: null,
    local_pdf_sha256: null,
    verified_at: null,
    last_read_page: 1,
    ...extra,
  };
}

describe("agency filter values", () => {
  it("uses the catalog's browse.agency list, as the website's filter does", () => {
    expect(
      recordAgencies({
        agency: "City of Madison, Common Council, District 17",
        browse: { agency: ["City of Madison Common Council, District 17", "Wisconsin Department of Military Affairs"] },
      }),
    ).toEqual(["City of Madison Common Council, District 17", "Wisconsin Department of Military Affairs"]);
  });
  it("falls back to the raw agency text split on ';' when browse.agency is empty", () => {
    expect(recordAgencies({ agency: "A; B", browse: {} })).toEqual(["A", "B"]);
    expect(recordAgencies({ agency: "A", browse: { agency: [] } })).toEqual(["A"]);
  });
  it("offers only agencies present in the records in view, most records first, with counts", () => {
    const pool = [
      { agency: "FBI", browse: {} },
      { agency: "FBI", browse: {} },
      { agency: "MPD; FBI", browse: {} },
      { agency: "DOJ", browse: {} },
    ];
    expect(agencyOptions(pool, "ALL")).toEqual([
      { agency: "FBI", count: 3 },
      { agency: "DOJ", count: 1 },
      { agency: "MPD", count: 1 },
    ]);
  });
  it("keeps a selected agency outside the pool, at zero, so it can be cleared", () => {
    expect(agencyOptions([{ agency: "FBI", browse: {} }], "MPD")).toEqual([
      { agency: "FBI", count: 1 },
      { agency: "MPD", count: 0 },
    ]);
  });
});

describe("website sort", () => {
  const records = [
    rec("b", { sort_title: "Beta", date: "2026-05-01", catalog_n: 1 }),
    rec("a", { sort_title: "alpha", date: "", catalog_n: 2 }),
    rec("c", { sort_title: "Gamma", date: "2026-05-01", catalog_n: 0 }),
    rec("d", { sort_title: "delta", date: "1971-03-08", catalog_n: 3 }),
  ];
  it("default is the catalog's list order", () => {
    expect(sortRecordsFlat(records, "default").map((r) => r.slug)).toEqual(["c", "b", "a", "d"]);
  });
  it("date sorts keep catalog order for ties and put undated records last both ways", () => {
    expect(sortRecordsFlat(records, "date-desc").map((r) => r.slug)).toEqual(["c", "b", "d", "a"]);
    expect(sortRecordsFlat(records, "date-asc").map((r) => r.slug)).toEqual(["d", "c", "b", "a"]);
  });
  it("title compares the lowercased sort title", () => {
    expect(sortRecordsFlat(records, "title").map((r) => r.slug)).toEqual(["a", "b", "d", "c"]);
  });
  it("records without a catalog position (before a re-sync) fall back to sort title", () => {
    const old = [rec("z", { sort_title: "Zed" }), rec("y", { sort_title: "Why" })];
    expect(sortRecordsFlat(old, "default").map((r) => r.slug)).toEqual(["y", "z"]);
  });
});

describe("collections, newest first", () => {
  const records = [
    rec("cointel", { group: "COINTELPRO", date: "", catalog_n: 0 }),
    rec("old", { group: "HUAC", date: "1964-01-01", catalog_n: 1 }),
    rec("housing", { group: "Housing", date: "2026-06-25", catalog_n: 2 }),
    rec("disability", { group: "Disability", date: "2026-06-25", catalog_n: 3 }),
    rec("oim", { group: "OIM", date: "2026-11-19", catalog_n: 4 }),
  ];
  const upstream = [
    { slug: "cointelpro", title: "COINTELPRO" },
    { slug: "huac", title: "HUAC" },
    { slug: "housing", title: "Housing" },
    { slug: "disability", title: "Disability" },
  ];
  it("orders collections by their newest record, ties in the catalog's collection order, undated last", () => {
    expect(orderGroupsNewestFirst(records, upstream)).toEqual(["OIM", "Housing", "Disability", "HUAC", "COINTELPRO"]);
  });
  it("the Library hub lists collections in that order, not by size", () => {
    const many = [...records, rec("h2", { group: "HUAC", date: "1960-01-01", catalog_n: 5 })];
    expect(buildCollectionSummaries(many, upstream).map((c) => c.group)).toEqual([
      "OIM",
      "Housing",
      "Disability",
      "HUAC",
      "COINTELPRO",
    ]);
  });
});

describe("catalog order through sync", () => {
  it("stores each record's catalog position", async () => {
    const text = JSON.stringify(catalogGolden);
    const manifest = { ...manifestGolden, catalog_sha256: sha256(text) };
    const db = new InMemorySqliteAdapter();
    await initDatabase(db);
    await syncReadingRoom(db, {
      fetchImpl: async (input) => {
        const url = String(input);
        if (url === MANIFEST_URL) return response(manifest);
        if (url === "https://glassgovernment.org" + manifest.catalog_url) return response(text);
        if (url === "https://glassgovernment.org" + manifest.vocab_url) return response(vocabGolden);
        throw new Error(`Unexpected URL: ${url}`);
      },
      verifySha256: async (data) => sha256(data),
    });
    const stored = await listRecords(db);
    const bySlug = new Map(stored.map((r) => [r.slug, r.catalog_n]));
    (catalogGolden as { documents: Array<{ slug: string }> }).documents.forEach((doc, i) => {
      expect(bySlug.get(doc.slug)).toBe(i);
    });
  });

  it("an older database gains the column and forgets its catalog hash, so the next sync fills it", async () => {
    const db = new InMemorySqliteAdapter();
    await db.execAsync("CREATE TABLE IF NOT EXISTS records (slug TEXT PRIMARY KEY, title TEXT NOT NULL, citations_json TEXT)");
    await db.execAsync("CREATE TABLE IF NOT EXISTS sync_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at TEXT NOT NULL)");
    await db.runAsync("INSERT INTO sync_meta (key, value, updated_at) VALUES (?, ?, ?)", ["room_catalog_sha256", "abc", "t"]);
    await db.runAsync("INSERT INTO sync_meta (key, value, updated_at) VALUES (?, ?, ?)", ["other", "keep", "t"]);
    await migrateSchema(db);
    const names = (await db.getAllAsync<{ name: string }>("PRAGMA table_info(records)")).map((c) => c.name);
    expect(names).toContain("catalog_n");
    const meta = await db.getAllAsync<{ key: string }>("SELECT key FROM sync_meta");
    expect(meta.map((m) => m.key)).toEqual(["other"]);
  });
});

describe("collections, newest first, with the catalog's periods", () => {
  it("places an undated collection by the last year of its period; a dated record wins over the period", () => {
    const records = [
      rec("cointel", { group: "COINTELPRO", date: "", catalog_n: 0 }),
      rec("hoodwink", { group: "Hoodwink", date: "", catalog_n: 1 }),
      rec("panthers", { group: "Panthers", date: "1966-10-15", catalog_n: 2 }),
      rec("oim", { group: "OIM", date: "2026-11-19", catalog_n: 3 }),
      rec("none", { group: "No period", date: "", catalog_n: 4 }),
    ];
    const upstream = [
      { slug: "c", title: "COINTELPRO", years: "1968–1971" },
      { slug: "h", title: "Hoodwink", years: "1966–1968" },
      { slug: "p", title: "Panthers", years: "1966–1973" },
      { slug: "o", title: "OIM", years: "2025–2026" },
    ];
    expect(orderGroupsNewestFirst(records, upstream)).toEqual(["OIM", "COINTELPRO", "Hoodwink", "Panthers", "No period"]);
  });
});
