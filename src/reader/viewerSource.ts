/**
 * What the in-app document viewer may open for a record.
 *
 * The viewer only ever gets a file the app saved and verified itself.
 * react-native-pdf, given an http(s) URL, downloads it into the shared cache
 * directory under SHA1(url).pdf (with or without `cache`), outside the app's
 * gg-records/ folder. Those copies skip the SHA-256 check and the cellular
 * prompt, and survive the retraction purge and "Wipe all local data". A local
 * file:// path is read in place, with no copy.
 */

export type ViewerSource =
  | { kind: "pdf"; uri: string; isPreview?: boolean }
  | { kind: "needs-save" }
  | { kind: "unsupported"; ext: string }
  | { kind: "no-file" };

export interface ViewerRecord {
  file: { ext: string; mime: string } | null;
  download_state: string | null;
  local_pdf_path: string | null;
}

export function resolveViewerSource(
  record: ViewerRecord,
  verifiedPreviewPath?: string | null,
): ViewerSource {
  if (!record.file) return { kind: "no-file" };
  const ext = (record.file.ext || "").toLowerCase().replace(/^\./, "");
  const isPdf = ext === "pdf" || record.file.mime.split(";")[0].trim().toLowerCase() === "application/pdf";
  if (!isPdf) return { kind: "unsupported", ext: ext || "unknown" };
  if (
    record.download_state === "verified" &&
    record.local_pdf_path &&
    record.local_pdf_path.startsWith("file://")
  ) {
    return { kind: "pdf", uri: record.local_pdf_path };
  }
  if (verifiedPreviewPath && verifiedPreviewPath.startsWith("file://")) {
    return { kind: "pdf", uri: verifiedPreviewPath, isPreview: true };
  }
  return { kind: "needs-save" };
}

/** react-native-pdf's cache file name: 40 hex chars (SHA-1 of the URL) + ".pdf". */
export function isViewerCacheFile(name: string): boolean {
  return /^[0-9a-f]{40}\.pdf$/i.test(name);
}

export interface CacheDirFs {
  cacheDirectory: string | null;
  readDirectoryAsync(uri: string): Promise<string[]>;
  deleteAsync(uri: string, options?: { idempotent?: boolean }): Promise<void>;
}

/**
 * Delete any PDF copies react-native-pdf left in the cache directory (builds
 * before this fix streamed remote PDFs through it). Returns how many it removed.
 */
export async function clearViewerCache(fs: CacheDirFs): Promise<number> {
  if (!fs.cacheDirectory) return 0;
  let names: string[];
  try {
    names = await fs.readDirectoryAsync(fs.cacheDirectory);
  } catch {
    return 0;
  }
  let removed = 0;
  for (const name of names) {
    if (!isViewerCacheFile(name)) continue;
    await fs.deleteAsync(`${fs.cacheDirectory}${name}`, { idempotent: true });
    removed += 1;
  }
  return removed;
}

/**
 * The record's saved, verified file for any renderer (images, text, tables,
 * download-only previews). Same rule as the PDF viewer: only a file the app
 * saved and checked against its SHA-256, read in place, never a remote URL.
 */
export type LocalFile =
  | { kind: "local"; uri: string; ext: string; isPreview?: boolean }
  | { kind: "needs-save" }
  | { kind: "no-file" };

export function resolveLocalFile(
  record: ViewerRecord,
  verifiedPreviewPath?: string | null,
): LocalFile {
  if (!record.file) return { kind: "no-file" };
  const ext = (record.file.ext || "").toLowerCase().replace(/^\./, "");
  const path = record.local_pdf_path;
  if (record.download_state === "verified" && path && path.startsWith("file://")) {
    return { kind: "local", uri: path, ext };
  }
  if (verifiedPreviewPath && verifiedPreviewPath.startsWith("file://")) {
    return { kind: "local", uri: verifiedPreviewPath, ext, isPreview: true };
  }
  return { kind: "needs-save" };
}
