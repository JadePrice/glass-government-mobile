import { createHash } from "crypto";
import fs from "fs";
import path from "path";
import catalogGolden from "../../fixtures/mobile-catalog.golden.json";
import manifestGolden from "../../fixtures/mobile-manifest.golden.json";
import vocabGolden from "../../fixtures/search-vocab.golden.json";
import {
  assertAllowedFetchUrl,
  isAllowedExternalUrl,
  resolveLegisUrl,
  resolveLibraryUrl,
} from "../../src/data/allowlist";
import { initDatabase } from "../../src/data/db";
import { addToDossier, createDossier, listDossierItems } from "../../src/data/dossiers";
import {
  fetchRecordPages,
  getRecord,
  getRecordPages,
  getStoredCollections,
  listRecords,
  MANIFEST_URL,
  purgeSingleSlug,
  RETRACTION_TOMBSTONE,
  rowToStoredRecord,
  setLastReadPage,
  syncReadingRoom,
} from "../../src/data/roomSync";
import type {
  MobileCatalog,
  MobileCatalogDocument,
  MobileManifest,
  PagesDocument,
} from "../../src/types/contracts";
import { InMemorySqliteAdapter } from "../helpers/inMemoryDb";

function sha256(text: string): string {
  return createHash("sha256").update(text, "utf8").digest("hex");
}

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

describe("allowlist", () => {
  it("allows glassgovernment.org and legis.glassgovernment.org HTTPS and expected relative paths", () => {
    expect(assertAllowedFetchUrl(MANIFEST_URL).toString()).toBe(MANIFEST_URL);
    expect(assertAllowedFetchUrl("/library/mobile/catalog.json").toString()).toBe(
      "https://glassgovernment.org/library/mobile/catalog.json",
    );
    expect(assertAllowedFetchUrl("/feeds/data/mobile-meetings.v1.json").toString()).toBe(
      "https://glassgovernment.org/feeds/data/mobile-meetings.v1.json",
    );
    expect(assertAllowedFetchUrl("/legiskit/api/upcoming?jurisdiction=madison").toString()).toBe(
      "https://legis.glassgovernment.org/legiskit/api/upcoming?jurisdiction=madison",
    );
    expect(resolveLibraryUrl("/library/flock-safety-contract/pages.json")).toBe(
      "https://glassgovernment.org/library/flock-safety-contract/pages.json",
    );
    expect(resolveLegisUrl("/legiskit/api/bodies")).toBe(
      "https://legis.glassgovernment.org/legiskit/api/bodies",
    );
  });

  it("rejects http://, javascript:, file://, protocol-relative, and arbitrary hosts", () => {
    for (const bad of [
      "http://glassgovernment.org/library/mobile/manifest.v1.json",
      "https://evil.com/library/mobile/manifest.v1.json",
      "javascript:alert(1)",
      "file:///etc/passwd",
      "//evil.com/library/a.json",
      "/other/unlisted/path.json",
      "https://user:pass@glassgovernment.org/library/a.json",
    ]) {
      expect(() => assertAllowedFetchUrl(bad)).toThrow();
    }
  });

  it("validates external URLs and allowlisted mailto addresses", () => {
    expect(isAllowedExternalUrl("https://madison.legistar.com/MeetingDetail.aspx?ID=1")).toBe(true);
    expect(isAllowedExternalUrl("https://dane.legistar1.com/file.pdf")).toBe(true);
    expect(isAllowedExternalUrl("https://www.cityofmadison.com/watchmeetings")).toBe(true);
    expect(isAllowedExternalUrl("https://board.danecounty.gov/attend-meeting")).toBe(true);
    expect(isAllowedExternalUrl("https://www.countyofdane.com/")).toBe(true);
    expect(isAllowedExternalUrl("https://archive.org/details/example")).toBe(true);
    expect(isAllowedExternalUrl("https://foiafriend.org/")).toBe(true);
    expect(isAllowedExternalUrl("mailto:info@glassgovernment.org")).toBe(true);
    expect(isAllowedExternalUrl("mailto:County_Board_Recipients@danecounty.gov")).toBe(true);

    expect(isAllowedExternalUrl("http://madison.legistar.com/")).toBe(false);
    expect(isAllowedExternalUrl("https://tracker.example.com/")).toBe(false);
    expect(isAllowedExternalUrl("javascript:void(0)")).toBe(false);
    expect(isAllowedExternalUrl("mailto:anyone@evil.com")).toBe(false);
  });
});

describe("roomSync", () => {
  let db: InMemorySqliteAdapter;
  const rawCatalogText = fs.readFileSync(
    path.join(__dirname, "../../fixtures/mobile-catalog.golden.json"),
    "utf8",
  );

  beforeEach(async () => {
    db = new InMemorySqliteAdapter();
    await initDatabase(db);
  });

  it("syncs golden manifest/catalog, verifies SHA-256, caches vocab, and skips when unchanged", async () => {
    const fetchMock: typeof fetch = async (input) => {
      const url = String(input);
      if (url === MANIFEST_URL) {
        return makeResponse(manifestGolden);
      }
      if (url === "https://glassgovernment.org" + manifestGolden.catalog_url) {
        return makeResponse(rawCatalogText);
      }
      if (url === "https://glassgovernment.org" + manifestGolden.vocab_url) {
        return makeResponse(vocabGolden);
      }
      throw new Error(`Unexpected URL: ${url}`);
    };

    const first = await syncReadingRoom(db, {
      fetchImpl: fetchMock,
      verifySha256: async (data) => sha256(data),
    });
    expect(first.updated).toBe(true);
    expect(first.recordsCount).toBe(3);
    expect(first.purgedSlugs).toEqual(["retracted-item"]);

    const records = await listRecords(db);
    expect(records.map((r) => r.slug)).toEqual([
      "madison-surveillance-report-2026",
      "federal-benefits-rule-12",
      "flock-safety-contract",
    ]);

    const flock = await getRecord(db, "flock-safety-contract");
    expect(flock?.file?.view_sha256).toBe("b".repeat(64));
    expect(flock?.display.gate).toBe(true);

    const reg = await getRecord(db, "federal-benefits-rule-12");
    expect(reg?.file).toBeNull();
    expect(reg?.display.no_file).toContain("Text-only");

    const vocabMeta = await db.getFirstAsync<{ value: string }>(
      "SELECT value FROM sync_meta WHERE key = ?",
      ["search_vocab_json"],
    );
    expect(JSON.parse(vocabMeta!.value).civic.alpr).toContain("flock safety");

    // Second sync with identical catalog_sha256 should short-circuit
    let catalogFetches = 0;
    const second = await syncReadingRoom(db, {
      fetchImpl: async (input) => {
        if (String(input) === MANIFEST_URL) {
          return makeResponse(manifestGolden);
        }
        catalogFetches++;
        throw new Error("Should not fetch catalog when unchanged");
      },
    });
    expect(second.updated).toBe(false);
    expect(second.recordsCount).toBe(3);
    expect(catalogFetches).toBe(0);
  });

  it("refuses catalog sync on SHA-256 mismatch", async () => {
    const fetchMock: typeof fetch = async (input) => {
      const url = String(input);
      if (url === MANIFEST_URL) {
        return makeResponse(manifestGolden);
      }
      return makeResponse('{"schema_version":1,"documents":[]}');
    };

    await expect(
      syncReadingRoom(db, {
        fetchImpl: fetchMock,
        verifySha256: async (data) => sha256(data),
      }),
    ).rejects.toThrow(/SHA-256 mismatch/i);
  });

  it("refuses the catalog when this device cannot compute SHA-256 (fails closed)", async () => {
    const fetchMock: typeof fetch = async (input) => {
      const url = String(input);
      if (url === MANIFEST_URL) return makeResponse(manifestGolden);
      return makeResponse(rawCatalogText);
    };
    await expect(
      syncReadingRoom(db, { fetchImpl: fetchMock, verifySha256: async () => null }),
    ).rejects.toThrow(/could not be verified/i);
    const row = await db.getFirstAsync<{ cnt: number }>("SELECT COUNT(*) AS cnt FROM records");
    expect(Number(row?.cnt ?? 0)).toBe(0);
  });

  it("migrates redirected dossier bookmarks and purges retracted/removed records and PDFs", async () => {
    const deletedPaths: string[] = [];

    // Seed an older catalog with an item that gets retracted, a redirect source, and a record whose sha changes
    const goldenDocs = catalogGolden.documents as unknown as MobileCatalogDocument[];
    const oldDoc1: MobileCatalogDocument = {
      ...goldenDocs[0],
      slug: "old-flock-slug",
      title: "Old Flock Slug",
    };
    const oldRetracted: MobileCatalogDocument = {
      ...goldenDocs[1],
      slug: "retracted-item",
      title: "Retracted Item",
    };
    const oldChangedFile: MobileCatalogDocument = {
      ...goldenDocs[0],
      slug: "flock-safety-contract",
      file: {
        ...goldenDocs[0].file!,
        sha256: "9".repeat(64),
      },
    };
    const oldCatalog: MobileCatalog = {
      ...(catalogGolden as unknown as MobileCatalog),
      documents: [oldDoc1, oldRetracted, oldChangedFile],
    };
    const oldCatalogText = JSON.stringify(oldCatalog);
    const oldManifest: MobileManifest = {
      schema_version: 1,
      pack_hash: "oldpack",
      catalog_url: "/library/mobile/catalog.old.json",
      catalog_sha256: sha256(oldCatalogText),
      vocab_url: null,
      search_weights: manifestGolden.search_weights,
      redirects: [],
      excluded_slugs: [],
    };

    await syncReadingRoom(db, {
      fetchImpl: async (input) =>
        String(input) === MANIFEST_URL
          ? makeResponse(oldManifest)
          : makeResponse(oldCatalogText),
      verifySha256: async (d) => sha256(d),
    });

    // Simulate downloaded PDFs on both retracted-item and flock-safety-contract
    await db.runAsync(
      "UPDATE records SET download_state = 'verified', local_pdf_path = ?, local_pdf_sha256 = ? WHERE slug = ?",
      ["file:///docs/retracted-item.pdf", "c".repeat(64), "retracted-item"],
    );
    await db.runAsync(
      "UPDATE records SET download_state = 'verified', local_pdf_path = ?, local_pdf_sha256 = ?, last_read_page = 4 WHERE slug = ?",
      ["file:///docs/flock-old.pdf", "9".repeat(64), "flock-safety-contract"],
    );

    // Add dossier bookmarks for redirected and retracted records
    const dossier = await createDossier(db, "ALPR Research");
    await addToDossier(db, {
      dossierId: dossier.id,
      kind: "record",
      targetKey: "old-flock-slug",
      titleSnapshot: "Old Flock Slug",
      pageN: 2,
    });
    await addToDossier(db, {
      dossierId: dossier.id,
      kind: "record",
      targetKey: "retracted-item",
      titleSnapshot: "Retracted Item",
    });

    // Now sync golden manifest (redirects old-flock-slug/ -> flock-safety-contract/, excludes retracted-item, changes flock sha)
    const res = await syncReadingRoom(db, {
      fetchImpl: async (input) => {
        const url = String(input);
        if (url === MANIFEST_URL) return makeResponse(manifestGolden);
        if (url.includes("catalog.")) return makeResponse(rawCatalogText);
        return makeResponse(vocabGolden);
      },
      verifySha256: async (d) => sha256(d),
      deleteFile: async (p) => {
        deletedPaths.push(p);
      },
    });

    expect(res.updated).toBe(true);
    expect(res.migratedSlugs).toEqual([
      { from: "old-flock-slug", to: "flock-safety-contract" },
    ]);
    expect(res.purgedSlugs).toContain("retracted-item");
    expect(deletedPaths).toContain("file:///docs/retracted-item.pdf");
    expect(deletedPaths).toContain("file:///docs/flock-old.pdf");

    expect(await getRecord(db, "retracted-item")).toBeNull();

    const refreshedFlock = await getRecord(db, "flock-safety-contract");
    expect(refreshedFlock?.download_state).toBe("none");
    expect(refreshedFlock?.local_pdf_path).toBeNull();

    const items = await listDossierItems(db, dossier.id);
    const migrated = items.find((i) => i.target_key === "flock-safety-contract");
    expect(migrated).toBeDefined();
    expect(migrated?.page_n).toBe(2);
    expect(migrated?.tombstone).toBeNull();
    expect(migrated?.title_snapshot).toBe(
      "Flock Safety ALPR Master Services Agreement",
    );

    const retractedBookmark = items.find((i) => i.target_key === "retracted-item");
    expect(retractedBookmark?.tombstone).toBe(RETRACTION_TOMBSTONE);
  });

  it("purges record on 404/410 from fetchRecordPages and supports reading progress", async () => {
    await syncReadingRoom(db, {
      fetchImpl: async (input) => {
        const url = String(input);
        if (url === MANIFEST_URL) return makeResponse(manifestGolden);
        if (url.includes("catalog.")) return makeResponse(rawCatalogText);
        return makeResponse(vocabGolden);
      },
      verifySha256: async (d) => sha256(d),
    });

    const pagesPayload: PagesDocument = {
      schema_version: 1,
      slug: "flock-safety-contract",
      total: 2,
      pages: [
        { n: 1, provenance: "ocr", text: "Page one Automated License Plate Reader" },
        { n: 2, provenance: "ocr", text: "Page two payment terms" },
      ],
    };

    const fetched = await fetchRecordPages(
      db,
      "flock-safety-contract",
      "/library/flock-safety-contract/pages.b6b42acae812.json",
      async () => makeResponse(pagesPayload),
    );
    expect(fetched?.total).toBe(2);

    const storedPages = await getRecordPages(db, "flock-safety-contract");
    expect(storedPages).toHaveLength(2);
    expect(storedPages[1].text).toContain("payment terms");

    await setLastReadPage(db, "flock-safety-contract", 2);
    expect((await getRecord(db, "flock-safety-contract"))?.last_read_page).toBe(2);

    // Simulate 410 Gone retraction on fetchRecordPages
    const deleted: string[] = [];
    await db.runAsync(
      "UPDATE records SET local_pdf_path = ? WHERE slug = ?",
      ["file:///docs/flock.pdf", "flock-safety-contract"],
    );
    const gone = await fetchRecordPages(
      db,
      "flock-safety-contract",
      "/library/flock-safety-contract/pages.b6b42acae812.json",
      async () => makeResponse({ error: "gone" }, 410),
      async (p) => {
        deleted.push(p);
      },
    );
    expect(gone).toBeNull();
    expect(deleted).toEqual(["file:///docs/flock.pdf"]);
    expect(await getRecord(db, "flock-safety-contract")).toBeNull();
    expect(await getRecordPages(db, "flock-safety-contract")).toEqual([]);

    // Direct purgeSingleSlug works cleanly too
    await purgeSingleSlug(db, "madison-surveillance-report-2026");
    expect(await getRecord(db, "madison-surveillance-report-2026")).toBeNull();
  });

  it("treats JSON 'null' safely and re-hydrates when citations_json is NULL despite unchanged catalog SHA", async () => {
    const rec = rowToStoredRecord({
      slug: "x",
      title: "X",
      citation: "",
      citations_json: "null",
      agency: "",
      date: "",
      summary: "",
      notes: "",
      verified: "",
      archive_url: "",
      group_name: "",
      facets_json: "null",
      browse_json: "null",
      badge: "",
      badge_kind: "",
      added: "",
      sort_title: "",
      display_json: "null",
      file_json: null,
      file_sha256: null,
      pages_url: null,
      thumb_url: null,
      download_state: "none",
      local_pdf_path: null,
      local_pdf_sha256: null,
      verified_at: null,
      last_read_page: 1,
    });
    expect(rec.citations).toEqual({});
    expect(rec.facets).toEqual({});
    expect(rec.browse).toEqual({});
    expect(rec.display).toEqual({});

    await syncReadingRoom(db, {
      fetchImpl: async (input) => {
        const url = String(input);
        if (url === MANIFEST_URL) return makeResponse(manifestGolden);
        if (url.includes("catalog.")) return makeResponse(rawCatalogText);
        return makeResponse(vocabGolden);
      },
      verifySha256: async (d) => sha256(d),
    });

    await db.runAsync("UPDATE records SET citations_json = NULL WHERE slug = ?", [
      "flock-safety-contract",
    ]);

    const res = await syncReadingRoom(db, {
      fetchImpl: async (input) => {
        const url = String(input);
        if (url === MANIFEST_URL) return makeResponse(manifestGolden);
        if (url.includes("catalog.")) return makeResponse(rawCatalogText);
        return makeResponse(vocabGolden);
      },
      verifySha256: async (d) => sha256(d),
    });
    expect(res.updated).toBe(true);
    const hydrated = await db.getFirstAsync<{ citations_json: string | null }>(
      "SELECT citations_json FROM records WHERE slug = ?",
      ["flock-safety-contract"],
    );
    expect(hydrated?.citations_json).not.toBeNull();
  });

  it("persists and returns upstream catalog collections via getStoredCollections", async () => {
    const catalogWithCols = JSON.stringify({
      ...catalogGolden,
      collections: [
        { slug: "cointelpro", title: "FBI COINTELPRO", blurb: "Declassified files.", count: "70 files" },
      ],
    });
    await syncReadingRoom(db, {
      fetchImpl: async (input) => {
        const url = String(input);
        if (url === MANIFEST_URL) {
          return makeResponse({ ...manifestGolden, catalog_sha256: sha256(catalogWithCols) });
        }
        if (url.includes("catalog.")) return makeResponse(catalogWithCols);
        return makeResponse(vocabGolden);
      },
      verifySha256: async (d) => sha256(d),
    });
    const cols = await getStoredCollections(db);
    expect(cols).toEqual([
      { slug: "cointelpro", title: "FBI COINTELPRO", blurb: "Declassified files.", count: "70 files" },
    ]);
  });
});
