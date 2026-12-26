import catalogGolden from "../../fixtures/mobile-catalog.golden.json";
import { initDatabase } from "../../src/data/db";
import {
  deleteOfflineRecord,
  downloadAndVerifyRecord,
  evictPreviewLru,
  fetchVerifiedPreview,
  getExistingVerifiedPreview,
  getStorageSummary,
  AUTO_PREVIEW_MAX_BYTES,
  LARGE_FILE_BYTES,
  removePreviewForSlug,
  shouldAutoPreview,
  shouldWarnCellular,
  verifyLocalRecordIntegrity,
} from "../../src/data/downloader";
import { getRecord, getRecordPages } from "../../src/data/roomSync";
import type { MobileCatalogDocument, StoredRecord } from "../../src/types/contracts";
import { InMemorySqliteAdapter } from "../helpers/inMemoryDb";

function toStored(doc: MobileCatalogDocument): StoredRecord {
  return {
    ...doc,
    download_state: "none",
    local_pdf_path: null,
    local_pdf_sha256: null,
    verified_at: null,
    last_read_page: 1,
  };
}

async function seedRecord(
  db: InMemorySqliteAdapter,
  doc: MobileCatalogDocument,
): Promise<StoredRecord> {
  await db.runAsync(
    `INSERT INTO records (
      slug, title, citation, agency, date, summary, notes, verified,
      archive_url, group_name, facets_json, browse_json, badge, badge_kind,
      added, sort_title, display_json, file_json, file_sha256, pages_url,
      thumb_url, download_state, local_pdf_path, local_pdf_sha256,
      verified_at, last_read_page
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      doc.slug,
      doc.title,
      doc.citation,
      doc.agency,
      doc.date,
      doc.summary,
      doc.notes,
      doc.verified,
      doc.archive_url,
      doc.group,
      JSON.stringify(doc.facets),
      JSON.stringify(doc.browse),
      doc.badge,
      doc.badge_kind,
      doc.added,
      doc.sort_title,
      JSON.stringify(doc.display),
      doc.file ? JSON.stringify(doc.file) : null,
      doc.file?.sha256 ?? null,
      doc.pages_url,
      doc.thumb_url,
      "none",
      null,
      null,
      null,
      1,
    ],
  );
  return toStored(doc);
}

describe("downloader", () => {
  let db: InMemorySqliteAdapter;

  beforeEach(async () => {
    db = new InMemorySqliteAdapter();
    await initDatabase(db);
  });

  it("flags files >= 25 MiB for cellular warning", () => {
    expect(shouldWarnCellular(LARGE_FILE_BYTES - 1)).toBe(false);
    expect(shouldWarnCellular(LARGE_FILE_BYTES)).toBe(true);
    expect(shouldWarnCellular(31457280)).toBe(true);
    expect(shouldAutoPreview(31457280)).toBe(true);
    expect(shouldAutoPreview(AUTO_PREVIEW_MAX_BYTES)).toBe(true);
    expect(shouldAutoPreview(AUTO_PREVIEW_MAX_BYTES + 1)).toBe(false);
  });

  it("refuses text-only records (file === null) and rejects non-allowlisted URLs", async () => {
    const textOnly = await seedRecord(
      db,
      catalogGolden.documents[2] as unknown as MobileCatalogDocument,
    );
    const res = await downloadAndVerifyRecord(db, textOnly);
    expect(res.ok).toBe(false);
    expect(res.error).toMatch(/no attached file/i);

    const badUrlDoc = toStored({
      ...(catalogGolden.documents[0] as unknown as MobileCatalogDocument),
      file: {
        ...catalogGolden.documents[0].file!,
        url: "http://evil.example.com/payload.pdf",
      },
    });
    await expect(downloadAndVerifyRecord(db, badUrlDoc)).rejects.toThrow(/Refused/);
  });

  it("saves a download under the record's own extension", async () => {
    const base = catalogGolden.documents[0] as unknown as MobileCatalogDocument;
    const sheet = await seedRecord(db, {
      ...base,
      slug: "budget-sheet",
      pages_url: null,
      file: { ...base.file!, ext: "xlsx", mime: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" },
    });
    let dest = "";
    const res = await downloadAndVerifyRecord(db, sheet, {
      downloadFile: async (_url, d) => {
        dest = d;
        return d;
      },
      hashFile: async () => base.file!.sha256,
      deleteFile: async () => undefined,
    });
    expect(res.ok).toBe(true);
    expect(dest).toMatch(/\/gg-records\/budget-sheet\.xlsx$/);
  });

  it("deletes file and marks failed on SHA-256 mismatch", async () => {
    const flock = await seedRecord(
      db,
      catalogGolden.documents[0] as unknown as MobileCatalogDocument,
    );
    const deleted: string[] = [];

    const res = await downloadAndVerifyRecord(db, flock, {
      downloadFile: async (_url, dest) => dest,
      hashFile: async () => "deadbeef".repeat(8),
      deleteFile: async (uri) => {
        deleted.push(uri);
      },
    });

    expect(res.ok).toBe(false);
    expect(res.error).toContain("SHA-256 verification failed");
    expect(deleted).toHaveLength(1);

    const stored = await getRecord(db, flock.slug);
    expect(stored?.download_state).toBe("failed");
    expect(stored?.local_pdf_path).toBeNull();
    expect(stored?.local_pdf_sha256).toBeNull();
  });

  it("verifies canonical or derivative view copy, fetches OCR pages, checks integrity, and deletes", async () => {
    const flock = await seedRecord(
      db,
      catalogGolden.documents[0] as unknown as MobileCatalogDocument,
    );
    let downloadedUrl = "";

    const res = await downloadAndVerifyRecord(db, flock, {
      useViewCopy: true,
      downloadFile: async (url, dest) => {
        downloadedUrl = url;
        return dest;
      },
      hashFile: async () => "B".repeat(64), // uppercase to test case-insensitivity
      deleteFile: async () => {},
      fetchImpl: async () =>
        ({
          ok: true,
          status: 200,
          json: async () => ({
            schema_version: 1,
            slug: flock.slug,
            total: 1,
            pages: [{ n: 1, provenance: "ocr", text: "Signed MSA text" }],
          }),
        }) as unknown as Response,
    });

    expect(res.ok).toBe(true);
    expect(downloadedUrl).toBe(flock.file!.view_url);
    expect(res.sha256).toBe("b".repeat(64));

    const pages = await getRecordPages(db, flock.slug);
    expect(pages).toHaveLength(1);
    expect(pages[0].text).toBe("Signed MSA text");

    const integrityOk = await verifyLocalRecordIntegrity(
      db,
      flock.slug,
      async () => "b".repeat(64),
    );
    expect(integrityOk.ok).toBe(true);

    const summary = await getStorageSummary(db);
    expect(summary.count).toBe(1);
    expect(summary.totalBytes).toBe(1048576);

    // Tampered local file detection
    const integrityBad = await verifyLocalRecordIntegrity(
      db,
      flock.slug,
      async () => "0".repeat(64),
    );
    expect(integrityBad.ok).toBe(false);
    expect((await getRecord(db, flock.slug))?.download_state).toBe("failed");

    const deleted: string[] = [];
    await deleteOfflineRecord(db, flock.slug, async (p) => {
      deleted.push(p);
    });
    expect(deleted).toHaveLength(1);
    expect((await getRecord(db, flock.slug))?.download_state).toBe("none");
  });

  it("runs queued downloads with single concurrency", async () => {
    const rec1 = await seedRecord(
      db,
      catalogGolden.documents[0] as unknown as MobileCatalogDocument,
    );
    const rec2 = await seedRecord(
      db,
      catalogGolden.documents[1] as unknown as MobileCatalogDocument,
    );

    let active = 0;
    let maxActive = 0;

    const makeDeps = (sha: string) => ({
      downloadFile: async (_url: string, dest: string) => {
        active++;
        maxActive = Math.max(maxActive, active);
        await new Promise((r) => setTimeout(r, 15));
        active--;
        return dest;
      },
      hashFile: async () => sha,
      deleteFile: async () => {},
    });

    const [r1, r2] = await Promise.all([
      downloadAndVerifyRecord(db, rec1, makeDeps("a".repeat(64))),
      downloadAndVerifyRecord(db, rec2, makeDeps("c".repeat(64))),
    ]);

    expect(r1.ok).toBe(true);
    expect(r2.ok).toBe(true);
    expect(maxActive).toBe(1);
  });

  it("prefers download_url, cleans up orphaned files on error, and handles unreadable files during verify", async () => {
    const flock = await seedRecord(db, {
      ...(catalogGolden.documents[0] as unknown as MobileCatalogDocument),
      pages_url: null,
    });
    let requestedUrl = "";
    const okRes = await downloadAndVerifyRecord(db, flock, {
      downloadFile: async (url, dest) => {
        requestedUrl = url;
        return dest;
      },
      hashFile: async () => flock.file!.sha256,
      deleteFile: async () => undefined,
    });
    expect(okRes.ok).toBe(true);
    expect(requestedUrl).toBe(flock.file!.download_url);

    // Hasher error during download should clean up any temp file written at localPath
    const cleaned: string[] = [];
    const errRes = await downloadAndVerifyRecord(db, flock, {
      downloadFile: async (_url, dest) => dest,
      hashFile: async () => {
        throw new Error("disk full");
      },
      deleteFile: async (uri) => {
        cleaned.push(uri);
      },
    });
    expect(errRes.ok).toBe(false);
    expect(cleaned).toHaveLength(1);

    // Re-seed verified file and test verifyLocalRecordIntegrity when hasher throws
    await db.runAsync(
      "UPDATE records SET download_state = 'verified', local_pdf_path = ?, local_pdf_sha256 = ?, verified_at = ? WHERE slug = ?",
      ["/tmp/missing.pdf", "a".repeat(64), "2026-12-06T00:00:00Z", flock.slug],
    );
    const verifyErr = await verifyLocalRecordIntegrity(db, flock.slug, async () => {
      throw new Error("ENOENT");
    });
    expect(verifyErr.ok).toBe(false);
    expect(verifyErr.reason).toBe("Could not read local file on this device");
    const stored = await getRecord(db, flock.slug);
    expect(stored?.download_state).toBe("failed");
    expect(stored?.verified_at).toBeNull();
  });

  it("fetches SHA-256-verified previews into gg-preview, enforces LRU, and promotes to Save Offline without re-downloading", async () => {
    const flock = await seedRecord(db, {
      ...(catalogGolden.documents[0] as unknown as MobileCatalogDocument),
      pages_url: null,
    });
    const rec2 = await seedRecord(db, {
      ...(catalogGolden.documents[1] as unknown as MobileCatalogDocument),
      pages_url: null,
    });

    const deleted: string[] = [];
    const badRes = await fetchVerifiedPreview(db, flock, {
      downloadFile: async (_u, dest) => dest,
      hashFile: async () => "bad".padEnd(64, "0"),
      deleteFile: async (uri) => {
        deleted.push(uri);
      },
      previewDir: async () => "file:///cache/gg-preview/",
    });
    expect(badRes.ok).toBe(false);
    expect(deleted).toEqual(["file:///cache/gg-preview/flock-safety-contract.pdf"]);

    const previewRes = await fetchVerifiedPreview(db, flock, {
      downloadFile: async (_u, dest) => dest,
      hashFile: async () => flock.file!.sha256,
      deleteFile: async (uri) => {
        deleted.push(uri);
      },
      previewDir: async () => "file:///cache/gg-preview/",
      exists: async () => true,
      fileSize: async () => 1024,
    });
    expect(previewRes.ok).toBe(true);
    expect(previewRes.path).toBe("file:///cache/gg-preview/flock-safety-contract.pdf");
    expect(
      await getExistingVerifiedPreview(db, flock, {
        hashFile: async () => flock.file!.sha256,
        exists: async () => true,
      }),
    ).toBe("file:///cache/gg-preview/flock-safety-contract.pdf");

    await fetchVerifiedPreview(db, rec2, {
      downloadFile: async (_u, dest) => dest,
      hashFile: async () => rec2.file!.sha256,
      deleteFile: async () => {},
      previewDir: async () => "file:///cache/gg-preview/",
      exists: async () => true,
      fileSize: async () => 512,
    });
    const evicted = await evictPreviewLru(db, {
      maxFiles: 1,
      protectSlug: rec2.slug,
      deleteFile: async (uri) => {
        deleted.push(uri);
      },
    });
    expect(evicted).toEqual([flock.slug]);
    await removePreviewForSlug(db, rec2.slug, async (uri) => {
      deleted.push(uri);
    });

    await fetchVerifiedPreview(db, flock, {
      downloadFile: async (_u, dest) => dest,
      hashFile: async () => flock.file!.sha256,
      deleteFile: async () => {},
      previewDir: async () => "file:///cache/gg-preview/",
      exists: async () => true,
      fileSize: async () => 1024,
    });
    const netDownloads: string[] = [];
    const promotedCopies: Array<{ src: string; dest: string }> = [];
    const promotedRes = await downloadAndVerifyRecord(db, flock, {
      downloadFile: async (u, dest) => {
        netDownloads.push(u);
        return dest;
      },
      copyFile: async (src, dest) => {
        promotedCopies.push({ src, dest });
        return dest;
      },
      exists: async () => true,
      hashFile: async () => flock.file!.sha256,
      deleteFile: async (uri) => {
        deleted.push(uri);
      },
    });
    expect(promotedRes.ok).toBe(true);
    expect(promotedRes.promotedFromPreview).toBe(true);
    expect(netDownloads).toHaveLength(0);
    expect(promotedCopies).toHaveLength(1);
    expect(promotedCopies[0].src).toBe("file:///cache/gg-preview/flock-safety-contract.pdf");
  });
});
