/**
 * Two-page spread pairing, ported from the web engine's PDF module
 * (`spreadPagesFor` in rr-reader-pdf.js). Checked against the engine's own
 * output in fixtures/reader-vectors.golden.json.
 *
 * "record" (default): (1,2)(3,4)…; an odd last page sits left, right empty.
 * "book": page 1 alone on the right, then (2,3)(4,5)…
 * Returns [left, right]; null is an empty half.
 */
export type SpreadPairing = "record" | "book";

/** The engine shows spreads only at this width (CSS px / dp) or wider. */
export const SPREAD_MIN_WIDTH = 760;

export function spreadPagesFor(n: number, total: number, pairing: SpreadPairing = "record"): [number | null, number | null] {
  if (pairing === "record") {
    const first = 2 * Math.floor((n - 1) / 2) + 1;
    return [first, first + 1 <= total ? first + 1 : null];
  }
  if (n <= 1) return [null, 1];
  const k = Math.floor(n / 2);
  const left = 2 * k;
  const right = 2 * k + 1;
  return [left, right <= total ? right : null];
}
