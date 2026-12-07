import type { StoredRecord } from "../types/contracts";
import { assertAllowedFetchUrl } from "./allowlist";
import type { SqliteAdapter } from "./db";
import { defaultFileStore, recordFileUri } from "./files";
import { fetchRecordPages, rowToStoredRecord } from "./roomSync";

export const LARGE_FILE_BYTES = 25 * 1024 * 1024;

export function shouldWarnCellular(bytes: number): boolean {
  return bytes >= LARGE_FILE_BYTES;
}

export interface DownloadDeps {
  downloadFile?: (url: string, dest: string) => Promise<string>;
  hashFile?: (uri: string) => Promise<string>;
  deleteFile?: (uri: string) => Promise<void>;
  fetchImpl?: typeof fetch;
  useViewCopy?: boolean;
}

export interface DownloadResult {
  ok: boolean;
  sha256?: string;
  path?: string;
  error?: string;
}

let queueTail: Promise<void> = Promise.resolve();

function enqueueDownload<T>(task: () => Promise<T>): Promise<T> {
  const run = queueTail.then(task, task);
  queueTail = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

async function getRecordsDir(): Promise<string> {
  try {
    return await defaultFileStore.recordsDir();
  } catch {
    // Outside the Expo runtime (tests inject the file operations).
    return "file:///documents/gg-records/";
  }
}

const defaultDownloadFile = (url: string, dest: string) => defaultFileStore.download(url, dest);
const defaultHashFile = (uri: string) => defaultFileStore.hash(uri);
const defaultDeleteFile = (uri: string) => defaultFileStore.remove(uri);

/**
 * Download and SHA-256 verify a record's file (single-concurrency queue),
 * saved as gg-records/<slug>.<ext>.
 * Rejects text-only records (`file === null`), non-allowlisted URLs, and
 * deletes any file whose SHA-256 fails verification.
 */
export async function downloadAndVerifyRecord(
  db: SqliteAdapter,
  record: StoredRecord,
  deps?: DownloadDeps,
): Promise<DownloadResult> {
  if (record.file === null) {
    return {
      ok: false,
      error: "Text-only record has no attached file to download.",
    };
  }
  if (record.file.snapshot) {
    // Archived web pages open on the site (owner decision D3); a saved copy
    // would be a capture the app can't show and the retraction purge can't name.
    return {
      ok: false,
      error: "Archived web pages open on Glass Government in your browser; they are not saved in the app.",
    };
  }

  const useView =
    Boolean(deps?.useViewCopy) &&
    Boolean(record.file.view_url) &&
    Boolean(record.file.view_sha256);

  const rawUrl = useView
    ? record.file.view_url!
    : (record.file.download_url || record.file.url);
  if (!useView && record.file.url) {
    assertAllowedFetchUrl(record.file.url);
  }
  const expectedSha = (
    useView ? record.file.view_sha256! : record.file.sha256
  )
    .trim()
    .toLowerCase();

  const validatedUrl = assertAllowedFetchUrl(rawUrl).toString();

  const fileExt = record.file.ext;

  return enqueueDownload(async () => {
    const downloader = deps?.downloadFile ?? defaultDownloadFile;
    const hasher = deps?.hashFile ?? defaultHashFile;
    const deleter = deps?.deleteFile ?? defaultDeleteFile;
    const destPath = recordFileUri(await getRecordsDir(), record.slug, fileExt);

    await db.runAsync(
      "UPDATE records SET download_state = 'downloading' WHERE slug = ?",
      [record.slug],
    );

    let localPath = destPath;
    try {
      localPath = await downloader(validatedUrl, destPath);
      const actualSha = (await hasher(localPath)).trim().toLowerCase();

      if (actualSha !== expectedSha) {
        await deleter(localPath);
        await db.runAsync(
          `UPDATE records
           SET download_state = 'failed',
               local_pdf_path = NULL,
               local_pdf_sha256 = NULL,
               verified_at = NULL
           WHERE slug = ?`,
          [record.slug],
        );
        return {
          ok: false,
          error: `SHA-256 verification failed: expected ${expectedSha}, got ${actualSha}`,
        };
      }

      const verifiedAt = new Date().toISOString();
      await db.runAsync(
        `UPDATE records
         SET download_state = 'verified',
             local_pdf_path = ?,
             local_pdf_sha256 = ?,
             verified_at = ?
         WHERE slug = ?`,
        [localPath, actualSha, verifiedAt, record.slug],
      );

      if (record.pages_url) {
        try {
          await fetchRecordPages(
            db,
            record.slug,
            record.pages_url,
            deps?.fetchImpl,
            deleter,
          );
        } catch {
          // Optional OCR pages fetch does not invalidate verified PDF download.
        }
      }

      return {
        ok: true,
        sha256: actualSha,
        path: localPath,
      };
    } catch (err) {
      try {
        await deleter(localPath);
      } catch {
        // Ignore cleanup failure when download failed before writing.
      }
      await db.runAsync(
        `UPDATE records
         SET download_state = 'failed',
             local_pdf_path = NULL,
             local_pdf_sha256 = NULL,
             verified_at = NULL
         WHERE slug = ?`,
        [record.slug],
      );
      return {
        ok: false,
        error: err instanceof Error ? err.message : "Download failed",
      };
    }
  });
}

/**
 * Re-verify an already downloaded local PDF against its recorded SHA-256.
 */
export async function verifyLocalRecordIntegrity(
  db: SqliteAdapter,
  slug: string,
  hashFile?: (uri: string) => Promise<string>,
): Promise<{ ok: boolean; expected?: string; actual?: string; reason?: string }> {
  const row = await db.getFirstAsync<Record<string, unknown>>(
    "SELECT * FROM records WHERE slug = ?",
    [slug],
  );
  if (!row) {
    return { ok: false, reason: "Record not found" };
  }
  const rec = rowToStoredRecord(row as never);
  if (!rec.local_pdf_path || !rec.local_pdf_sha256) {
    return { ok: false, reason: "Record is not downloaded offline" };
  }

  const hasher = hashFile ?? defaultHashFile;
  const expected = rec.local_pdf_sha256.trim().toLowerCase();
  let actual = "";
  try {
    actual = (await hasher(rec.local_pdf_path)).trim().toLowerCase();
  } catch {
    await db.runAsync(
      "UPDATE records SET download_state = 'failed', verified_at = NULL WHERE slug = ?",
      [slug],
    );
    return {
      ok: false,
      expected,
      reason: "Could not read local file on this device",
    };
  }

  if (actual !== expected) {
    await db.runAsync(
      "UPDATE records SET download_state = 'failed', verified_at = NULL WHERE slug = ?",
      [slug],
    );
    return {
      ok: false,
      expected,
      actual,
      reason: "SHA-256 mismatch on local file",
    };
  }

  // The device-side check passed: remember when, for the record screen's "Saved copy" line.
  await db.runAsync("UPDATE records SET verified_at = ? WHERE slug = ?", [new Date().toISOString(), slug]);
  return { ok: true, expected, actual };
}

/**
 * Delete the locally cached PDF for a record and reset its download state.
 */
export async function deleteOfflineRecord(
  db: SqliteAdapter,
  slug: string,
  deleteFile?: (uri: string) => Promise<void>,
): Promise<void> {
  const row = await db.getFirstAsync<{ local_pdf_path: string | null }>(
    "SELECT local_pdf_path FROM records WHERE slug = ?",
    [slug],
  );
  if (row?.local_pdf_path) {
    const deleter = deleteFile ?? defaultDeleteFile;
    await deleter(row.local_pdf_path);
  }
  await db.runAsync(
    `UPDATE records
     SET download_state = 'none',
         local_pdf_path = NULL,
         local_pdf_sha256 = NULL,
         verified_at = NULL
     WHERE slug = ?`,
    [slug],
  );
}

/**
 * Summarize offline verified PDF storage across all downloaded records.
 */
export async function getStorageSummary(
  db: SqliteAdapter,
): Promise<{ totalBytes: number; count: number; records: StoredRecord[] }> {
  const rows = await db.getAllAsync<Record<string, unknown>>(
    "SELECT * FROM records WHERE download_state = 'verified' ORDER BY sort_title ASC",
  );
  const records = rows.map((r) => rowToStoredRecord(r as never));
  const totalBytes = records.reduce(
    (sum, r) => sum + (r.file?.bytes ?? 0),
    0,
  );
  return {
    totalBytes,
    count: records.length,
    records,
  };
}
