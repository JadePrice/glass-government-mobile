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

/**
 * When a stored meeting was last read at its source; 0 if unknown. A bare calendar
 * stamp ("20261226T142503Z") says when the calendar file was built, not when anyone
 * checked the meeting, so it counts as unknown.
 */
export function sourceReadMillis(value: string | null | undefined): number {
  const raw = (value ?? "").trim();
  return /^\d{8}(T\d{6}Z?)?$/.test(raw) ? 0 : asOfMillis(raw);
}

/** Today on this device, as YYYY-MM-DD. */
export function localToday(now = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

/** The latest known read among the meetings from `today` (YYYY-MM-DD) on; null if none is known. */
export function latestRead(
  rows: { date: string; as_of: string }[],
  today = localToday(),
): string | null {
  let best: string | null = null;
  for (const row of rows) {
    if ((row.date ?? "").slice(0, 10) < today) continue;
    if (sourceReadMillis(row.as_of) > sourceReadMillis(best)) best = row.as_of;
  }
  return best;
}
