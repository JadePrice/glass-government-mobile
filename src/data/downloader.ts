import type { StoredRecord } from "../types/contracts";
import { assertAllowedFetchUrl } from "./allowlist";
import type { SqliteAdapter } from "./db";
import { defaultFileStore, previewFileUri, recordFileUri } from "./files";
import { fetchRecordPages, rowToStoredRecord } from "./roomSync";

export const LARGE_FILE_BYTES = 25 * 1024 * 1024;
/** Opening a record loads its preview by itself up to this size; larger files wait for a tap. */
export const AUTO_PREVIEW_MAX_BYTES = 50 * 1024 * 1024;
export const PREVIEW_MAX_BYTES = 75 * 1024 * 1024;
export const PREVIEW_MAX_FILES = 15;
const PREVIEW_INDEX_META_KEY = "preview_index_json";

export interface PreviewIndexEntry {
  slug: string;
  path: string;
  sha256: string;
  bytes: number;
  lastAccessMs: number;
}

export function shouldWarnCellular(bytes: number): boolean {
  return bytes >= LARGE_FILE_BYTES;
}

export function shouldAutoPreview(bytes: number): boolean {
  return bytes <= AUTO_PREVIEW_MAX_BYTES;
}

export interface DownloadDeps {
  downloadFile?: (url: string, dest: string) => Promise<string>;
  hashFile?: (uri: string) => Promise<string>;
  deleteFile?: (uri: string) => Promise<void>;
  copyFile?: (src: string, dest: string) => Promise<string>;
  exists?: (uri: string) => Promise<boolean>;
  fileSize?: (uri: string) => Promise<number | null>;
  previewDir?: () => Promise<string>;
  listPreviews?: () => Promise<string[]>;
  fetchImpl?: typeof fetch;
  useViewCopy?: boolean;
}

export interface DownloadResult {
  ok: boolean;
  sha256?: string;
  path?: string;
  promotedFromPreview?: boolean;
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

async function getPreviewDir(deps?: DownloadDeps): Promise<string> {
  if (deps?.previewDir) {
    return deps.previewDir();
  }
  try {
    if (defaultFileStore.previewDir) {
      return await defaultFileStore.previewDir();
    }
  } catch {
    // Outside the Expo runtime (tests).
  }
  return "file:///cache/gg-preview/";
}

const defaultDownloadFile = (url: string, dest: string) => defaultFileStore.download(url, dest);
const defaultHashFile = (uri: string) => defaultFileStore.hash(uri);
const defaultDeleteFile = (uri: string) => defaultFileStore.remove(uri);

async function readPreviewIndex(db: SqliteAdapter): Promise<PreviewIndexEntry[]> {
  try {
    const row = await db.getFirstAsync<{ value: string }>(
      "SELECT value FROM sync_meta WHERE key = ?",
      [PREVIEW_INDEX_META_KEY],
    );
    if (!row?.value) return [];
    const parsed = JSON.parse(row.value) as PreviewIndexEntry[];
    return Array.isArray(parsed) ? parsed.filter((e) => Boolean(e && e.slug && e.path)) : [];
  } catch {
    return [];
  }
}

async function writePreviewIndex(db: SqliteAdapter, entries: PreviewIndexEntry[]): Promise<void> {
  await db.runAsync(
    `INSERT INTO sync_meta (key, value, updated_at)
     VALUES (?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
    [PREVIEW_INDEX_META_KEY, JSON.stringify(entries), new Date().toISOString()],
  );
}

/**
 * Pure/side-effecting LRU eviction over temporary preview files.
 */
export async function evictPreviewLru(
  db: SqliteAdapter,
  opts?: {
    maxBytes?: number;
    maxFiles?: number;
    protectSlug?: string;
    deleteFile?: (uri: string) => Promise<void>;
  },
): Promise<string[]> {
  const maxBytes = opts?.maxBytes ?? PREVIEW_MAX_BYTES;
  const maxFiles = opts?.maxFiles ?? PREVIEW_MAX_FILES;
  const deleter = opts?.deleteFile ?? defaultDeleteFile;
  const entries = await readPreviewIndex(db);
  if (entries.length === 0) return [];

  // Keep protected slug first, then most-recently accessed items.
  const sorted = [...entries].sort((a, b) => {
    if (opts?.protectSlug) {
      if (a.slug === opts.protectSlug && b.slug !== opts.protectSlug) return -1;
      if (b.slug === opts.protectSlug && a.slug !== opts.protectSlug) return 1;
    }
    return b.lastAccessMs - a.lastAccessMs;
  });
  const kept: PreviewIndexEntry[] = [];
  const evicted: PreviewIndexEntry[] = [];
  let runningBytes = 0;

  for (const item of sorted) {
    const isProtected = Boolean(opts?.protectSlug && item.slug === opts.protectSlug);
    const overCount = kept.length >= maxFiles;
    const overBytes = runningBytes + item.bytes > maxBytes;
    if (!isProtected && (overCount || overBytes) && kept.length > 0) {
      evicted.push(item);
      continue;
    }
    kept.push(item);
    runningBytes += item.bytes;
  }

  for (const drop of evicted) {
    try {
      await deleter(drop.path);
    } catch {
      // Ignore cleanup errors for missing cache files.
    }
  }
  await writePreviewIndex(db, kept);
  return evicted.map((e) => e.slug);
}

/**
 * Check if a previously fetched temporary preview already exists on disk and
 * matches the published SHA-256.
 */
export async function getExistingVerifiedPreview(
  db: SqliteAdapter,
  record: StoredRecord,
  deps?: DownloadDeps,
): Promise<string | null> {
  if (!record.file || record.file.snapshot) return null;
  const useView =
    Boolean(deps?.useViewCopy) &&
    Boolean(record.file.view_url) &&
    Boolean(record.file.view_sha256);
  const expectedSha = (useView ? record.file.view_sha256! : record.file.sha256)
    .trim()
    .toLowerCase();
  const entries = await readPreviewIndex(db);
  const hit = entries.find((e) => e.slug === record.slug);
  if (!hit) return null;

  const hasher = deps?.hashFile ?? defaultHashFile;
  const existsFn = deps?.exists ?? defaultFileStore.exists;
  if (existsFn && !(await existsFn(hit.path))) {
    await writePreviewIndex(db, entries.filter((e) => e.slug !== record.slug));
    return null;
  }
  try {
    const actualSha = (await hasher(hit.path)).trim().toLowerCase();
    if (actualSha !== expectedSha) {
      const deleter = deps?.deleteFile ?? defaultDeleteFile;
      await deleter(hit.path).catch(() => undefined);
      await writePreviewIndex(db, entries.filter((e) => e.slug !== record.slug));
      return null;
    }
    hit.lastAccessMs = Date.now();
    await writePreviewIndex(db, entries);
    return hit.path;
  } catch {
    return null;
  }
}

export async function removePreviewForSlug(
  db: SqliteAdapter,
  slug: string,
  deps?: DownloadDeps | ((uri: string) => Promise<void>),
): Promise<void> {
  const deleter =
    typeof deps === "function" ? deps : (deps?.deleteFile ?? defaultDeleteFile);
  const entries = await readPreviewIndex(db);
  const matching = entries.filter((e) => e.slug === slug);
  for (const m of matching) {
    await deleter(m.path).catch(() => undefined);
  }
  if (matching.length > 0) {
    await writePreviewIndex(db, entries.filter((e) => e.slug !== slug));
  }
}

/**
 * Download and SHA-256 verify a temporary document preview into
 * `<cache>/gg-preview/<slug>.<ext>`, updating the bounded LRU index.
 */
export async function fetchVerifiedPreview(
  db: SqliteAdapter,
  record: StoredRecord,
  deps?: DownloadDeps,
): Promise<DownloadResult> {
  if (record.file === null) {
    return { ok: false, error: "Text-only record has no attached file to preview." };
  }
  if (record.file.snapshot) {
    return {
      ok: false,
      error: "Archived web pages open on Glass Government in your browser.",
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
  const expectedSha = (useView ? record.file.view_sha256! : record.file.sha256)
    .trim()
    .toLowerCase();
  const validatedUrl = assertAllowedFetchUrl(rawUrl).toString();
  const fileExt = record.file.ext;

  return enqueueDownload(async () => {
    const existing = await getExistingVerifiedPreview(db, record, deps);
    if (existing) {
      return { ok: true, sha256: expectedSha, path: existing };
    }

    const downloader = deps?.downloadFile ?? defaultDownloadFile;
    const hasher = deps?.hashFile ?? defaultHashFile;
    const deleter = deps?.deleteFile ?? defaultDeleteFile;
    const sizeFn = deps?.fileSize ?? defaultFileStore.fileSize;
    const destPath = previewFileUri(await getPreviewDir(deps), record.slug, fileExt);

    let localPath = destPath;
    try {
      localPath = await downloader(validatedUrl, destPath);
      const actualSha = (await hasher(localPath)).trim().toLowerCase();
      if (actualSha !== expectedSha) {
        await deleter(localPath);
        return {
          ok: false,
          error: `SHA-256 verification failed: expected ${expectedSha}, got ${actualSha}`,
        };
      }

      const measuredBytes = sizeFn ? await sizeFn(localPath) : null;
      const bytes = measuredBytes ?? record.file!.bytes ?? 0;
      const entries = (await readPreviewIndex(db)).filter((e) => e.slug !== record.slug);
      entries.push({
        slug: record.slug,
        path: localPath,
        sha256: actualSha,
        bytes,
        lastAccessMs: Date.now(),
      });
      await writePreviewIndex(db, entries);
      await evictPreviewLru(db, { protectSlug: record.slug, deleteFile: deleter });

      return { ok: true, sha256: actualSha, path: localPath };
    } catch (err) {
      await deleter(localPath).catch(() => undefined);
      return {
        ok: false,
        error: err instanceof Error ? err.message : "Preview download failed",
      };
    }
  });
}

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
    const copier = deps?.copyFile ?? defaultFileStore.copyFile;
    const destPath = recordFileUri(await getRecordsDir(), record.slug, fileExt);

    await db.runAsync(
      "UPDATE records SET download_state = 'downloading' WHERE slug = ?",
      [record.slug],
    );

    let localPath = destPath;
    try {
      let promoted = false;
      const previewHit = copier ? await getExistingVerifiedPreview(db, record, deps) : null;
      if (previewHit && copier) {
        try {
          localPath = await copier(previewHit, destPath);
          promoted = true;
        } catch {
          promoted = false;
        }
      }
      if (!promoted) {
        localPath = await downloader(validatedUrl, destPath);
      }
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

      if (promoted) {
        await removePreviewForSlug(db, record.slug, deleter);
      }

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
        ...(promoted ? { promotedFromPreview: true } : {}),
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
