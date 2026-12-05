/**
 * Table filter, sort and row citation, after the web engine's table module
 * (rr-reader-table.js: applyFilterAndSort, updateCitation). The first parsed
 * row is the header; data rows are numbered from 1 in file order, and that
 * number is what a citation names, whatever the sort.
 */
export const MAX_TABLE_BYTES = 5 * 1024 * 1024;
export const TABLE_TOO_LARGE = "This dataset is too large to preview inline. Use the download buttons.";

export interface TableRow {
  /** 1-based row number in the file (not counting the header). */
  n: number;
  cells: string[];
}

export type SortDir = "asc" | "desc" | "none";

export function toTable(rows: string[][]): { headers: string[]; rows: TableRow[] } {
  if (rows.length === 0) return { headers: ["(empty)"], rows: [] };
  return { headers: rows[0], rows: rows.slice(1).map((cells, i) => ({ n: i + 1, cells })) };
}

export function filterRows(rows: TableRow[], query: string): TableRow[] {
  const q = query.trim().toLowerCase();
  if (!q) return rows.slice();
  return rows.filter((r) => r.cells.some((c) => c.toLowerCase().includes(q)));
}

/** asc -> desc -> none, or asc on a new column (the web's header-click cycle). */
export function nextSort(current: { col: number; dir: SortDir }, col: number): { col: number; dir: SortDir } {
  if (current.col !== col) return { col, dir: "asc" };
  if (current.dir === "asc") return { col, dir: "desc" };
  return { col: -1, dir: "none" };
}

export function sortRows(rows: TableRow[], col: number, dir: SortDir): TableRow[] {
  const out = rows.slice();
  if (col < 0 || dir === "none") return out;
  const asc = dir === "asc";
  out.sort((a, b) => {
    const vA = (a.cells[col] || "").trim();
    const vB = (b.cells[col] || "").trim();
    const nA = parseFloat(vA);
    const nB = parseFloat(vB);
    if (!Number.isNaN(nA) && !Number.isNaN(nB) && String(nA) === vA && String(nB) === vB) return asc ? nA - nB : nB - nA;
    return asc ? vA.localeCompare(vB) : vB.localeCompare(vA);
  });
  return out;
}

export function rowCitation(title: string, headers: string[], row: TableRow, col: number | null): string {
  let ref = `${title}, Row ${row.n}`;
  if (col !== null && headers[col] && row.cells[col] !== undefined) ref += ` (${headers[col]}: ${row.cells[col].trim()})`;
  return ref;
}

/** What a screen reader hears for one cell: its column header and its row. */
export function cellLabel(headers: string[], row: TableRow, col: number): string {
  const value = (row.cells[col] ?? "").trim();
  return `${headers[col] || `Column ${col + 1}`}: ${value || "empty"}, row ${row.n}`;
}
