import type { SearchHit, SearchVocab } from "../types/contracts";
import type { SqliteAdapter } from "../data/db";
import { fold } from "./fold";
import { spanishToEnglishQuery } from "./spanish";

const SSN_RE =
  /\b(?!(?:000|666))\d{3}(?:\s*-\s*|\s+)(?!(?:00))\d{2}(?:\s*-\s*|\s+)(?!(?:0000))\d{4}\b/g;

export const CIVIC_ACRONYM_SYNONYMS: Record<string, string[]> = {
  alpr: [
    "automated license plate reader",
    "automated license plate recognition",
    "flock",
    "flock safety",
    "falcon",
    "license plate surveillance",
  ],
  bwc: [
    "body worn camera",
    "body camera",
    "axon",
    "in-car camera",
    "fleet video",
  ],
  foia: [
    "freedom of information act",
    "open records",
    "public records",
    "wis. stat. 19.31",
    "wisconsin open records law",
  ],
  pfas: [
    "per- and polyfluoroalkyl substances",
    "forever chemicals",
    "afff",
    "pfoa",
    "pfos",
  ],
  mou: [
    "memorandum of understanding",
    "intergovernmental agreement",
    "iga",
    "cooperative agreement",
  ],
  nda: ["non-disclosure agreement", "confidentiality agreement"],
  dcf: ["department of children and families", "wisconsin dcf"],
  mpd: ["madison police department"],
  dcsx: ["dane county sheriff"],
  rtcc: ["real time crime center", "real time information center", "rtic"],
};

const WORD_SPLIT_RE = /[\s,.\-/]+/;
const TOKEN_STRIP_RE = /^['"]+|['"]+$/g;
// Any letter, not only a to z: "policía" is one word, not "polic" and "a".
const FTS_TOKEN_RE = /[\p{L}\p{N}]+/gu;

/**
 * Mask Social Security number patterns in archival text before FTS indexing.
 */
export function maskSensitive(text: string, replacement = ""): string {
  if (!text) {
    return text;
  }
  return text.replace(SSN_RE, replacement);
}

/**
 * Expand civic acronyms in a search query with their domain synonyms
 * (matching `scripts/roomkit/search.py` `expand_civic_query`).
 */
export function expandCivicQuery(
  query: string,
  vocab?: SearchVocab | null,
): string[] {
  if (!query) {
    return [];
  }
  const lexicon = vocab?.civic ?? CIVIC_ACRONYM_SYNONYMS;
  const tokens = query
    .split(WORD_SPLIT_RE)
    .map((t) => t.replace(TOKEN_STRIP_RE, "").toLowerCase())
    .filter(Boolean);

  const seen = new Set<string>();
  for (const token of tokens) {
    const synonyms = lexicon[token];
    if (Array.isArray(synonyms)) {
      for (const syn of synonyms) {
        if (syn) {
          seen.add(syn);
        }
      }
    }
  }
  return Array.from(seen).sort();
}

function extractFtsTokens(text: string): string[] {
  const matches = fold(text).match(FTS_TOKEN_RE);
  return matches ? matches.filter(Boolean) : [];
}

const METADATA_FTS_COLUMNS =
  "{title summary citation notes agency group_name}";
const BODY_NEAR_DISTANCE = 15;

export function buildFtsMatchQuery(query: string, expansions: string[]): string | null {
  const baseTokens = extractFtsTokens(query);
  if (baseTokens.length === 0) {
    return null;
  }

  const clauses: string[] = [];
  const baseExpr = baseTokens.map((t) => `"${t}"`).join(" AND ");
  clauses.push(`(${baseExpr})`);

  for (const phrase of expansions) {
    const phraseTokens = extractFtsTokens(phrase);
    if (phraseTokens.length === 0) {
      continue;
    }
    clauses.push(`("${phraseTokens.join(" ")}")`);
  }

  return clauses.join(" OR ");
}

/**
 * Build a tight FTS5 match query for multi-word record searches: every base token
 * must appear together in metadata (`title`, `summary`, `citation`, `notes`, `agency`,
 * `group_name`) or within 15 tokens of each other in `body_text`. Single-word queries
 * reuse `buildFtsMatchQuery`.
 */
export function buildTightFtsMatchQuery(query: string, expansions: string[]): string | null {
  const baseTokens = extractFtsTokens(query);
  if (baseTokens.length === 0) {
    return null;
  }
  if (baseTokens.length === 1) {
    return buildFtsMatchQuery(query, expansions);
  }

  const baseExpr = baseTokens.map((t) => `"${t}"`).join(" AND ");
  const nearTokens = baseTokens.map((t) => `"${t}"`).join(" ");
  const clauses: string[] = [
    `(${METADATA_FTS_COLUMNS} : (${baseExpr}))`,
    `(body_text : NEAR(${nearTokens}, ${BODY_NEAR_DISTANCE}))`,
  ];

  for (const phrase of expansions) {
    const phraseTokens = extractFtsTokens(phrase);
    if (phraseTokens.length === 0) {
      continue;
    }
    clauses.push(`("${phraseTokens.join(" ")}")`);
  }

  return clauses.join(" OR ");
}

/** The search vocabulary synced with the catalog, or null. */
export async function loadSearchVocab(db: SqliteAdapter): Promise<SearchVocab | null> {
  return resolveVocab(db);
}

async function resolveVocab(
  db: SqliteAdapter,
  vocab?: SearchVocab | null,
): Promise<SearchVocab | null> {
  if (vocab !== undefined) {
    return vocab;
  }
  const row = await db.getFirstAsync<{ value: string }>(
    "SELECT value FROM sync_meta WHERE key = ?",
    ["search_vocab_json"],
  );
  if (!row?.value) {
    return null;
  }
  try {
    return JSON.parse(row.value) as SearchVocab;
  } catch {
    return null;
  }
}

async function findMatchingPage(
  db: SqliteAdapter,
  slug: string,
  terms: string[],
  preferAllTerms: string[] = [],
): Promise<number | null> {
  if (terms.length === 0) {
    return null;
  }
  const pages = await db.getAllAsync<{ page_n: number; text: string }>(
    "SELECT page_n, text FROM record_pages WHERE slug = ? ORDER BY page_n ASC",
    [slug],
  );
  if (preferAllTerms.length >= 2) {
    for (const p of pages) {
      const lower = fold(p.text ?? "");
      if (preferAllTerms.every((term) => lower.includes(term))) {
        return p.page_n;
      }
    }
  }
  for (const p of pages) {
    const lower = fold(p.text ?? "");
    if (terms.some((term) => lower.includes(term))) {
      return p.page_n;
    }
  }
  return null;
}

interface RecordSearchRow {
  slug: string;
  title: string;
  agency: string;
  group_name: string;
  summary: string;
  citation: string;
  rank: number;
  snip: string;
}

interface MeetingSearchRow {
  jurisdiction: string;
  event_id: string;
  body: string;
  date: string;
  time: string;
  item_title: string;
  matter_file: string;
  rank: number;
  snip: string;
}

export interface SearchOptions {
  query: string;
  scope: "all" | "library" | "meetings";
  agency?: string;
  group?: string;
  jurisdiction?: string;
  limit?: number;
  vocab?: SearchVocab | null;
}

/**
 * Search offline Reading Room records (`records_fts`) and/or Legistar meetings
 * (`meetings_fts`) using SQLite FTS5 BM25 zone weights and civic synonym expansion.
 */
export async function searchAll(
  db: SqliteAdapter,
  opts: SearchOptions,
): Promise<SearchHit[]> {
  const rawQuery = (opts.query ?? "").trim();
  if (!rawQuery) {
    return [];
  }

  // A Spanish search also runs in English, the language of the records.
  const english = spanishToEnglishQuery(rawQuery);
  const queries = english ? [rawQuery, english] : [rawQuery];
  const tokenSets = queries.map(extractFtsTokens);
  const isMultiWord = tokenSets.some((t) => t.length >= 2);
  const vocab = await resolveVocab(db, opts.vocab);
  const expansions = expandCivicQuery(rawQuery, vocab);
  const anyOf = (build: typeof buildFtsMatchQuery) =>
    queries
      .map((q) => build(q, expansions))
      .filter(Boolean)
      .join(" OR ");
  const matchExpr = anyOf(buildFtsMatchQuery);
  if (!matchExpr) {
    return [];
  }
  const tightMatchExpr = isMultiWord ? anyOf(buildTightFtsMatchQuery) : matchExpr;

  const limit = Math.max(1, Math.min(opts.limit ?? 50, 200));
  const pageMatchTerms = Array.from(
    new Set([
      ...tokenSets.flat(),
      ...expansions.map(fold),
    ]),
  );

  const hits: SearchHit[] = [];

  const queryRecordRows = async (expr: string): Promise<RecordSearchRow[]> => {
    const whereParts = ["records_fts MATCH ?"];
    const params: unknown[] = [expr];

    if (opts.agency) {
      whereParts.push("r.agency = ?");
      params.push(opts.agency);
    }
    if (opts.group) {
      whereParts.push("r.group_name = ?");
      params.push(opts.group);
    }
    params.push(limit);

    return db.getAllAsync<RecordSearchRow>(
      `SELECT
        r.slug,
        r.title,
        r.agency,
        r.group_name,
        r.summary,
        r.citation,
        bm25(records_fts, 0.0, 10.0, 5.0, 4.0, 3.0, 2.0, 2.0, 1.0) AS rank,
        snippet(records_fts, -1, '[', ']', '...', 18) AS snip
      FROM records_fts
      JOIN records r ON r.slug = records_fts.slug
      WHERE ${whereParts.join(" AND ")}
      ORDER BY rank ASC
      LIMIT ?`,
      params,
    );
  };

  if (opts.scope === "all" || opts.scope === "library") {
    const tightRows = tightMatchExpr ? await queryRecordRows(tightMatchExpr) : [];
    const tightSlugs = new Set(tightRows.map((r) => r.slug));

    for (const row of tightRows) {
      const pageN = await findMatchingPage(
        db,
        row.slug,
        pageMatchTerms,
        isMultiWord ? tokenSets[tokenSets.length - 1] : [],
      );
      hits.push({
        kind: "record",
        key: row.slug,
        title: row.title,
        subtitle: [row.agency, row.group_name].filter(Boolean).join(" · "),
        snippet: row.snip || row.summary || row.citation || row.title,
        score: -Number(row.rank || 0),
        page_n: pageN,
        loose: false,
      });
    }

    if (isMultiWord) {
      const allRows = await queryRecordRows(matchExpr);
      for (const row of allRows) {
        if (tightSlugs.has(row.slug)) {
          continue;
        }
        const pageN = await findMatchingPage(db, row.slug, pageMatchTerms);
        hits.push({
          kind: "record",
          key: row.slug,
          title: row.title,
          subtitle: [row.agency, row.group_name].filter(Boolean).join(" · "),
          snippet: row.snip || row.summary || row.citation || row.title,
          score: -Number(row.rank || 0),
          page_n: pageN,
          loose: true,
        });
      }
    }
  }

  if (opts.scope === "all" || opts.scope === "meetings") {
    const whereParts = ["meetings_fts MATCH ?"];
    const params: unknown[] = [matchExpr];

    if (opts.jurisdiction) {
      whereParts.push("m.jurisdiction = ?");
      params.push(opts.jurisdiction);
    }
    params.push(limit * 3);

    const rows = await db.getAllAsync<MeetingSearchRow>(
      `SELECT
        m.jurisdiction,
        m.event_id,
        m.body,
        m.date,
        m.time,
        meetings_fts.item_title,
        meetings_fts.matter_file,
        bm25(meetings_fts, 0.0, 0.0, 4.0, 5.0, 3.0, 2.0, 1.0) AS rank,
        snippet(meetings_fts, -1, '[', ']', '...', 18) AS snip
      FROM meetings_fts
      JOIN meetings m
        ON m.jurisdiction = meetings_fts.jurisdiction
       AND m.event_id = meetings_fts.event_id
      WHERE ${whereParts.join(" AND ")}
      ORDER BY rank ASC
      LIMIT ?`,
      params,
    );

    const bestByMeeting = new Map<string, SearchHit>();
    for (const row of rows) {
      const dedupeKey = `${row.jurisdiction}:${row.event_id}`;
      const score = -Number(row.rank || 0);
      const existing = bestByMeeting.get(dedupeKey);
      if (!existing || score > existing.score) {
        bestByMeeting.set(dedupeKey, {
          kind: "meeting",
          key: row.event_id,
          jurisdiction: row.jurisdiction,
          title: row.body,
          subtitle: [row.jurisdiction, row.date, row.time]
            .filter(Boolean)
            .join(" · "),
          snippet: row.snip || row.item_title || row.body,
          score,
          page_n: null,
        });
      }
    }
    hits.push(...bestByMeeting.values());
  }

  hits.sort((a, b) => {
    const aLoose = a.loose ? 1 : 0;
    const bLoose = b.loose ? 1 : 0;
    if (aLoose !== bLoose) {
      return aLoose - bLoose;
    }
    return b.score - a.score || a.title.localeCompare(b.title);
  });
  return hits.slice(0, limit);
}
