import type { SqliteAdapter } from "./db";
import { fold } from "../search/fold";
import { loadSearchVocab, searchAll } from "../search/fts";
import { spanishToEnglishQuery } from "../search/spanish";
import { runTiers, tierWords, type TierInfo } from "../search/tiers";
import { byCatalogOrder, recordAgencies } from "./libraryView";
import type { SearchHit, StoredRecord } from "../types/contracts";

/**
 * The Library's search, modeled on the website reading room's finder
 * (roomkit room-search.js): ranked full-text hits shown a page at a time,
 * suggestions while typing, recent searches, and the website's fallback tiers
 * with an honest line when results come from one.
 */

/** Results shown per page; the website's finder shows 20 and a "Show more" button. */
export const RESULTS_PAGE = 20;
/** Top matches in the suggestion list (the website's TOP). */
export const SUGGEST_TOP = 5;
/** Values per filter group in the suggestion list (the website's PER_FACET). */
export const SUGGEST_PER_GROUP = 4;
/** Recent searches kept on this device (the website's KEEP). */
export const RECENT_KEEP = 5;

const RECENT_KEY = "library_recent_searches";

/** A piece of an excerpt: matched words are `hit`. */
export interface SnippetPart {
  text: string;
  hit: boolean;
}

/**
 * Split an FTS5 snippet into plain and matched parts. The engine marks matches
 * with [ and ]; a bracket the engine did not pair is shown as typed.
 */
export function snippetParts(snippet: string | null | undefined): SnippetPart[] {
  const s = snippet ?? "";
  const parts: SnippetPart[] = [];
  const re = /\[([^[\]]+)\]/g;
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(s)) !== null) {
    if (m.index > last) parts.push({ text: s.slice(last, m.index), hit: false });
    parts.push({ text: m[1], hit: true });
    last = m.index + m[0].length;
  }
  if (last < s.length) parts.push({ text: s.slice(last), hit: false });
  return parts.filter((p) => p.text.length > 0);
}

/** An excerpt as plain text, for screen readers and exports. */
export function snippetText(snippet: string | null | undefined): string {
  return snippetParts(snippet)
    .map((p) => p.text)
    .join("");
}

/**
 * Record hits narrowed to the records the other controls allow, in ranked
 * order, each once (the engine can return a record from both tiers).
 */
export function hitsInPool(hits: SearchHit[], pool: Array<{ slug: string }>): SearchHit[] {
  const allowed = new Set(pool.map((r) => r.slug));
  const seen = new Set<string>();
  const out: SearchHit[] = [];
  for (const h of hits) {
    if (h.kind !== "record" || !allowed.has(h.key) || seen.has(h.key)) continue;
    seen.add(h.key);
    out.push(h);
  }
  return out;
}

/** "12 of 489 records match". */
export function matchCountLine(shown: number, total: number): string {
  return `${shown} of ${total} ${total === 1 ? "record" : "records"} match`;
}

export type SuggestionFilter = "agency" | "collection" | "type";

export interface Suggestion {
  kind: "record" | "filter" | "query";
  label: string;
  /** Record slug, the filter value, or the query to run. */
  value: string;
  filter?: SuggestionFilter;
  count?: number;
}

export interface SuggestionGroup {
  label: string;
  items: Suggestion[];
}

function countValues(records: StoredRecord[], values: (r: StoredRecord) => string[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const r of records) {
    for (const v of new Set(values(r))) {
      if (v) counts.set(v, (counts.get(v) ?? 0) + 1);
    }
  }
  return counts;
}

/**
 * The filter values whose name holds the typed text, as the website's
 * suggestion list offers them (facetGroups): agencies, collections and record
 * types, most records first, a few each, with counts.
 */
export function filterSuggestions(records: StoredRecord[], text: string): SuggestionGroup[] {
  const needle = fold(text.trim());
  if (!needle) return [];
  const groups: Array<{ label: string; filter: SuggestionFilter; values: (r: StoredRecord) => string[] }> = [
    { label: "Agencies", filter: "agency", values: (r) => recordAgencies(r) },
    { label: "Collections", filter: "collection", values: (r) => [r.group?.trim() || "General Collection"] },
    { label: "Record types", filter: "type", values: (r) => r.browse?.type ?? [] },
  ];
  return groups
    .map((g) => {
      const counts = countValues(records, g.values);
      const items = Array.from(counts)
        .filter(([v]) => fold(v).includes(needle))
        .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
        .slice(0, SUGGEST_PER_GROUP)
        .map(([value, count]) => ({ kind: "filter" as const, label: value, value, filter: g.filter, count }));
      return { label: g.label, items };
    })
    .filter((g) => g.items.length > 0);
}

/** The top ranked records as suggestions (the website's "Top matches"). */
export function topMatchSuggestions(hits: SearchHit[]): SuggestionGroup[] {
  const items = hits
    .filter((h) => h.kind === "record")
    .slice(0, SUGGEST_TOP)
    .map((h) => ({ kind: "record" as const, label: h.title, value: h.key }));
  return items.length ? [{ label: "Top matches", items }] : [];
}

/** With nothing typed: recent searches, then the newest records (the website's "Recent documents"). */
export function emptySuggestions(recent: string[], records: StoredRecord[]): SuggestionGroup[] {
  const groups: SuggestionGroup[] = [];
  if (recent.length) {
    groups.push({ label: "Recent searches", items: recent.map((q) => ({ kind: "query", label: q, value: q })) });
  }
  const newest = records
    .filter((r) => Boolean(r.date))
    .sort((a, b) => b.date.localeCompare(a.date))
    .slice(0, SUGGEST_TOP)
    .map((r) => ({ kind: "record" as const, label: r.title, value: r.slug }));
  if (newest.length) groups.push({ label: "Recent documents", items: newest });
  return groups;
}

/** Recent searches on this device, newest first. Cleared by "Wipe all local data". */
export async function loadRecentSearches(db: SqliteAdapter): Promise<string[]> {
  try {
    const row = await db.getFirstAsync<{ value: string }>("SELECT value FROM sync_meta WHERE key = ?", [RECENT_KEY]);
    const parsed = JSON.parse(row?.value ?? "[]");
    return Array.isArray(parsed) ? parsed.filter((s): s is string => typeof s === "string").slice(0, RECENT_KEEP) : [];
  } catch {
    return [];
  }
}

/** Put a search at the front of the recent list (once), keeping the last few. */
export async function rememberSearch(db: SqliteAdapter, text: string): Promise<string[]> {
  const q = text.trim();
  const current = await loadRecentSearches(db);
  if (!q) return current;
  const next = [q, ...current.filter((s) => s !== q)].slice(0, RECENT_KEEP);
  await db
    .runAsync(
      `INSERT INTO sync_meta (key, value, updated_at) VALUES (?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
      [RECENT_KEY, JSON.stringify(next), new Date().toISOString()],
    )
    .catch(() => undefined);
  return next;
}

/** Forget the recent searches (the suggestion list's "Clear"). */
export async function clearRecentSearches(db: SqliteAdapter): Promise<void> {
  await db.runAsync("DELETE FROM sync_meta WHERE key = ?", [RECENT_KEY]).catch(() => undefined);
}

/** One search result: the record, and the engine's hit when it found it (excerpt, page). */
export interface LibraryResult {
  record: StoredRecord;
  hit: SearchHit | null;
}

/**
 * The Library's results for a query, as the website's finder lists them
 * (room-search.js textHits): records whose title, agency, summary or collection
 * holds the whole query as typed come first, in the website's list order; then
 * the engine's ranked hits. Each record once, and only records in `pool` (what
 * the other controls allow).
 */
export function buildSearchResults(pool: StoredRecord[], hits: SearchHit[], query: string): LibraryResult[] {
  const needle = fold(query.trim());
  if (!needle) return [];
  const hitBySlug = new Map<string, SearchHit>();
  for (const h of hitsInPool(hits, pool)) hitBySlug.set(h.key, h);
  const out: LibraryResult[] = [];
  const seen = new Set<string>();
  for (const r of [...pool].sort(byCatalogOrder)) {
    const hay = fold([r.title, r.agency, r.summary, r.group ?? ""].join(" "));
    if (hay.includes(needle)) {
      out.push({ record: r, hit: hitBySlug.get(r.slug) ?? null });
      seen.add(r.slug);
    }
  }
  const bySlug = new Map(pool.map((r) => [r.slug, r]));
  for (const [slug, hit] of hitBySlug) {
    const r = bySlug.get(slug);
    if (r && !seen.has(slug)) {
      out.push({ record: r, hit });
      seen.add(slug);
    }
  }
  return out;
}


/** Fewer strict hits than this and the search falls back through the tiers (the website's search_generous). */
export const MIN_STRICT = 5;

/**
 * Search the Library as the website does: every word first (the engine's exact
 * and far-apart hits), then, when that finds fewer than MIN_STRICT records,
 * the fallback tiers (src/search/tiers.ts). Hits come back in the order to list
 * them, with what happened for the notice.
 */
export async function tieredLibrarySearch(
  db: SqliteAdapter,
  query: string,
): Promise<{ hits: SearchHit[]; info: TierInfo }> {
  const vocab = await loadSearchVocab(db).catch(() => null);
  const run = async (q: string) => {
    const found = await searchAll(db, { query: q, scope: "library", limit: 200, vocab });
    return found.filter((h) => h.kind === "record").map((h) => ({ key: h.key, score: h.score, r: h }));
  };
  const { entries, info } = await runTiers<SearchHit>({
    // The fallbacks work from the English words, so Spanish is never "corrected"
    // against the English vocabulary.
    words: tierWords(spanishToEnglishQuery(query) ?? query),
    minStrict: MIN_STRICT,
    strict: () => run(query),
    search: run,
    vocab: async () => vocab,
    tokens: tierWords,
  });
  return { hits: entries.map((e) => e.r), info };
}
