/**
 * Which renderer opens a record's file, mirroring the web engine's registry
 * (each module declares accepts(ext, mime)) and roomkit's format sets
 * (scripts/roomkit/manifest.py: PDF, IMAGE, TABLE, TEXT, DOWNLOAD_ONLY,
 * SNAPSHOT_KINDS). The first renderer that accepts the file wins; a file no
 * renderer accepts gets the fallback (status line plus working actions).
 */
export type RendererKind = "pdf" | "image" | "audio" | "video" | "text" | "table" | "archive" | "download-only";

export interface FileLike {
  ext?: string | null;
  mime?: string | null;
  /** Set by the feed for archived web pages (html or wacz snapshots). */
  snapshot?: { kind?: string | null } | null;
}

interface RendererSpec {
  kind: RendererKind;
  accepts(ext: string, mime: string, file: FileLike): boolean;
}

export const PDF_EXTS = new Set(["pdf"]);
export const IMAGE_EXTS = new Set(["jpg", "jpeg", "png", "gif", "webp"]);
export const AUDIO_EXTS = new Set(["mp3", "wav", "m4a", "aac", "ogg", "flac"]);
export const VIDEO_EXTS = new Set(["mp4", "mov", "m4v", "webm"]);
export const TABLE_EXTS = new Set(["csv", "tsv"]);
export const TEXT_EXTS = new Set(["txt", "md", "json", "xml", "html"]);
export const DOWNLOAD_ONLY_EXTS = new Set(["zip", "xlsx", "xls", "docx", "doc", "pptx", "tiff", "tif"]);
export const ARCHIVE_KINDS = new Set(["html", "wacz"]);

export function normExt(ext: string | null | undefined): string {
  return (ext ?? "").trim().toLowerCase().replace(/^\./, "");
}

export function normMime(mime: string | null | undefined): string {
  return (mime ?? "").split(";")[0].trim().toLowerCase();
}

// Order matters: an archived page is checked before text, so a snapshot's
// html is never shown as source text.
const RENDERERS: RendererSpec[] = [
  {
    kind: "archive",
    accepts: (ext, _mime, f) => ARCHIVE_KINDS.has(normExt(f.snapshot?.kind)) || ext === "wacz",
  },
  { kind: "pdf", accepts: (ext, mime) => PDF_EXTS.has(ext) || mime === "application/pdf" },
  {
    kind: "image",
    accepts: (ext, mime) => IMAGE_EXTS.has(ext) || (mime.startsWith("image/") && !mime.includes("tiff") && !mime.includes("svg")),
  },
  {
    kind: "audio",
    accepts: (ext, mime) => AUDIO_EXTS.has(ext) || mime.startsWith("audio/"),
  },
  {
    kind: "video",
    accepts: (ext, mime) => VIDEO_EXTS.has(ext) || mime.startsWith("video/"),
  },
  { kind: "table", accepts: (ext, mime) => TABLE_EXTS.has(ext) || mime === "text/csv" || mime === "text/tab-separated-values" },
  { kind: "text", accepts: (ext, mime) => TEXT_EXTS.has(ext) || mime === "text/plain" },
  { kind: "download-only", accepts: (ext) => DOWNLOAD_ONLY_EXTS.has(ext) },
];

/** The renderer for this file, or null for a text-only record or an unknown type. */
export function pickRenderer(file: FileLike | null | undefined): RendererKind | null {
  if (!file) return null;
  const ext = normExt(file.ext);
  const mime = normMime(file.mime);
  for (const r of RENDERERS) {
    if (r.accepts(ext, mime, file)) return r.kind;
  }
  return null;
}

/** Plain words for a file type, for status lines ("a spreadsheet (XLSX)"). */
export function describeFileType(file: FileLike | null | undefined): string {
  const ext = normExt(file?.ext);
  return ext ? ext.toUpperCase() : "file";
}

/** "a" or "an" before a type name read aloud by its letters or as a word ("an XLSX", "a DOCX"). */
export function articleFor(type: string): string {
  return /^[AEIOUX]/i.test(type) ? "an" : "a";
}
