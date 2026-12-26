import type { SqliteAdapter } from "../../src/data/db";
import { fold } from "../../src/search/fold";

type Row = Record<string, unknown>;

interface TableSchema {
  name: string;
  columns: string[];
  /** NOT NULL columns without a DEFAULT: an INSERT that leaves one out must fail, as in SQLite. */
  required?: string[];
  isFts: boolean;
  unindexedColumns: Set<string>;
}

function normalizeSql(sql: string): string {
  return sql.replace(/\s+/g, " ").trim();
}

function splitTopLevelCommas(input: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let inSingle = false;
  let current = "";
  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (ch === "'" && input[i - 1] !== "\\") {
      inSingle = !inSingle;
    } else if (!inSingle) {
      if (ch === "(") depth++;
      else if (ch === ")") depth--;
      else if (ch === "," && depth === 0) {
        parts.push(current.trim());
        current = "";
        continue;
      }
    }
    current += ch;
  }
  if (current.trim()) {
    parts.push(current.trim());
  }
  return parts;
}

function splitSqlStatements(sql: string): string[] {
  const out: string[] = [];
  let inSingle = false;
  let current = "";
  for (let i = 0; i < sql.length; i++) {
    const ch = sql[i];
    if (ch === "'" && sql[i - 1] !== "\\") {
      inSingle = !inSingle;
    } else if (!inSingle && ch === ";") {
      if (current.trim()) {
        out.push(current.trim());
      }
      current = "";
      continue;
    }
    current += ch;
  }
  if (current.trim()) {
    out.push(current.trim());
  }
  return out;
}

function tokenizeText(text: string): string[] {
  // Like FTS5 unicode61: runs of letters and digits, without accents.
  return fold(text).match(/[\p{L}\p{N}]+/gu) ?? [];
}

function simpleStem(token: string): string {
  if (token.length <= 3) return token;
  if (token.endsWith("ies") && token.length > 4) {
    return token.slice(0, -3) + "y";
  }
  if (token.endsWith("ing") && token.length > 5) {
    return token.slice(0, -3);
  }
  if (token.endsWith("ed") && token.length > 4) {
    return token.slice(0, -2);
  }
  if (token.endsWith("s") && !token.endsWith("ss") && token.length > 3) {
    return token.slice(0, -1);
  }
  return token;
}

function tokensContainPhrase(haystackTokens: string[], phraseTokens: string[]): boolean {
  if (phraseTokens.length === 0) return false;
  const stemmedPhrase = phraseTokens.map(simpleStem);
  for (let i = 0; i <= haystackTokens.length - phraseTokens.length; i++) {
    let ok = true;
    for (let j = 0; j < phraseTokens.length; j++) {
      const h = haystackTokens[i + j];
      const p = phraseTokens[j];
      if (h !== p && simpleStem(h) !== stemmedPhrase[j]) {
        ok = false;
        break;
      }
    }
    if (ok) return true;
  }
  return false;
}

interface FtsClause {
  columns?: string[];
  terms: string[];
  nearDistance?: number;
}

function stripOuterParens(input: string): string {
  let s = input.trim();
  while (s.startsWith("(") && s.endsWith(")")) {
    let depth = 0;
    let inQuote = false;
    let wrapsWhole = true;
    for (let i = 0; i < s.length; i++) {
      const ch = s[i];
      if (ch === '"' && s[i - 1] !== "\\") {
        inQuote = !inQuote;
      } else if (!inQuote) {
        if (ch === "(") depth++;
        else if (ch === ")") {
          depth--;
          if (depth === 0 && i < s.length - 1) {
            wrapsWhole = false;
            break;
          }
        }
      }
    }
    if (!wrapsWhole || depth !== 0) break;
    s = s.slice(1, -1).trim();
  }
  return s;
}

function splitTopLevelOr(matchExpr: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let inQuote = false;
  let start = 0;
  for (let i = 0; i < matchExpr.length; i++) {
    const ch = matchExpr[i];
    if (ch === '"' && matchExpr[i - 1] !== "\\") {
      inQuote = !inQuote;
    } else if (!inQuote) {
      if (ch === "(") depth++;
      else if (ch === ")") depth--;
      else if (depth === 0 && /^\s+OR\s+/i.test(matchExpr.slice(i))) {
        const m = matchExpr.slice(i).match(/^\s+OR\s+/i)!;
        parts.push(matchExpr.slice(start, i).trim());
        i += m[0].length - 1;
        start = i + 1;
      }
    }
  }
  const tail = matchExpr.slice(start).trim();
  if (tail) parts.push(tail);
  return parts;
}

function parseFtsClauses(matchExpr: string): FtsClause[] {
  const orParts = splitTopLevelOr(matchExpr);
  const clauses: FtsClause[] = [];
  for (const part of orParts) {
    let body = stripOuterParens(part);
    if (!body) continue;

    let columns: string[] | undefined;
    const multiColMatch = body.match(/^\{([^}]+)\}\s*:\s*(.+)$/);
    const singleColMatch = !multiColMatch ? body.match(/^([a-z_][a-z0-9_]*)\s*:\s*(.+)$/i) : null;
    if (multiColMatch) {
      columns = multiColMatch[1].trim().split(/\s+/).filter(Boolean);
      body = stripOuterParens(multiColMatch[2]);
    } else if (singleColMatch) {
      columns = [singleColMatch[1].trim()];
      body = stripOuterParens(singleColMatch[2]);
    }

    const nearMatch = body.match(/^NEAR\((.+),\s*(\d+)\)$/i);
    if (nearMatch) {
      const nearTerms = (nearMatch[1].match(/"[^"]+"|\S+/g) ?? [])
        .map((t) => t.replace(/^["']+|["']+$/g, "").trim().toLowerCase())
        .filter(Boolean);
      if (nearTerms.length > 0) {
        clauses.push({ columns, terms: nearTerms, nearDistance: Number(nearMatch[2]) });
      }
      continue;
    }

    const andParts = body.split(/\s+AND\s+/i);
    const terms: string[] = [];
    for (const term of andParts) {
      const unquoted = term.trim().replace(/^["']+|["']+$/g, "").trim();
      if (unquoted) {
        terms.push(unquoted.toLowerCase());
      }
    }
    if (terms.length > 0) {
      clauses.push({ columns, terms });
    }
  }
  return clauses;
}

function tokensContainNear(
  haystackTokens: string[],
  terms: string[],
  maxGap: number,
): boolean {
  if (terms.length === 0) return false;
  if (terms.length === 1) {
    return tokensContainPhrase(haystackTokens, tokenizeText(terms[0]));
  }
  const positionsPerTerm: number[][] = terms.map((term) => {
    const stem = simpleStem(tokenizeText(term)[0] ?? "");
    const pos: number[] = [];
    if (!stem) return pos;
    for (let i = 0; i < haystackTokens.length; i++) {
      if (haystackTokens[i] === term || simpleStem(haystackTokens[i]) === stem) {
        pos.push(i);
      }
    }
    return pos;
  });
  if (positionsPerTerm.some((ps) => ps.length === 0)) return false;

  // For multi-term NEAR, check if any combination has span <= maxGap + terms.length - 1
  const maxSpan = maxGap + terms.length - 1;
  const check = (idx: number, minP: number, maxP: number): boolean => {
    if (idx === positionsPerTerm.length) {
      return maxP - minP <= maxSpan;
    }
    for (const p of positionsPerTerm[idx]) {
      const nextMin = idx === 0 ? p : Math.min(minP, p);
      const nextMax = idx === 0 ? p : Math.max(maxP, p);
      if (nextMax - nextMin <= maxSpan && check(idx + 1, nextMin, nextMax)) {
        return true;
      }
    }
    return false;
  };
  return check(0, 0, 0);
}

function buildSnippet(text: string, matchedTerms: string[]): string {
  if (!text) return "";
  for (const term of matchedTerms) {
    const firstWord = tokenizeText(term)[0];
    if (!firstWord) continue;
    const idx = text.toLowerCase().indexOf(firstWord);
    if (idx !== -1) {
      const start = Math.max(0, idx - 30);
      const end = Math.min(text.length, idx + term.length + 50);
      const prefix = start > 0 ? "..." : "";
      const suffix = end < text.length ? "..." : "";
      const slice = text.slice(start, end);
      const relIdx = idx - start;
      const matchLen = Math.min(slice.length - relIdx, term.length);
      return (
        prefix +
        slice.slice(0, relIdx) +
        "[" +
        slice.slice(relIdx, relIdx + matchLen) +
        "]" +
        slice.slice(relIdx + matchLen) +
        suffix
      );
    }
  }
  return text.slice(0, 80);
}

/**
 * Pure TypeScript in-memory SQLite + FTS5 adapter implementing `SqliteAdapter`
 * for unit tests without native SQLite bindings.
 */
export class InMemorySqliteAdapter implements SqliteAdapter {
  private schemas = new Map<string, TableSchema>();
  private tables = new Map<string, Row[]>();
  private txDepth = 0;

  async execAsync(sql: string): Promise<void> {
    const statements = splitSqlStatements(sql);
    for (const stmt of statements) {
      const norm = normalizeSql(stmt);
      const ftsMatch = norm.match(
        /^CREATE VIRTUAL TABLE (?:IF NOT EXISTS )?(\w+)\s+USING\s+fts5\((.+)\)$/i,
      );
      if (ftsMatch) {
        const name = ftsMatch[1];
        const parts = splitTopLevelCommas(ftsMatch[2]);
        const columns: string[] = [];
        const unindexed = new Set<string>();
        for (const p of parts) {
          if (/^tokenize\s*=/i.test(p)) continue;
          const tokens = p.trim().split(/\s+/);
          const col = tokens[0];
          columns.push(col);
          if (tokens.some((t) => t.toUpperCase() === "UNINDEXED")) {
            unindexed.add(col);
          }
        }
        this.schemas.set(name, {
          name,
          columns,
          isFts: true,
          unindexedColumns: unindexed,
        });
        if (!this.tables.has(name)) {
          this.tables.set(name, []);
        }
        continue;
      }

      const alterMatch = norm.match(
        /^ALTER TABLE (\w+) ADD COLUMN (\w+)\b/i,
      );
      if (alterMatch) {
        const schema = this.schemas.get(alterMatch[1]);
        if (!schema) throw new Error(`No such table: ${alterMatch[1]}`);
        if (schema.columns.includes(alterMatch[2])) {
          throw new Error(`duplicate column name: ${alterMatch[2]}`);
        }
        schema.columns.push(alterMatch[2]);
        continue;
      }

      const tblMatch = norm.match(
        /^CREATE TABLE (?:IF NOT EXISTS )?(\w+)\s*\((.+)\)$/i,
      );
      if (tblMatch) {
        const name = tblMatch[1];
        const parts = splitTopLevelCommas(tblMatch[2]);
        const columns: string[] = [];
        const required: string[] = [];
        for (const p of parts) {
          if (/^(PRIMARY KEY|UNIQUE|FOREIGN KEY|CHECK|CONSTRAINT)\b/i.test(p)) {
            continue;
          }
          const col = p.trim().split(/\s+/)[0];
          columns.push(col);
          if (/\bNOT NULL\b/i.test(p) && !/\bDEFAULT\b/i.test(p)) required.push(col);
        }
        this.schemas.set(name, {
          name,
          columns,
          required,
          isFts: false,
          unindexedColumns: new Set(),
        });
        if (!this.tables.has(name)) {
          this.tables.set(name, []);
        }
      }
    }
  }

  async withTransactionAsync<T>(fn: () => Promise<T>): Promise<T> {
    if (this.txDepth > 0) {
      this.txDepth++;
      try {
        return await fn();
      } finally {
        this.txDepth--;
      }
    }

    const snapshot = new Map<string, Row[]>();
    for (const [k, rows] of this.tables.entries()) {
      snapshot.set(
        k,
        rows.map((r) => ({ ...r })),
      );
    }
    this.txDepth++;
    try {
      const res = await fn();
      this.txDepth--;
      return res;
    } catch (err) {
      this.txDepth--;
      this.tables = snapshot;
      throw err;
    }
  }

  async runAsync(
    sql: string,
    params: unknown[] = [],
  ): Promise<{ changes?: number }> {
    const norm = normalizeSql(sql);

    if (/^DELETE FROM /i.test(norm)) {
      return this.execDelete(norm, params);
    }
    if (/^INSERT /i.test(norm)) {
      return this.execInsert(norm, params);
    }
    if (/^UPDATE /i.test(norm)) {
      return this.execUpdate(norm, params);
    }

    throw new Error(`InMemorySqliteAdapter unsupported runAsync SQL: ${norm}`);
  }

  async getAllAsync<T>(sql: string, params: unknown[] = []): Promise<T[]> {
    const norm = normalizeSql(sql);

    const pragma = norm.match(/^PRAGMA table_info\((\w+)\)$/i);
    if (pragma) {
      const schema = this.schemas.get(pragma[1]);
      return (schema ? schema.columns.map((name) => ({ name })) : []) as unknown as T[];
    }

    if (/FROM records_fts\b/i.test(norm)) {
      return this.execRecordsFtsSearch(norm, params) as unknown as T[];
    }
    if (/FROM meetings_fts\b/i.test(norm)) {
      return this.execMeetingsFtsSearch(norm, params) as unknown as T[];
    }

    const countMatch = norm.match(
      /^SELECT COUNT\(\*\) AS (\w+) FROM (\w+)(?: WHERE (.+))?$/i,
    );
    if (countMatch) {
      const alias = countMatch[1];
      const tableName = countMatch[2];
      const rows = this.getTableRows(tableName);
      const filtered = countMatch[3]
        ? this.filterRows(rows, countMatch[3], params).rows
        : rows;
      return [{ [alias]: filtered.length } as unknown as T];
    }

    const selMatch = norm.match(
      /^SELECT (.+?) FROM (\w+)(?: WHERE (.+?))?(?: ORDER BY (.+?))?(?: LIMIT (\?|\d+))?$/i,
    );
    if (!selMatch) {
      throw new Error(
        `InMemorySqliteAdapter unsupported SELECT SQL: ${norm}`,
      );
    }

    const selectColsRaw = selMatch[1].trim();
    const tableName = selMatch[2];
    const whereClause = selMatch[3];
    const orderClause = selMatch[4];
    const limitToken = selMatch[5];

    let rows = [...this.getTableRows(tableName)];
    let paramIdx = 0;

    if (whereClause) {
      const res = this.filterRows(rows, whereClause, params);
      rows = res.rows;
      paramIdx = res.usedParams;
    }

    if (orderClause) {
      rows = this.sortRows(rows, orderClause);
    }

    if (limitToken) {
      const limitVal =
        limitToken === "?" ? Number(params[paramIdx++]) : Number(limitToken);
      rows = rows.slice(0, Math.max(0, limitVal));
    }

    if (selectColsRaw === "*") {
      return rows.map((r) => ({ ...r })) as unknown as T[];
    }

    const cols = splitTopLevelCommas(selectColsRaw).map((c) => c.trim());
    return rows.map((r) => {
      const out: Row = {};
      for (const c of cols) {
        const aliasMatch = c.match(/^(.+?)\s+AS\s+(\w+)$/i);
        const colName = aliasMatch ? aliasMatch[1].trim() : c;
        const outKey = aliasMatch ? aliasMatch[2].trim() : c;
        out[outKey] = r[colName] ?? null;
      }
      return out as unknown as T;
    });
  }

  async getFirstAsync<T>(
    sql: string,
    params: unknown[] = [],
  ): Promise<T | null> {
    const all = await this.getAllAsync<T>(sql, params);
    return all[0] ?? null;
  }

  /** Test-only: copy of a table's raw rows (FTS tables included, no MATCH needed). */
  rowsOf(name: string): Row[] {
    return this.getTableRows(name).map((r) => ({ ...r }));
  }

  private getTableRows(name: string): Row[] {
    const rows = this.tables.get(name);
    if (!rows) {
      throw new Error(`No such table: ${name}`);
    }
    return rows;
  }

  private execInsert(
    norm: string,
    params: unknown[],
  ): { changes: number } {
    const m = norm.match(
      /^INSERT INTO (\w+)\s*\(([^)]+)\)\s*VALUES\s*\(([^)]+)\)(?:\s+ON CONFLICT\(([^)]+)\)\s+DO UPDATE SET\s+(.+))?$/i,
    );
    if (!m) {
      throw new Error(`InMemorySqliteAdapter unsupported INSERT: ${norm}`);
    }
    const tableName = m[1];
    const cols = m[2].split(",").map((c) => c.trim());
    const valTokens = splitTopLevelCommas(m[3]);
    const conflictCols = m[4]
      ? m[4].split(",").map((c) => c.trim())
      : null;
    const updateSetClause = m[5];

    let paramIdx = 0;
    const newRow: Row = {};
    for (let i = 0; i < cols.length; i++) {
      const tok = valTokens[i].trim();
      if (tok === "?") {
        newRow[cols[i]] = params[paramIdx++] ?? null;
      } else if (/^NULL$/i.test(tok)) {
        newRow[cols[i]] = null;
      } else if (/^'(.*)'$/.test(tok)) {
        newRow[cols[i]] = tok.slice(1, -1);
      } else if (/^-?\d+$/.test(tok)) {
        newRow[cols[i]] = Number(tok);
      } else {
        newRow[cols[i]] = tok;
      }
    }

    for (const col of this.schemas.get(tableName)?.required ?? []) {
      if (newRow[col] === null || newRow[col] === undefined) {
        throw new Error(`NOT NULL constraint failed: ${tableName}.${col}`);
      }
    }

    const rows = this.getTableRows(tableName);
    if (conflictCols && updateSetClause) {
      const existingIdx = rows.findIndex((r) =>
        conflictCols.every((c) => r[c] === newRow[c]),
      );
      if (existingIdx !== -1) {
        const target = { ...rows[existingIdx] };
        const assignments = splitTopLevelCommas(updateSetClause);
        for (const assign of assignments) {
          const [lhs, rhs] = assign.split("=").map((s) => s.trim());
          const exclMatch = rhs.match(/^excluded\.(\w+)$/i);
          if (exclMatch) {
            target[lhs] = newRow[exclMatch[1]];
          } else if (rhs === "?") {
            target[lhs] = params[paramIdx++];
          }
        }
        rows[existingIdx] = target;
        return { changes: 1 };
      }
    }

    rows.push(newRow);
    return { changes: 1 };
  }

  private execUpdate(
    norm: string,
    params: unknown[],
  ): { changes: number } {
    const m = norm.match(
      /^UPDATE (\w+) SET (.+?)(?: WHERE (.+))?$/i,
    );
    if (!m) {
      throw new Error(`InMemorySqliteAdapter unsupported UPDATE: ${norm}`);
    }
    const tableName = m[1];
    const setParts = splitTopLevelCommas(m[2]);
    const whereClause = m[3];
    const rows = this.getTableRows(tableName);

    let paramIdx = 0;
    const updates: Array<{ col: string; value: unknown }> = [];
    for (const part of setParts) {
      const eqIdx = part.indexOf("=");
      const col = part.slice(0, eqIdx).trim();
      const rhs = part.slice(eqIdx + 1).trim();
      if (rhs === "?") {
        updates.push({ col, value: params[paramIdx++] ?? null });
      } else if (/^NULL$/i.test(rhs)) {
        updates.push({ col, value: null });
      } else if (/^'(.*)'$/.test(rhs)) {
        updates.push({ col, value: rhs.slice(1, -1) });
      } else if (/^-?\d+$/.test(rhs)) {
        updates.push({ col, value: Number(rhs) });
      } else {
        updates.push({ col, value: rhs });
      }
    }

    const whereParams = params.slice(paramIdx);
    const targets = whereClause
      ? new Set(this.filterRows(rows, whereClause, whereParams).rows)
      : new Set(rows);

    let changes = 0;
    for (const r of rows) {
      if (targets.has(r)) {
        for (const u of updates) {
          r[u.col] = u.value;
        }
        changes++;
      }
    }
    return { changes };
  }

  private execDelete(
    norm: string,
    params: unknown[],
  ): { changes: number } {
    const m = norm.match(/^DELETE FROM (\w+)(?: WHERE (.+))?$/i);
    if (!m) {
      throw new Error(`InMemorySqliteAdapter unsupported DELETE: ${norm}`);
    }
    const tableName = m[1];
    const whereClause = m[2];
    const rows = this.getTableRows(tableName);

    if (!whereClause) {
      const count = rows.length;
      this.tables.set(tableName, []);
      return { changes: count };
    }

    const toDelete = new Set(this.filterRows(rows, whereClause, params).rows);
    const kept = rows.filter((r) => !toDelete.has(r));
    this.tables.set(tableName, kept);
    return { changes: rows.length - kept.length };
  }

  private filterRows(
    rows: Row[],
    whereClause: string,
    params: unknown[],
  ): { rows: Row[]; usedParams: number } {
    const conditions = whereClause.split(/\s+AND\s+/i);
    let paramIdx = 0;
    const predicates: Array<(row: Row) => boolean> = [];

    for (const condRaw of conditions) {
      const cond = condRaw.trim();

      const coalesceMatch = cond.match(
        /^COALESCE\(([^,]+),\s*([^)]+)\)\s*=\s*COALESCE\(\?,\s*([^)]+)\)$/i,
      );
      if (coalesceMatch) {
        const col = coalesceMatch[1].trim();
        const defLeft = this.parseLiteral(coalesceMatch[2].trim());
        const defRight = this.parseLiteral(coalesceMatch[3].trim());
        const val = params[paramIdx++];
        const rhsVal = val ?? defRight;
        predicates.push((r) => (r[col] ?? defLeft) === rhsVal);
        continue;
      }

      const lowerMatch = cond.match(/^LOWER\((\w+)\)\s*=\s*LOWER\(\?\)$/i);
      if (lowerMatch) {
        const col = lowerMatch[1];
        const expected = String(params[paramIdx++] ?? "").toLowerCase();
        predicates.push(
          (r) => String(r[col] ?? "").toLowerCase() === expected,
        );
        continue;
      }

      const eqParamMatch = cond.match(/^(?:\w+\.)?(\w+)\s*=\s*\?$/i);
      if (eqParamMatch) {
        const col = eqParamMatch[1];
        const expected = params[paramIdx++];
        predicates.push((r) => r[col] === expected);
        continue;
      }

      const eqLitMatch = cond.match(/^(?:\w+\.)?(\w+)\s*=\s*'([^']*)'$/i);
      if (eqLitMatch) {
        const col = eqLitMatch[1];
        const expected = eqLitMatch[2];
        predicates.push((r) => r[col] === expected);
        continue;
      }

      const isNullMatch = cond.match(/^(?:\w+\.)?(\w+)\s+IS\s+NULL$/i);
      if (isNullMatch) {
        const col = isNullMatch[1];
        predicates.push((r) => r[col] === null || r[col] === undefined);
        continue;
      }

      throw new Error(
        `InMemorySqliteAdapter unsupported WHERE condition: ${cond}`,
      );
    }

    return {
      rows: rows.filter((r) => predicates.every((fn) => fn(r))),
      usedParams: paramIdx,
    };
  }

  private parseLiteral(tok: string): unknown {
    if (/^'(.*)'$/.test(tok)) return tok.slice(1, -1);
    if (/^-?\d+$/.test(tok)) return Number(tok);
    if (/^NULL$/i.test(tok)) return null;
    return tok;
  }

  private sortRows(rows: Row[], orderClause: string): Row[] {
    const parts = splitTopLevelCommas(orderClause).map((p) => p.trim());
    return [...rows].sort((a, b) => {
      for (const part of parts) {
        const dirMatch = part.match(/^(.+?)\s+(ASC|DESC)$/i);
        const expr = dirMatch ? dirMatch[1].trim() : part;
        const dir = dirMatch && dirMatch[2].toUpperCase() === "DESC" ? -1 : 1;

        const coalMatch = expr.match(/^COALESCE\((\w+),\s*([^)]+)\)$/i);
        let valA: unknown;
        let valB: unknown;
        if (coalMatch) {
          const col = coalMatch[1];
          const def = this.parseLiteral(coalMatch[2].trim());
          valA = a[col] ?? def;
          valB = b[col] ?? def;
        } else {
          valA = a[expr];
          valB = b[expr];
        }

        if (valA === valB) continue;
        if (valA == null) return -1 * dir;
        if (valB == null) return 1 * dir;
        if (typeof valA === "number" && typeof valB === "number") {
          return (valA - valB) * dir;
        }
        return String(valA).localeCompare(String(valB)) * dir;
      }
      return 0;
    });
  }

  private scoreFtsRow(
    row: Row,
    schema: TableSchema,
    clauses: FtsClause[],
    weights: number[],
  ): { score: number; snippet: string } | null {
    const indexedCols = schema.columns;
    const colTokens = indexedCols.map((col) =>
      schema.unindexedColumns.has(col)
        ? []
        : tokenizeText(String(row[col] ?? "")),
    );

    let totalScore = 0;
    let bestColIdx = -1;
    let bestColScore = -1;
    const matchedTerms: string[] = [];

    for (const clause of clauses) {
      const allowedIndices: number[] = [];
      for (let c = 0; c < indexedCols.length; c++) {
        if (schema.unindexedColumns.has(indexedCols[c])) continue;
        if (clause.columns && !clause.columns.includes(indexedCols[c])) continue;
        allowedIndices.push(c);
      }
      if (allowedIndices.length === 0) continue;

      if (clause.nearDistance !== undefined) {
        let nearMatched = false;
        for (const c of allowedIndices) {
          if (tokensContainNear(colTokens[c], clause.terms, clause.nearDistance)) {
            nearMatched = true;
            const w = weights[c] ?? 1.0;
            totalScore += w * clause.terms.length;
            if (w > bestColScore) {
              bestColScore = w;
              bestColIdx = c;
            }
          }
        }
        if (nearMatched) {
          matchedTerms.push(...clause.terms);
        }
        continue;
      }

      const allowedTokens = allowedIndices.flatMap((c) => colTokens[c]);
      const allTermsPresent = clause.terms.every((term) => {
        const phraseTokens = tokenizeText(term);
        return tokensContainPhrase(allowedTokens, phraseTokens);
      });
      if (!allTermsPresent) {
        continue;
      }

      for (const term of clause.terms) {
        matchedTerms.push(term);
        const phraseTokens = tokenizeText(term);
        for (const c of allowedIndices) {
          if (tokensContainPhrase(colTokens[c], phraseTokens)) {
            const w = weights[c] ?? 1.0;
            totalScore += w;
            if (w > bestColScore) {
              bestColScore = w;
              bestColIdx = c;
            }
          }
        }
      }
    }

    if (totalScore <= 0) {
      return null;
    }

    const bestText =
      bestColIdx >= 0 ? String(row[indexedCols[bestColIdx]] ?? "") : "";
    return {
      score: totalScore,
      snippet: buildSnippet(bestText, matchedTerms),
    };
  }

  private execRecordsFtsSearch(norm: string, params: unknown[]): Row[] {
    const ftsSchema = this.schemas.get("records_fts");
    if (!ftsSchema) throw new Error("Missing records_fts schema");

    const bmMatch = norm.match(/bm25\(records_fts,\s*([^)]+)\)/i);
    const weights = bmMatch
      ? bmMatch[1].split(",").map((w) => Number(w.trim()))
      : [0, 10, 5, 4, 3, 2, 2, 1];

    const matchExpr = String(params[0] ?? "");
    const clauses = parseFtsClauses(matchExpr);
    if (clauses.length === 0) return [];

    let pIdx = 1;
    let agencyFilter: string | undefined;
    let groupFilter: string | undefined;
    if (/r\.agency\s*=\s*\?/i.test(norm)) {
      agencyFilter = String(params[pIdx++] ?? "");
    }
    if (/r\.group_name\s*=\s*\?/i.test(norm)) {
      groupFilter = String(params[pIdx++] ?? "");
    }
    const limit = /LIMIT\s+\?/i.test(norm) ? Number(params[pIdx++]) : 50;

    const recordRows = this.getTableRows("records");
    const recMap = new Map(recordRows.map((r) => [String(r.slug), r]));
    const ftsRows = this.getTableRows("records_fts");

    const hits: Row[] = [];
    for (const ftsRow of ftsRows) {
      const rec = recMap.get(String(ftsRow.slug));
      if (!rec) continue;
      if (agencyFilter !== undefined && rec.agency !== agencyFilter) continue;
      if (groupFilter !== undefined && rec.group_name !== groupFilter) continue;

      const scored = this.scoreFtsRow(ftsRow, ftsSchema, clauses, weights);
      if (!scored) continue;

      hits.push({
        slug: rec.slug,
        title: rec.title,
        agency: rec.agency,
        group_name: rec.group_name,
        summary: rec.summary,
        citation: rec.citation,
        rank: -scored.score,
        snip: scored.snippet,
      });
    }

    hits.sort((a, b) => Number(a.rank) - Number(b.rank));
    return hits.slice(0, Math.max(0, limit));
  }

  private execMeetingsFtsSearch(norm: string, params: unknown[]): Row[] {
    const ftsSchema = this.schemas.get("meetings_fts");
    if (!ftsSchema) throw new Error("Missing meetings_fts schema");

    const bmMatch = norm.match(/bm25\(meetings_fts,\s*([^)]+)\)/i);
    const weights = bmMatch
      ? bmMatch[1].split(",").map((w) => Number(w.trim()))
      : [0, 0, 4, 5, 3, 2, 1];

    const matchExpr = String(params[0] ?? "");
    const clauses = parseFtsClauses(matchExpr);
    if (clauses.length === 0) return [];

    let pIdx = 1;
    let jurFilter: string | undefined;
    if (/m\.jurisdiction\s*=\s*\?/i.test(norm)) {
      jurFilter = String(params[pIdx++] ?? "");
    }
    const limit = /LIMIT\s+\?/i.test(norm) ? Number(params[pIdx++]) : 150;

    const meetingRows = this.getTableRows("meetings");
    const meetingMap = new Map(
      meetingRows.map((m) => [`${m.jurisdiction}:${m.event_id}`, m]),
    );
    const ftsRows = this.getTableRows("meetings_fts");

    const hits: Row[] = [];
    for (const ftsRow of ftsRows) {
      const key = `${ftsRow.jurisdiction}:${ftsRow.event_id}`;
      const meeting = meetingMap.get(key);
      if (!meeting) continue;
      if (jurFilter !== undefined && meeting.jurisdiction !== jurFilter) {
        continue;
      }

      const scored = this.scoreFtsRow(ftsRow, ftsSchema, clauses, weights);
      if (!scored) continue;

      hits.push({
        jurisdiction: meeting.jurisdiction,
        event_id: meeting.event_id,
        body: meeting.body,
        date: meeting.date,
        time: meeting.time,
        item_title: ftsRow.item_title,
        matter_file: ftsRow.matter_file,
        rank: -scored.score,
        snip: scored.snippet,
      });
    }

    hits.sort((a, b) => Number(a.rank) - Number(b.rank));
    return hits.slice(0, Math.max(0, limit));
  }
}
