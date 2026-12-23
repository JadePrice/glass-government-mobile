/**
 * The one place the app writes, reads and deletes document files.
 *
 * Every saved document lives in `<documents>/gg-records/`, named
 * `<slug>.<ext>`. Downloads, SHA-256 checks, retraction purges, orphan
 * cleanup and "Wipe all local data" all go through here, so nothing the app
 * saves can sit outside the folder those operations cover.
 *
 * Built on expo-file-system's File/Directory API (SDK 54+). The native module
 * is loaded lazily so the data layer stays testable in Node; every function
 * that touches disk can be replaced through `FileStore`.
 */
import type { SqliteAdapter } from "./db";
import { clearViewerCache, isViewerCacheFile } from "../reader/viewerSource";

export const RECORDS_DIR_NAME = "gg-records";
/** Response PDFs attached to records requests. */
export const ATTACHMENTS_DIR_NAME = "gg-attachments";
export const PREVIEW_DIR_NAME = "gg-preview";
export const EXPORTS_DIR_NAME = "gg-exports";
/** Where expo-document-picker copies picked files (attached PDFs, imported dossiers). */
export const PICKER_DIR_NAME = "DocumentPicker";

/** Disk operations the data layer needs. Tests pass a fake. */
export interface FileStore {
  /** Absolute file:// URI of the records folder, ending in "/". */
  recordsDir(): Promise<string>;
  /** Absolute file:// URI of the temporary preview folder, ending in "/". */
  previewDir?(): Promise<string>;
  /** Download `url` to `destUri`, replacing any file there. Rejects on non-2xx. */
  download(url: string, destUri: string): Promise<string>;
  /** Copy a verified preview file into offline storage without re-downloading. */
  copyFile?(srcUri: string, destUri: string): Promise<string>;
  /** Check whether a local file URI exists on disk. */
  exists?(uri: string): Promise<boolean>;
  /** Byte size of a local file, or null if unknown. */
  fileSize?(uri: string): Promise<number | null>;
  /** Lowercase hex SHA-256 of a local file, streamed (native file-hasher). */
  hash(uri: string): Promise<string>;
  /** Delete one file; missing files are fine. */
  remove(uri: string): Promise<void>;
  /** File URIs directly inside the records folder. */
  listRecords(): Promise<string[]>;
  /** File URIs directly inside the temporary preview folder. */
  listPreviews?(): Promise<string[]>;
  /** Delete every temporary preview file. */
  clearPreviews?(): Promise<void>;
  /** Delete the records folder, preview folder, exports folder, and any viewer cache copies. */
  removeAll(): Promise<void>;
}

/** A file extension safe to put in a file name, or "bin". */
export function safeExt(ext: string | null | undefined): string {
  const clean = (ext ?? "").trim().toLowerCase().replace(/^\./, "");
  return /^[a-z0-9]{1,8}$/.test(clean) ? clean : "bin";
}

/** A slug safe to put in a file name (slugs are a-z0-9 and "-", but don't trust it). */
export function safeName(slug: string): string {
  const clean = slug.replace(/[^A-Za-z0-9._-]/g, "_").replace(/^\.+/, "_");
  return clean.length > 0 ? clean.slice(0, 160) : "_";
}

export function recordFileUri(dir: string, slug: string, ext: string | null | undefined): string {
  const base = dir.endsWith("/") ? dir : `${dir}/`;
  return `${base}${safeName(slug)}.${safeExt(ext)}`;
}

export function previewFileUri(dir: string, slug: string, ext: string | null | undefined): string {
  return recordFileUri(dir, slug, ext);
}

/**
 * Files in the records folder that no verified record points to. They come
 * from interrupted downloads or older builds; nothing should keep them.
 */
export function findOrphans(listed: string[], keep: Iterable<string | null | undefined>): string[] {
  const keepSet = new Set<string>();
  for (const k of keep) {
    if (k) keepSet.add(k);
  }
  return listed.filter((uri) => !keepSet.has(uri)).sort();
}

const fileName = (uri: string) => uri.slice(uri.lastIndexOf("/") + 1);

/**
 * iOS can move the app's folder when the app updates, so a stored full path
 * can go stale while the file is still there. Point each such record at the
 * file by name; without this the next step would delete it as an orphan.
 */
async function repointMovedFiles(db: SqliteAdapter, listed: string[], stored: string[]): Promise<string[]> {
  const byName = new Map(listed.map((uri) => [fileName(uri), uri]));
  const out: string[] = [];
  for (const old of stored) {
    const now = listed.includes(old) ? old : byName.get(fileName(old));
    if (now && now !== old) {
      await db.runAsync("UPDATE records SET local_pdf_path = ? WHERE local_pdf_path = ?", [now, old]);
    }
    out.push(now ?? old);
  }
  return out;
}

export async function removeOrphanFiles(db: SqliteAdapter, store: FileStore = defaultFileStore): Promise<string[]> {
  const rows = await db.getAllAsync<{ local_pdf_path: string | null }>(
    "SELECT local_pdf_path FROM records WHERE download_state = 'verified' AND local_pdf_path IS NOT NULL",
  );
  let listed: string[];
  try {
    listed = await store.listRecords();
  } catch {
    return [];
  }
  const kept = await repointMovedFiles(
    db,
    listed,
    rows.map((r) => r.local_pdf_path).filter((p): p is string => Boolean(p)),
  );
  const orphans = findOrphans(listed, kept);
  for (const uri of orphans) {
    await store.remove(uri);
  }
  return orphans;
}

/**
 * Run once when the database opens, before anything can start a download:
 * a record left "downloading" by a killed app is marked failed, then every
 * file no verified record points to is deleted.
 */
export async function startupFileCleanup(db: SqliteAdapter, store: FileStore = defaultFileStore): Promise<string[]> {
  await db.runAsync(
    `UPDATE records
     SET download_state = 'failed', local_pdf_path = NULL, local_pdf_sha256 = NULL, verified_at = NULL
     WHERE download_state = 'downloading'`,
  );
  await clearExportsCache().catch(() => undefined);
  return removeOrphanFiles(db, store);
}

// ---------------------------------------------------------------------------
// Default store: expo-file-system File/Directory API.

type FsModule = typeof import("expo-file-system");

async function fs(): Promise<FsModule> {
  return import("expo-file-system");
}

async function recordsDirectory() {
  const { Directory, Paths } = await fs();
  const dir = new Directory(Paths.document, RECORDS_DIR_NAME);
  if (!dir.exists) {
    dir.create({ intermediates: true, idempotent: true });
  }
  return dir;
}

async function previewDirectory() {
  const { Directory, Paths } = await fs();
  const dir = new Directory(Paths.cache, PREVIEW_DIR_NAME);
  if (!dir.exists) {
    dir.create({ intermediates: true, idempotent: true });
  }
  return dir;
}

async function exportsDirectory() {
  const { Directory, Paths } = await fs();
  const dir = new Directory(Paths.cache, EXPORTS_DIR_NAME);
  if (!dir.exists) {
    dir.create({ intermediates: true, idempotent: true });
  }
  return dir;
}

export async function clearExportsCache(): Promise<void> {
  try {
    const { Directory, Paths } = await fs();
    const dir = new Directory(Paths.cache, EXPORTS_DIR_NAME);
    if (dir.exists) dir.delete();
  } catch {
    // Outside Expo runtime (tests) or already clean.
  }
}

export const defaultFileStore: FileStore = {
  async recordsDir() {
    const dir = await recordsDirectory();
    return dir.uri.endsWith("/") ? dir.uri : `${dir.uri}/`;
  },

  async previewDir() {
    const dir = await previewDirectory();
    return dir.uri.endsWith("/") ? dir.uri : `${dir.uri}/`;
  },

  async download(url, destUri) {
    const { File } = await fs();
    if (destUri.includes(`/${PREVIEW_DIR_NAME}/`)) {
      await previewDirectory();
    } else {
      await recordsDirectory();
    }
    const dest = new File(destUri);
    const out = await File.downloadFileAsync(url, dest, { idempotent: true });
    return out.uri;
  },

  async copyFile(srcUri, destUri) {
    const { File } = await fs();
    await recordsDirectory();
    const dest = new File(destUri);
    if (dest.exists) dest.delete();
    // copy() is asynchronous on the native side (SDK 58); without the await
    // the caller hashes the destination before the copy has written it.
    await new File(srcUri).copy(dest);
    return dest.uri;
  },

  async exists(uri) {
    try {
      const { File } = await fs();
      return Boolean(new File(uri).exists);
    } catch {
      return false;
    }
  },

  async fileSize(uri) {
    try {
      const { File } = await fs();
      const f = new File(uri);
      return f.exists && typeof f.size === "number" ? f.size : null;
    } catch {
      return null;
    }
  },

  async hash(uri) {
    const mod = await import("../../modules/file-hasher");
    return mod.sha256File(uri);
  },

  async remove(uri) {
    try {
      const { File } = await fs();
      const f = new File(uri);
      if (f.exists) f.delete();
    } catch {
      // Outside the Expo runtime (tests) or already gone.
    }
  },

  async listRecords() {
    const { File } = await fs();
    const dir = await recordsDirectory();
    return dir
      .list()
      .filter((entry): entry is InstanceType<FsModule["File"]> => entry instanceof File)
      .map((f) => f.uri);
  },

  async listPreviews() {
    const { File } = await fs();
    const dir = await previewDirectory();
    return dir
      .list()
      .filter((entry): entry is InstanceType<FsModule["File"]> => entry instanceof File)
      .map((f) => f.uri);
  },

  async clearPreviews() {
    try {
      const { Directory, Paths } = await fs();
      const preview = new Directory(Paths.cache, PREVIEW_DIR_NAME);
      if (preview.exists) preview.delete();
    } catch {
      // Outside the Expo runtime (tests).
    }
  },

  async removeAll() {
    let mod: FsModule;
    try {
      mod = await fs();
    } catch {
      return; // Outside the Expo runtime (tests).
    }
    const { Directory, File, Paths } = mod;
    // Each step stands alone: one failure must not leave the others behind.
    const step = (what: string, fn: () => void | Promise<void>) =>
      Promise.resolve()
        .then(fn)
        .catch((err: unknown) => {
          if (typeof __DEV__ !== "undefined" && __DEV__) console.warn(`Wipe: could not clear ${what}`, err);
        });
    const dropDir = (base: InstanceType<FsModule["Directory"]>, name: string) => () => {
      const dir = new Directory(base, name);
      if (dir.exists) dir.delete();
    };
    await step(RECORDS_DIR_NAME, dropDir(Paths.document, RECORDS_DIR_NAME));
    await step(ATTACHMENTS_DIR_NAME, dropDir(Paths.document, ATTACHMENTS_DIR_NAME));
    await step(PREVIEW_DIR_NAME, dropDir(Paths.cache, PREVIEW_DIR_NAME));
    await step(EXPORTS_DIR_NAME, dropDir(Paths.cache, EXPORTS_DIR_NAME));
    await step(PICKER_DIR_NAME, dropDir(Paths.cache, PICKER_DIR_NAME));
    await step("viewer cache", async () => {
      const cache = Paths.cache;
      const cacheUri = cache.uri.endsWith("/") ? cache.uri : `${cache.uri}/`;
      await clearViewerCache({
        cacheDirectory: cacheUri,
        readDirectoryAsync: async () =>
          cache
            .list()
            .filter((e) => e instanceof File)
            .map((e) => e.name)
            .filter(isViewerCacheFile),
        deleteAsync: async (uri) => {
          const f = new File(uri);
          if (f.exists) f.delete();
        },
      });
    });
  },
};

/**
 * Write a small text file to the cache folder (for sharing an export) and
 * return its URI.
 */
export async function writeCacheText(name: string, text: string): Promise<string> {
  const { File, Paths } = await fs();
  const f = new File(Paths.cache, safeName(name));
  if (f.exists) f.delete();
  f.create();
  await f.write(text);
  return f.uri;
}

/**
 * Write a shareable export file inside `<cache>/gg-exports/` so Wipe all local
 * data and startup cleanup always erase temporary export artifacts.
 */
export async function writeExportText(name: string, text: string): Promise<string> {
  const { File } = await fs();
  const dir = await exportsDirectory();
  const f = new File(dir, safeName(name));
  if (f.exists) f.delete();
  f.create();
  await f.write(text);
  return f.uri;
}

/**
 * Keep a picked PDF with its records request. The picker's own copy sits in the
 * cache, which the system can clear. Returns a file name, not a path, because
 * iOS can move the app's folder.
 */
export async function saveAttachment(pickedUri: string, requestId: string): Promise<string> {
  const { Directory, File, Paths } = await fs();
  const dir = new Directory(Paths.document, ATTACHMENTS_DIR_NAME);
  if (!dir.exists) dir.create({ intermediates: true, idempotent: true });
  const name = `${safeName(requestId)}.pdf`;
  const dest = new File(dir, name);
  if (dest.exists) dest.delete();
  const picked = new File(pickedUri);
  await picked.copy(dest);
  if (picked.exists) picked.delete();
  return name;
}

/** The attachment's current URI, or null when the file is gone. Older builds stored a full path. */
export async function attachmentUri(stored: string): Promise<string | null> {
  const { File, Paths } = await fs();
  const f = stored.startsWith("file://")
    ? new File(stored)
    : new File(Paths.document, ATTACHMENTS_DIR_NAME, stored);
  return f.exists ? f.uri : null;
}

export async function deleteAttachment(stored: string): Promise<void> {
  const uri = await attachmentUri(stored).catch(() => null);
  if (uri) await defaultFileStore.remove(uri);
}

/** Read a text file the user picked (import). */
export async function readText(uri: string): Promise<string> {
  const { File } = await fs();
  return new File(uri).text();
}

/**
 * Hand a saved, verified file to the system (owner decision D4): the
 * platform preview (Quick Look on iOS, an app chooser on Android) when it can
 * show the type, and the share sheet for "Open in..." and Save to Files.
 */
export async function canPreviewFile(uri: string, mimeType?: string): Promise<boolean> {
  try {
    const { File } = await fs();
    const f = new File(uri);
    return f.exists && (await f.canPreview(mimeType ? { mimeType } : undefined));
  } catch {
    return false;
  }
}

export async function previewFile(uri: string, opts: { title?: string; mimeType?: string } = {}): Promise<void> {
  const { File } = await fs();
  await new File(uri).preview(opts);
}

export async function shareFile(uri: string, opts: { mimeType?: string; title?: string } = {}): Promise<boolean> {
  const Sharing = await import("expo-sharing");
  if (!(await Sharing.isAvailableAsync())) return false;
  await Sharing.shareAsync(uri, { mimeType: opts.mimeType, dialogTitle: opts.title });
  return true;
}
