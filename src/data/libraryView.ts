import { assertAllowedFetchUrl } from "./allowlist";

/**
 * A record's thumbnail as an absolute URL the app may load, or null. The
 * catalog gives site-relative paths (/library/assets/thumbs/<slug>.<hash>.webp);
 * anything off the allowlist is dropped rather than shown.
 */
export function thumbnailUri(thumbUrl: string | null | undefined): string | null {
  if (!thumbUrl) return null;
  try {
    return assertAllowedFetchUrl(thumbUrl).toString();
  } catch {
    return null;
  }
}

/**
 * The Library's quick filter: every word typed must appear in the title,
 * agency, summary or group (case and accents ignored). An empty query matches all.
 */
export function matchesLibraryQuery(
  rec: { title: string; agency: string; summary: string; group?: string | null },
  query: string,
): boolean {
  const words = fold(query).split(/\s+/).filter(Boolean);
  if (words.length === 0) return true;
  const hay = fold([rec.title, rec.agency, rec.summary, rec.group ?? ""].join(" "));
  return words.every((w) => hay.includes(w));
}

function fold(s: string): string {
  return (s ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
}

/**
 * A summary as one tidy line for the Library row. Some catalog summaries are
 * raw page text: a page number on its own line, runs of blank lines, then the
 * real text. Clamped to two lines, that showed only "1 …". Drop a lone leading
 * page number and collapse every run of whitespace to one space.
 */
export function summaryPreview(summary: string | null | undefined): string {
  return (summary ?? "")
    .replace(/^\s*\d{1,4}[ \t]*\r?\n/, "")
    .replace(/\s+/g, " ")
    .trim();
}
