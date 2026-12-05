/**
 * CSV/TSV parsing (RFC 4180 quoting), ported from the web engine's table
 * module (`parseDelimited` in rr-reader-table.js). Checked against the
 * engine's own output in fixtures/reader-vectors.golden.json.
 *
 * With no delimiter given, the first line decides: tab if it splits into
 * more fields on tabs than on commas, else comma.
 */
export type Delimiter = "," | "\t";

export interface ParsedTable {
  rows: string[][];
  delimiter: string;
}

export function parseDelimited(text: string, delimiter?: string | null): ParsedTable {
  const rows: string[][] = [];
  let curRow: string[] = [];
  let curField = "";
  let inQuotes = false;
  let i = 0;
  const len = text.length;

  let delim = delimiter || "";
  if (!delim) {
    const firstLine = text.split("\n")[0] || "";
    delim =
      firstLine.indexOf("\t") >= 0 && firstLine.split("\t").length > firstLine.split(",").length ? "\t" : ",";
  }

  while (i < len) {
    const ch = text.charAt(i);
    if (inQuotes) {
      if (ch === '"') {
        if (i + 1 < len && text.charAt(i + 1) === '"') {
          curField += '"';
          i += 2;
        } else {
          inQuotes = false;
          i++;
        }
      } else {
        curField += ch;
        i++;
      }
      continue;
    }
    if (ch === '"') {
      inQuotes = true;
      i++;
    } else if (ch === delim) {
      curRow.push(curField);
      curField = "";
      i++;
    } else if (ch === "\r" || ch === "\n") {
      if (ch === "\r" && i + 1 < len && text.charAt(i + 1) === "\n") i++;
      curRow.push(curField);
      rows.push(curRow);
      curRow = [];
      curField = "";
      i++;
    } else {
      curField += ch;
      i++;
    }
  }
  if (curField.length > 0 || curRow.length > 0) {
    curRow.push(curField);
    rows.push(curRow);
  }
  if (rows.length > 1 && rows[rows.length - 1].length === 1 && rows[rows.length - 1][0] === "") {
    rows.pop();
  }
  return { rows, delimiter: delim };
}
