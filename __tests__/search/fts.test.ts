import { createHash } from "crypto";
import fs from "fs";
import path from "path";
import manifestGolden from "../../fixtures/mobile-manifest.golden.json";
import meetingsGolden from "../../fixtures/mobile-meetings.golden.json";
import vocabGolden from "../../fixtures/search-vocab.golden.json";
import { initDatabase } from "../../src/data/db";
import {
  STATIC_JURISDICTIONS_URL,
  STATIC_MEETINGS_URL,
  syncStaticLegistar,
} from "../../src/data/legisSync";
import {
  fetchRecordPages,
  MANIFEST_URL,
  syncReadingRoom,
} from "../../src/data/roomSync";
import {
  buildFtsMatchQuery,
  buildTightFtsMatchQuery,
  expandCivicQuery,
  maskSensitive,
  searchAll,
} from "../../src/search/fts";
import type { SearchVocab } from "../../src/types/contracts";
import { InMemorySqliteAdapter } from "../helpers/inMemoryDb";
import jurisdictionsGolden from "../../fixtures/mobile-jurisdictions.golden.json";

function makeResponse(body: unknown, status = 200): Response {
  const text = typeof body === "string" ? body : JSON.stringify(body);
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: new Headers(),
    text: async () => text,
    json: async () => JSON.parse(text),
  } as unknown as Response;
}

describe("search/fts", () => {
  let db: InMemorySqliteAdapter;
  const rawCatalogText = fs.readFileSync(
    path.join(__dirname, "../../fixtures/mobile-catalog.golden.json"),
    "utf8",
  );

  beforeEach(async () => {
    db = new InMemorySqliteAdapter();
    await initDatabase(db);

    await syncReadingRoom(db, {
      fetchImpl: async (input) => {
        const url = String(input);
        if (url === MANIFEST_URL) return makeResponse(manifestGolden);
        if (url.includes("catalog.")) return makeResponse(rawCatalogText);
        return makeResponse(vocabGolden);
      },
      verifySha256: async (d) =>
        createHash("sha256").update(d, "utf8").digest("hex"),
    });

    await syncStaticLegistar(db, async (input) => {
      const url = String(input);
      if (url === STATIC_MEETINGS_URL) return makeResponse(meetingsGolden);
      if (url === STATIC_JURISDICTIONS_URL) {
        return makeResponse(jurisdictionsGolden);
      }
      throw new Error(`Unexpected URL: ${url}`);
    });
  });

  it("masks Social Security numbers in indexed text", () => {
    const masked = maskSensitive("Subject SSN 123-45-6789 and 987 65 4321.");
    expect(masked).not.toContain("123-45-6789");
    expect(masked).not.toContain("987 65 4321");
    expect(maskSensitive("Invalid 000-12-3456 stays")).toContain("000-12-3456");
  });

  it("expands civic acronyms from built-in thesaurus and synced SearchVocab", () => {
    const expansions = expandCivicQuery("ALPR");
    expect(expansions).toContain("flock safety");
    expect(expansions).toContain("automated license plate reader");

    const customVocab: SearchVocab = {
      v: 1,
      terms: [],
      freq: [],
      civic: { lpr: ["license plate reader"] },
    };
    expect(expandCivicQuery("LPR", customVocab)).toEqual([
      "license plate reader",
    ]);
  });

  it("searches records and meetings with civic synonym expansion (ALPR -> Flock Safety)", async () => {
    // Both Flock Safety contract (title: Flock Safety, summary: ALPR) and Dane County Sheriff Flock meeting match!
    const allHits = await searchAll(db, { query: "ALPR", scope: "all" });
    expect(allHits.some((h) => h.kind === "record" && h.key === "flock-safety-contract")).toBe(true);
    expect(allHits.some((h) => h.kind === "meeting" && h.key === "28001")).toBe(true);
    expect(allHits.some((h) => h.kind === "meeting" && h.key === "5001")).toBe(true);

    // Scope filtering
    const libraryOnly = await searchAll(db, {
      query: "ALPR",
      scope: "library",
      agency: "Dane County Sheriff",
    });
    expect(libraryOnly).toHaveLength(1);
    expect(libraryOnly[0].key).toBe("flock-safety-contract");

    const daneOnly = await searchAll(db, {
      query: "ALPR",
      scope: "meetings",
      jurisdiction: "dane",
    });
    expect(daneOnly).toHaveLength(1);
    expect(daneOnly[0].key).toBe("5001");
  });

  it("weights title matches higher than body_text matches and surfaces page_n for page hits", async () => {
    await fetchRecordPages(
      db,
      "federal-benefits-rule-12",
      "/library/federal-benefits-rule-12/pages.ef9ec20ad309.json",
      async () =>
        makeResponse({
          schema_version: 1,
          slug: "federal-benefits-rule-12",
          total: 2,
          pages: [
            { n: 1, provenance: "ocr", text: "General definitions." },
            {
              n: 2,
              provenance: "ocr",
              text: "Mentions surveillance hardware in passing.",
            },
          ],
        }),
    );

    // "Surveillance" is in the TITLE of madison-surveillance-report-2026 (weight 10.0)
    // and only in page 2 BODY of federal-benefits-rule-12 (weight 1.0)
    const hits = await searchAll(db, {
      query: "surveillance",
      scope: "library",
    });
    expect(hits.length).toBe(2);
    expect(hits[0].key).toBe("madison-surveillance-report-2026");
    expect(hits[0].score).toBeGreaterThan(hits[1].score);
    expect(hits[1].key).toBe("federal-benefits-rule-12");
    expect(hits[1].page_n).toBe(2);
  });

  it("builds tight metadata/NEAR FTS5 queries for multi-word searches and keeps single-word queries unchanged", () => {
    expect(buildTightFtsMatchQuery("axon body", [])).toBe(
      '({title summary citation notes agency group_name} : ("axon" AND "body")) OR (body_text : NEAR("axon" "body", 15))',
    );
    expect(buildTightFtsMatchQuery("axon", [])).toBe(buildFtsMatchQuery("axon", []));
  });

  it("splits multi-word record hits into tight (metadata or nearby body) before loose (far apart)", async () => {
    await db.runAsync(
      `INSERT INTO records (slug, title, citation, agency, date, summary, notes, verified, archive_url, group_name)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        "axon-tight-meta",
        "Axon Body Camera Policy",
        "MPD (2026).",
        "Madison Police Department",
        "2026-01-10",
        "Department body camera policy.",
        "",
        "2026-01-11",
        "https://glassgovernment.org/library/axon-tight-meta/",
        "Policing",
      ],
    );
    await db.runAsync(
      `INSERT INTO records_fts (slug, title, summary, citation, notes, agency, group_name, body_text)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        "axon-tight-meta",
        "Axon Body Camera Policy",
        "Department body camera policy.",
        "MPD (2026).",
        "",
        "Madison Police Department",
        "Policing",
        "",
      ],
    );

    // Near hit in body_text (within 15 tokens)
    await fetchRecordPages(
      db,
      "madison-surveillance-report-2026",
      "/library/madison-surveillance-report-2026/pages.json",
      async () =>
        makeResponse({
          schema_version: 1,
          slug: "madison-surveillance-report-2026",
          total: 2,
          pages: [
            { n: 1, provenance: "ocr", text: "Overview of annual purchases." },
            {
              n: 2,
              provenance: "ocr",
              text: "Officers received Axon body worn hardware in April.",
            },
          ],
        }),
    );

    // Far-apart hit: "axon" on page 1 and "body" 40 words later on page 2
    const filler = Array.from({ length: 40 }, () => "unrelated").join(" ");
    await fetchRecordPages(
      db,
      "federal-benefits-rule-12",
      "/library/federal-benefits-rule-12/pages.ef9ec20ad309.json",
      async () =>
        makeResponse({
          schema_version: 1,
          slug: "federal-benefits-rule-12",
          total: 2,
          pages: [
            { n: 1, provenance: "ocr", text: `Page one mentions axon once. ${filler}` },
            { n: 2, provenance: "ocr", text: `${filler} Every person in the body agreed.` },
          ],
        }),
    );

    const hits = await searchAll(db, {
      query: "axon body",
      scope: "library",
    });

    const tight = hits.filter((h) => !h.loose);
    const loose = hits.filter((h) => h.loose);
    expect(tight.map((h) => h.key)).toEqual([
      "axon-tight-meta",
      "madison-surveillance-report-2026",
    ]);
    expect(loose.map((h) => h.key)).toEqual(["federal-benefits-rule-12"]);
    expect(hits.map((h) => h.key)).toEqual([
      "axon-tight-meta",
      "madison-surveillance-report-2026",
      "federal-benefits-rule-12",
    ]);
  });
});
