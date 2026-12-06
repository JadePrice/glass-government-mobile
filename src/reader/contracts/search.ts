/**
 * Search over a record's page texts, ported from the web reading-room
 * engine's `RRReader.searchPages` (rr-reader.js). Results must match the
 * engine's exactly: __tests__/reader/contracts.test.ts checks every case in
 * fixtures/reader-vectors.golden.json, which the engine itself generates.
 *
 * Rules: query words of 3+ characters (at most 8) must each start a word on
 * the page; if no page has them all, fall back to a plain substring match of
 * the whole query. Results come in page order, at most `limit` (1..200,
 * default 50). Offsets count code points, not UTF-16 units.
 */
export interface SearchablePage {
  n: number;
  text: string | null | undefined;
}

export interface PageHit {
  page_number: number;
  snippet: string;
  offset_start: number | null;
  offset_end: number | null;
}

const WORD_SPLIT = /[^\p{L}\p{N}]+/u;
const WORD_CHAR = /[\p{L}\p{N}]/u;
export const SNIPPET_RADIUS = 90;

function cpLength(s: string): number {
  return Array.from(s).length;
}

function searchTerms(query: string): string[] {
  return String(query || "")
    .split(WORD_SPLIT)
    .filter((w) => cpLength(w) >= 3)
    .slice(0, 8);
}

function startsWord(lower: string, term: string): boolean {
  let from = 0;
  for (;;) {
    const i = lower.indexOf(term, from);
    if (i < 0) return false;
    if (i === 0 || !WORD_CHAR.test(lower.charAt(i - 1))) return true;
    from = i + 1;
  }
}

function snippetOf(text: string | null | undefined, terms: string[], radius: number): string {
  const flat = String(text || "").replace(/\s+/g, " ").trim();
  if (!flat) return "";
  const chars = Array.from(flat);
  const lower = chars.map((c) => c.toLowerCase()).join("");
  let pos = 0;
  for (const term of terms) {
    const at = lower.indexOf(term.toLowerCase());
    if (at >= 0) {
      pos = cpLength(lower.slice(0, at));
      break;
    }
  }
  const start = Math.max(0, pos - radius);
  const len = radius * 2;
  let out = chars.slice(start, start + len).join("");
  if (start > 0) out = "…" + out;
  if (start + len < chars.length) out += "…";
  return out;
}

function locateTerms(query: string): string[] {
  return String(query || "")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length >= 3);
}

function locate(text: string, terms: string[]): { offset: number; length: number } | null {
  if (!text || !terms.length) return null;
  const lowered = Array.from(String(text))
    .map((c) => {
      const l = c.toLowerCase();
      return cpLength(l) === 1 ? l : c;
    })
    .join("");
  let best: { offset: number; length: number } | null = null;
  for (const t of terms) {
    const at = lowered.indexOf(t);
    if (at < 0) continue;
    const cp = cpLength(lowered.slice(0, at));
    if (best === null || cp < best.offset) best = { offset: cp, length: t.length };
  }
  return best;
}

export function searchPages(pages: SearchablePage[], query: string, limit?: number): PageHit[] {
  const q = String(query || "").trim();
  const max = Math.max(1, Math.min(200, limit || 50));
  if (!q || !Array.isArray(pages)) return [];
  const terms = searchTerms(q).map((w) => w.toLowerCase());
  let hits: SearchablePage[] = [];
  if (terms.length) {
    hits = pages.filter((p) => {
      const lower = String(p.text || "").toLowerCase();
      return terms.every((term) => startsWord(lower, term));
    });
  }
  if (!hits.length) {
    const needle = q.toLowerCase();
    hits = pages.filter((p) => String(p.text || "").toLowerCase().indexOf(needle) >= 0);
  }
  const snipTerms = searchTerms(q);
  const spanTerms = locateTerms(q);
  return hits
    .slice()
    .sort((a, b) => a.n - b.n)
    .slice(0, max)
    .map((p) => {
      const loc = locate(String(p.text || ""), spanTerms);
      return {
        page_number: p.n,
        snippet: snippetOf(p.text, snipTerms, SNIPPET_RADIUS),
        offset_start: loc ? loc.offset : null,
        offset_end: loc ? loc.offset + loc.length : null,
      };
    });
}
