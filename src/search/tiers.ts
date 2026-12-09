/**
 * Generous search, ported from the website reading room (roomkit
 * room-search-tiers.js) so the app falls back the same way when a search that
 * needs every word finds too little:
 *
 *   tier 0  strict: every word required. At least `minStrict` hits and it stops.
 *   tier 1  filler: drop question and filler words and run strict again.
 *   tier 2  partial: one search per remaining word (and per civic synonym phrase),
 *           ranked by how many of the query's words a record matches, then by its
 *           best score. A partial hit never ranks above a strict one.
 *   tier 3  fuzzy: a word that finds nothing (or far less than its correction) is
 *           corrected against the library's own vocabulary (search-vocab.json) by
 *           edit distance; the corrected query is offered, never applied silently.
 *
 * Everything runs on the device. Keep in step with the website's file.
 */

export const FILLER = (
  "how much many what whats which who whom whose when where why did does do is are was were " +
  "be been has have had can could would should will the a an of for about any all show find me my to in " +
  "on at by with from there that this these those and or tell get give list please i we you it its our us"
).split(" ");
const FILLER_SET = new Set(FILLER);

export function stripFiller(words: string[]): string[] {
  const kept = words.filter((w) => !FILLER_SET.has(w));
  // A query of nothing but filler keeps its words: there is nothing better to search.
  return kept.length ? kept : words.slice();
}

/** A correction replaces a word that has some hits only if it finds this many times as many. */
const FAR = 3;

/** Edits a word may be from a vocabulary term: none under 4 letters, 1 for 4 to 7, 2 for 8+. */
export function maxEdits(n: number): number {
  return n < 4 ? 0 : n < 8 ? 1 : 2;
}

/** Damerau-Levenshtein distance, optimal string alignment form. */
export function distance(a: string, b: string): number {
  const la = a.length;
  const lb = b.length;
  const d: number[][] = [];
  for (let i = 0; i <= la; i++) d[i] = [i];
  for (let j = 1; j <= lb; j++) d[0][j] = j;
  for (let i = 1; i <= la; i++) {
    for (let j = 1; j <= lb; j++) {
      const c = a.charAt(i - 1) === b.charAt(j - 1) ? 0 : 1;
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + c);
      if (i > 1 && j > 1 && a.charAt(i - 1) === b.charAt(j - 2) && a.charAt(i - 2) === b.charAt(j - 1)) {
        d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
      }
    }
  }
  return d[la][lb];
}

export interface TierVocab {
  terms?: string[];
  civic?: Record<string, string[]>;
}

/**
 * The vocabulary term nearest `word` within maxEdits, the more frequent on a tie
 * (terms arrive most frequent first), or null. A word the vocabulary holds is not wrong.
 */
export function correct(word: string, vocab: TierVocab | null | undefined): string | null {
  const k = maxEdits(word.length);
  const terms = vocab?.terms;
  if (!k || !terms) return null;
  let best: string | null = null;
  let bestD = 99;
  for (const t of terms) {
    if (t === word) return null;
    if (Math.abs(t.length - word.length) > k) continue;
    const dd = distance(word, t);
    if (dd <= k && dd < bestD) {
      best = t;
      bestD = dd;
    }
  }
  return best;
}

export interface TierEntry<T> {
  key: string;
  score: number;
  r: T;
}

/** Merge per-word lists: more of the words first, then the higher best score, then found order. */
export function coordinate<T>(lists: TierEntry<T>[][]): Array<{ e: TierEntry<T>; words: number; best: number }> {
  const by = new Map<string, { e: TierEntry<T>; words: number; best: number; at: number }>();
  let n = 0;
  for (const list of lists) {
    const here = new Set<string>();
    for (const e of list) {
      let c = by.get(e.key);
      if (!c) {
        c = { e, words: 0, best: e.score || 0, at: n++ };
        by.set(e.key, c);
      }
      if (!here.has(e.key)) {
        here.add(e.key);
        c.words += 1;
      }
      if ((e.score || 0) > c.best) c.best = e.score || 0;
    }
  }
  return Array.from(by.values())
    .sort((a, b) => b.words - a.words || b.best - a.best || a.at - b.at)
    .map((c) => ({ e: c.e, words: c.words, best: c.best }));
}

function distinct(list: string[]): string[] {
  return Array.from(new Set(list));
}

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** The query as typed, each corrected word put right (whole words, any case). */
export function respell(text: string, corrections: Array<{ from: string; to: string }>): string {
  let out = text;
  for (const c of corrections) {
    out = out.replace(new RegExp(`(^|[^\\p{L}\\p{N}])${escapeRe(c.from)}(?=$|[^\\p{L}\\p{N}])`, "giu"), `$1${c.to}`);
  }
  return out;
}

/** The query's words for the tiers: letter-or-digit runs of 2+ characters, lowercased, the first 8. */
export function tierWords(text: string): string[] {
  return (text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).filter((w) => w.length >= 2).slice(0, 8);
}

export interface TierInfo {
  tier: number;
  strict: number;
  shown: string[];
  corrections: Array<{ from: string; to: string }>;
}

export interface TierRunOptions<T> {
  words: string[];
  minStrict: number;
  maxTier?: number;
  hasFilters?: boolean;
  strict: () => Promise<TierEntry<T>[]>;
  search: (q: string) => Promise<TierEntry<T>[]>;
  exists?: (w: string) => Promise<boolean>;
  vocab: () => Promise<TierVocab | null>;
  tokens: (s: string) => string[];
}

export async function runTiers<T>(o: TierRunOptions<T>): Promise<{ entries: TierEntry<T>[]; info: TierInfo }> {
  const maxTier = o.maxTier ?? 3;
  const words = o.words ?? [];
  const out: TierEntry<T>[] = [];
  const seen = new Set<string>();
  const info: TierInfo = { tier: 0, strict: 0, shown: [], corrections: [] };
  const add = (list: TierEntry<T>[]) => {
    let n = 0;
    for (const e of list) {
      if (!seen.has(e.key)) {
        seen.add(e.key);
        out.push(e);
        n++;
      }
    }
    return n;
  };
  const done = () => ({ entries: out, info });

  const s0 = await o.strict();
  add(s0);
  info.strict = s0.length;
  if (out.length >= o.minStrict || maxTier < 1 || !words.length) return done();

  const content = stripFiller(words);
  if (content.length < words.length) {
    if (add(await o.search(content.join(" ")))) {
      info.tier = 1;
      info.shown = content;
    }
    if (out.length >= o.minStrict) return done();
  }
  if (maxTier < 2) return done();

  const vocab = await o.vocab();
  const civic = vocab?.civic ?? {};
  const uniq = distinct(content);
  const wordHits = async (w: string) => {
    let list = await o.search(w);
    const phrases = Object.prototype.hasOwnProperty.call(civic, w) ? civic[w] : [];
    for (const p of phrases) {
      const q = o.tokens(p).join(" ");
      if (q) list = list.concat(await o.search(q));
    }
    return list;
  };
  const lists: TierEntry<T>[][] = [];
  for (const w of uniq) lists.push(await wordHits(w));

  let used = content;
  if (maxTier >= 3 && vocab) {
    const fix: Record<string, string> = {};
    const fixed: Record<string, TierEntry<T>[]> = {};
    for (let j = 0; j < uniq.length; j++) {
      const c = correct(uniq[j], vocab);
      if (!c) continue;
      if (lists[j].length) {
        const more = await wordHits(c);
        if (more.length < FAR * lists[j].length) continue;
        fixed[c] = more;
      } else if (o.hasFilters && o.exists && (await o.exists(uniq[j]))) {
        continue;
      }
      fix[uniq[j]] = c;
    }
    const from = Object.keys(fix);
    if (from.length) {
      used = content.map((w) => fix[w] || w);
      const before = out.length;
      add(await o.search(used.join(" ")));
      for (let k = 0; k < uniq.length; k++) {
        const to = fix[uniq[k]];
        if (to) lists[k] = lists[k].concat(fixed[to] || (await wordHits(to)));
      }
      info.corrections = from.map((w) => ({ from: w, to: fix[w] }));
      if (out.length > before) {
        info.tier = 3;
        info.shown = used;
      }
    }
  }
  if (out.length >= o.minStrict && info.tier === 3) return done();

  if (add(coordinate(lists).map((c) => c.e))) {
    info.tier = info.corrections.length ? 3 : 2;
    info.shown = used;
  }
  if (info.tier < 3) info.corrections = [];
  return done();
}

/** A part of the notice: plain text, or a search to offer ("Did you mean"). */
export type NoticePart = string | { q: string; text: string };

/** The honest line above results from a fallback tier, as the website words it. */
export function tierMessage(info: TierInfo | null | undefined, text: string): NoticePart[] {
  if (!info || !info.tier) return [];
  const s = info.strict;
  const parts: NoticePart[] = [s === 0 ? "No exact matches." : `Only ${s} exact match${s === 1 ? "" : "es"}, listed first.`];
  const shown = info.shown.join(" ");
  if (info.tier === 2) {
    parts.push(` Showing records with some of: ${shown}, most matching words first.`);
  } else {
    parts.push(` Showing close matches for: ${shown}.`);
  }
  if (info.corrections.length) {
    const fixedQ = respell(text, info.corrections);
    parts.push(" Did you mean ", { q: fixedQ, text: fixedQ }, "?");
  }
  return parts;
}
