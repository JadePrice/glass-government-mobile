import { initDatabase } from "../../src/data/db";
import {
  SEARCH_MEETINGS_MAX_AGE_MS,
  STATIC_JURISDICTIONS_URL,
  STATIC_MEETINGS_URL,
  syncMeetingsForSearch,
} from "../../src/data/legisSync";
import { tieredLibrarySearch } from "../../src/data/librarySearch";
import { buildFtsMatchQuery, searchAll } from "../../src/search/fts";
import { spanishToEnglishQuery } from "../../src/search/spanish";
import { InMemorySqliteAdapter } from "../helpers/inMemoryDb";
import jurisdictionsGolden from "../../fixtures/mobile-jurisdictions.golden.json";
import meetingsGolden from "../../fixtures/mobile-meetings.golden.json";

async function addRecord(db: InMemorySqliteAdapter, slug: string, title: string) {
  await db.runAsync("INSERT INTO records (slug, title) VALUES (?, ?)", [slug, title]);
  await db.runAsync("INSERT INTO records_fts (slug, title) VALUES (?, ?)", [slug, title]);
}

describe("accents and Spanish in search", () => {
  it("keeps an accented word whole", () => {
    expect(buildFtsMatchQuery("policía", [])).toBe('("policia")');
    expect(buildFtsMatchQuery("polici\u0301a", [])).toBe('("policia")');
    expect(buildFtsMatchQuery("O'Brien", [])).toBe('("o" AND "brien")');
  });

  it("finds the English words for a Spanish search, with or without accents", () => {
    expect(spanishToEnglishQuery("policía")).toBe("police");
    expect(spanishToEnglishQuery("POLICIA")).toBe("police");
    expect(spanishToEnglishQuery("cámaras de la policía")).toBe("camera police");
    expect(spanishToEnglishQuery("cámaras corporales")).toBe("body camera");
    expect(spanishToEnglishQuery("orden del día")).toBe("agenda");
    expect(spanishToEnglishQuery("contrato con Flock")).toBe("contract flock");
  });

  it("leaves English searches alone", () => {
    for (const q of ["", "police", "body camera", "corporal", "family reunion", "la crosse", "constructor"]) {
      expect(spanishToEnglishQuery(q)).toBeNull();
    }
    expect(spanishToEnglishQuery("reunión")).toBe("meeting");
  });

  it("finds English records from Spanish words, and accented names typed either way", async () => {
    const db = new InMemorySqliteAdapter();
    await initDatabase(db);
    await addRecord(db, "cam", "Police camera contract");
    await addRecord(db, "park", "Park budget");
    await addRecord(db, "name", "Letter from José Muñoz");
    const keys = async (query: string) =>
      (await searchAll(db, { query, scope: "all" })).map((h) => h.key);

    expect(await keys("policía")).toEqual(["cam"]);
    expect(await keys("policia")).toEqual(["cam"]);
    expect(await keys("cámaras de la policía")).toEqual(["cam"]);
    expect(await keys("Jose Munoz")).toEqual(["name"]);
    expect(await keys("José Muñoz")).toEqual(["name"]);
  });

  it("does not offer an English spelling correction for a Spanish word", async () => {
    const db = new InMemorySqliteAdapter();
    await initDatabase(db);
    await addRecord(db, "cam", "Body camera contract");
    await addRecord(db, "corp", "Corporate filing");
    await db.runAsync("INSERT INTO sync_meta (key, value, updated_at) VALUES (?, ?, ?)", [
      "search_vocab_json",
      JSON.stringify({ v: 1, terms: ["corporate", "camera", "body"], freq: [3, 2, 1], civic: {} }),
      "2026-12-25T00:00:00Z",
    ]);
    const { hits, info } = await tieredLibrarySearch(db, "cámaras corporales");
    expect(hits.map((h) => h.key)).toEqual(["cam"]);
    expect(info.corrections).toEqual([]);
  });
});

describe("syncMeetingsForSearch", () => {
  const feed = jest.fn(async (input: unknown) => {
    const url = String(input);
    const body =
      url === STATIC_MEETINGS_URL
        ? meetingsGolden
        : url === STATIC_JURISDICTIONS_URL
          ? jurisdictionsGolden
          : null;
    if (!body) throw new Error(`Unexpected URL: ${url}`);
    return { ok: true, status: 200, json: async () => body } as unknown as Response;
  });
  beforeEach(() => feed.mockClear());

  it("makes meetings searchable on a new install, then leaves a fresh copy alone", async () => {
    const db = new InMemorySqliteAdapter();
    await initDatabase(db);
    const search = () => searchAll(db, { query: "ALPR", scope: "meetings" });
    expect(await search()).toHaveLength(0);

    // Two callers at once share one download.
    expect(await Promise.all([syncMeetingsForSearch(db, feed), syncMeetingsForSearch(db, feed)])).toEqual([
      true,
      true,
    ]);
    expect(feed.mock.calls.filter(([u]) => u === STATIC_MEETINGS_URL)).toHaveLength(1);
    expect((await search()).length).toBeGreaterThan(0);

    feed.mockClear();
    expect(await syncMeetingsForSearch(db, feed)).toBe(false);
    expect(feed).not.toHaveBeenCalled();

    const later = Date.now() + SEARCH_MEETINGS_MAX_AGE_MS + 1000;
    expect(await syncMeetingsForSearch(db, feed, later)).toBe(true);
  });

  it("does not fail Search when the feed cannot be reached", async () => {
    const db = new InMemorySqliteAdapter();
    await initDatabase(db);
    const offline = async () => {
      throw new Error("offline");
    };
    expect(await syncMeetingsForSearch(db, offline as unknown as typeof fetch)).toBe(false);
  });
});
