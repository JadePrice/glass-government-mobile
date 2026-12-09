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
 * Group stored records into collection summaries, in the website's
 * "Collections, newest first" order, enriching titles and blurbs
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

  // The website's "Collections, newest first" order.
  const rank = new Map(orderGroupsNewestFirst(records, upstreamCollections).map((g, i) => [g, i]));
  return out.sort((a, b) => (rank.get(a.group) ?? 0) - (rank.get(b.group) ?? 0));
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

/**
 * The agencies a record is filed under, as the website's Agency filter reads
 * them: the catalog's cleaned-up `browse.agency` list, or, for a record
 * without one, the raw agency text split on ";".
 */
export function recordAgencies(rec: {
  agency?: string | null;
  browse?: Record<string, string[]> | null;
}): string[] {
  const listed = (rec.browse?.agency ?? []).map((a) => a.trim()).filter(Boolean);
  return listed.length > 0 ? listed : agencyParts(rec.agency);
}

/**
 * The agency choices for the records in view, most records first, each with
 * its count. Only agencies with at least one record in `pool` are offered, so
 * every choice shows something. A `selected` agency outside the pool stays in
 * the list (count 0) so it can still be seen and cleared.
 */
export function agencyOptions(
  pool: Array<{ agency?: string | null; browse?: Record<string, string[]> | null }>,
  selected: string,
): Array<{ agency: string; count: number }> {
  const counts = new Map<string, number>();
  for (const rec of pool) {
    for (const a of new Set(recordAgencies(rec))) counts.set(a, (counts.get(a) ?? 0) + 1);
  }
  if (selected !== "ALL" && !counts.has(selected)) counts.set(selected, 0);
  return Array.from(counts, ([agency, count]) => ({ agency, count })).sort(
    (a, b) => b.count - a.count || a.agency.localeCompare(b.agency),
  );
}

/** The Library's sort choices, matching the website reading room's Sort menu. */
export type LibrarySort = "default" | "date-desc" | "date-asc" | "title";

export const LIBRARY_SORT_OPTIONS: ReadonlyArray<{ key: LibrarySort; label: string }> = [
  { key: "default", label: "Collections, newest first" },
  { key: "date-desc", label: "Date (newest)" },
  { key: "date-asc", label: "Date (oldest)" },
  { key: "title", label: "Title (A-Z)" },
];

type Orderable = {
  slug: string;
  title: string;
  sort_title?: string | null;
  date?: string | null;
  group?: string | null;
  catalog_n?: number | null;
};

/**
 * The website's list order: the catalog's own document order (`catalog_n`).
 * Records synced before the app kept that order fall back to sort title.
 */
export function byCatalogOrder(a: Orderable, b: Orderable): number {
  const na = typeof a.catalog_n === "number" ? a.catalog_n : Number.POSITIVE_INFINITY;
  const nb = typeof b.catalog_n === "number" ? b.catalog_n : Number.POSITIVE_INFINITY;
  if (na !== nb) return na < nb ? -1 : 1;
  return titleKey(a).localeCompare(titleKey(b)) || a.slug.localeCompare(b.slug);
}

function titleKey(r: Orderable): string {
  return (r.sort_title || r.title || "").trim().toLowerCase();
}

/**
 * One flat list in the website's sort (reading room room.js `compare`): start
 * from the catalog order, then a stable sort. Title compares the trimmed,
 * lowercased sort title; dates compare as strings, undated records last
 * either way. "default" returns the catalog order.
 */
export function sortRecordsFlat<T extends Orderable>(records: T[], how: LibrarySort): T[] {
  const items = [...records].sort(byCatalogOrder);
  if (how === "title") return items.sort((a, b) => titleKey(a).localeCompare(titleKey(b)));
  if (how === "date-desc" || how === "date-asc") {
    return items.sort((a, b) => {
      const da = a.date ?? "";
      const db = b.date ?? "";
      if (!da && !db) return 0;
      if (!da) return 1;
      if (!db) return -1;
      return how === "date-asc" ? da.localeCompare(db) : db.localeCompare(da);
    });
  }
  return items;
}

/**
 * Collection order for "Collections, newest first", as the website orders them
 * (roomkit view.py `_recency`): each collection by its newest record date, or,
 * with no dated record, the last year of its period from the catalog
 * (`years`, "1968–1971"); newest first. Ties keep the catalog's collection
 * order; a collection with neither goes last.
 */
export function orderGroupsNewestFirst(
  records: Orderable[],
  upstreamCollections: ReadingRoomCollectionMeta[] = [],
): string[] {
  const groupOf = (r: Orderable) => r.group?.trim() || "General Collection";
  const present = new Set(records.map(groupOf));
  const base: string[] = [];
  for (const c of upstreamCollections) {
    const t = c.title?.trim();
    if (t && present.has(t) && !base.includes(t)) base.push(t);
  }
  for (const r of [...records].sort(byCatalogOrder)) {
    const g = groupOf(r);
    if (!base.includes(g)) base.push(g);
  }
  const newest = new Map<string, string>();
  for (const c of upstreamCollections) {
    const t = c.title?.trim();
    const end = (c.years ?? "").match(/\d{4}/g)?.pop();
    if (t && end && !newest.has(t)) newest.set(t, end);
  }
  const dated = new Set<string>();
  for (const r of records) {
    const g = groupOf(r);
    const d = r.date ?? "";
    if (!d) continue;
    // A dated record replaces the period's year, as on the website.
    if (!dated.has(g) || d > (newest.get(g) ?? "")) newest.set(g, d);
    dated.add(g);
  }
  const rank = new Map(base.map((g, i) => [g, i]));
  return [...base].sort((a, b) => {
    const da = newest.get(a) ?? "";
    const db = newest.get(b) ?? "";
    if (da !== db) return da < db ? 1 : -1;
    return (rank.get(a) ?? 0) - (rank.get(b) ?? 0);
  });
}
