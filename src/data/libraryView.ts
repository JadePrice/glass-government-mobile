import type { ReadingRoomCollectionMeta, StoredRecord } from "../types/contracts";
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
    .replace(/^\s*\d{1,3}[ \t]*\r?\n/, "")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Clean a catalog summary for the Record detail card: drop a lone leading OCR
 * page number, trim horizontal whitespace per line, collapse excessive blank
 * lines, and join PDF line wraps inside a paragraph, keeping paragraph breaks.
 */
export function tidyRecordSummary(summary: string | null | undefined): string {
  const withoutLeadingPage = (summary ?? "").replace(/^\s*\d{1,3}[ \t]*\r?\n/, "");
  return withoutLeadingPage
    .split(/\r?\n/)
    .map((line) => line.replace(/[ \t]+/g, " ").trim())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    // A single line break inside a paragraph is a PDF line wrap: join with a space.
    .replace(/([^\n])\n(?!\n)/g, "$1 ")
    .trim();
}

/**
 * Show the Recently Added strip only on the unfiltered Library view (hidden
 * while searching, filtering by Downloaded, or filtering by agency).
 */
export function shouldShowRecentlyAdded(opts: {
  count: number;
  offlineFilter: string;
  selectedAgency: string;
  query: string;
}): boolean {
  return (
    opts.count > 0 &&
    opts.offlineFilter === "all" &&
    opts.selectedAgency === "ALL" &&
    opts.query.trim() === ""
  );
}

export interface CollectionSummary {
  group: string;
  title: string;
  slug: string;
  blurb: string;
  count: number;
  latestAdded: string;
  agencies: string[];
  sampleThumbUrl: string | null;
}

/**
 * Group stored records into collection summaries, enriching titles and blurbs
 * with upstream `catalog.collections` metadata when present.
 */
export function buildCollectionSummaries(
  records: StoredRecord[],
  upstreamCollections: ReadingRoomCollectionMeta[] = [],
): CollectionSummary[] {
  const metaByKey = new Map<string, ReadingRoomCollectionMeta>();
  for (const c of upstreamCollections) {
    if (c.title) metaByKey.set(c.title.trim().toLowerCase(), c);
    if (c.slug) metaByKey.set(c.slug.trim().toLowerCase(), c);
  }

  const buckets = new Map<
    string,
    {
      count: number;
      latestAdded: string;
      agencies: Set<string>;
      sampleThumbUrl: string | null;
    }
  >();

  for (const rec of records) {
    const groupName = rec.group?.trim() || "General Collection";
    const bucket = buckets.get(groupName) ?? {
      count: 0,
      latestAdded: "",
      agencies: new Set<string>(),
      sampleThumbUrl: null,
    };
    bucket.count += 1;
    if (rec.added && (!bucket.latestAdded || rec.added > bucket.latestAdded)) {
      bucket.latestAdded = rec.added;
    }
    if (rec.agency?.trim()) {
      bucket.agencies.add(rec.agency.trim());
    }
    if (!bucket.sampleThumbUrl && rec.thumb_url) {
      bucket.sampleThumbUrl = thumbnailUri(rec.thumb_url);
    }
    buckets.set(groupName, bucket);
  }

  const out: CollectionSummary[] = [];
  for (const [group, bucket] of buckets.entries()) {
    const normKey = group.trim().toLowerCase();
    const slugKey = normKey.replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
    const meta = metaByKey.get(normKey) ?? metaByKey.get(slugKey);
    out.push({
      group,
      title: meta?.title?.trim() || group,
      slug: meta?.slug || slugKey,
      blurb: meta?.blurb?.trim() || "",
      count: bucket.count,
      latestAdded: bucket.latestAdded,
      agencies: Array.from(bucket.agencies).sort((a, b) => a.localeCompare(b)),
      sampleThumbUrl: bucket.sampleThumbUrl,
    });
  }

  return out.sort((a, b) => b.count - a.count || a.title.localeCompare(b.title));
}

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/**
 * The record screen's line about the saved copy's check on this device. Separate
 * from the catalog's own "File check" line (the website's check of the file).
 * Null when the local check failed (a failure message already stands alone);
 * otherwise states when the saved copy was checked or that it has not been checked yet.
 */
export function savedCopyCheckLine(record: { download_state: string; verified_at: string | null }): string | null {
  if (record.download_state === "failed") return null;
  if (record.download_state !== "verified") return "Saved copy: not checked on this device yet.";
  const when = record.verified_at ? new Date(record.verified_at) : null;
  if (!when || Number.isNaN(when.getTime())) return "Saved copy: not checked on this device yet.";
  return `Saved copy: matches the file we received (SHA-256). Checked on this device ${MONTHS[when.getMonth()]} ${when.getDate()}, ${when.getFullYear()}.`;
}

/** A record's agency field can name several agencies joined with ";". */
export function agencyParts(agency: string | null | undefined): string[] {
  return (agency ?? "")
    .split(";")
    .map((a) => a.trim())
    .filter(Boolean);
}
