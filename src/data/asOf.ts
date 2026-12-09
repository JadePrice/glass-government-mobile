/** Parse an `as_of` stamp (ISO 8601 or ICS basic `YYYYMMDDTHHMMSSZ`); 0 if unknown. */
export function asOfMillis(value: string | null | undefined): number {
  const raw = (value ?? "").trim();
  if (!raw) return 0;
  const parsed = Date.parse(raw);
  if (!Number.isNaN(parsed)) return parsed;
  const m = raw.match(/^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?(Z)?)?$/);
  if (!m) return 0;
  const [, y, mo, d, h = "00", mi = "00", sec = "00"] = m;
  const ms = Date.parse(`${y}-${mo}-${d}T${h}:${mi}:${sec}Z`);
  return Number.isNaN(ms) ? 0 : ms;
}
