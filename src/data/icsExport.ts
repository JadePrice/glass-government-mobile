import type { StaticMeetingEvent } from "../types/contracts";
import { safeName, shareFile, writeExportText } from "./files";

const TZID = "America/Chicago";

export function escapeIcsText(s: string): string {
  return (s ?? "")
    .replace(/\\/g, "\\\\")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,")
    .replace(/\r?\n/g, "\\n");
}

function utf8ByteLength(ch: string): number {
  const code = ch.codePointAt(0) ?? 0;
  if (code <= 0x7f) return 1;
  if (code <= 0x7ff) return 2;
  if (code <= 0xffff) return 3;
  return 4;
}

/**
 * RFC 5545 line folding: wrap lines to at most 75 UTF-8 octets without
 * splitting multi-byte code points. Matches `scripts/legiskit/feed.py`.
 */
export function foldIcsLine(line: string): string {
  const parts: string[] = [];
  let current = "";
  let bytes = 0;

  for (const ch of line) {
    const w = utf8ByteLength(ch);
    if (bytes + w > 75 && current.length > 0) {
      parts.push(current);
      current = ` ${ch}`;
      bytes = 1 + w;
    } else {
      current += ch;
      bytes += w;
    }
  }
  parts.push(current);
  return parts.join("\r\n");
}

function parseStartWallClock(dateStr: string, timeStr: string): {
  kind: "timed" | "allday";
  value: string;
  endValue: string;
} | null {
  const dm = (dateStr ?? "").trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!dm) return null;
  const [, y, m, d] = dm;
  const ymd = `${y}${m}${d}`;

  const tm = (timeStr ?? "").trim().match(/^(\d{1,2}):(\d{2})\s*([AP])\.?M/i);
  if (!tm) {
    const dt = new Date(Date.UTC(Number(y), Number(m) - 1, Number(d)));
    dt.setUTCDate(dt.getUTCDate() + 1);
    const ey = dt.getUTCFullYear();
    const em = String(dt.getUTCMonth() + 1).padStart(2, "0");
    const ed = String(dt.getUTCDate()).padStart(2, "0");
    return { kind: "allday", value: ymd, endValue: `${ey}${em}${ed}` };
  }

  let hour = Number(tm[1]);
  const minute = Number(tm[2]);
  const mer = tm[3].toUpperCase();
  if (mer === "A" && hour === 12) hour = 0;
  if (mer === "P" && hour < 12) hour += 12;

  const hh = String(hour).padStart(2, "0");
  const mm = String(minute).padStart(2, "0");
  const endDt = new Date(Date.UTC(Number(y), Number(m) - 1, Number(d), hour, minute + 90));
  const eh = String(endDt.getUTCHours()).padStart(2, "0");
  const em = String(endDt.getUTCMinutes()).padStart(2, "0");
  const ey = endDt.getUTCFullYear();
  const emo = String(endDt.getUTCMonth() + 1).padStart(2, "0");
  const ed = String(endDt.getUTCDate()).padStart(2, "0");
  return {
    kind: "timed",
    value: `${ymd}T${hh}${mm}00`,
    endValue: `${ey}${emo}${ed}T${eh}${em}00`,
  };
}

function formatUtcStamp(now: Date): string {
  const y = now.getUTCFullYear();
  const m = String(now.getUTCMonth() + 1).padStart(2, "0");
  const d = String(now.getUTCDate()).padStart(2, "0");
  const hh = String(now.getUTCHours()).padStart(2, "0");
  const mm = String(now.getUTCMinutes()).padStart(2, "0");
  const ss = String(now.getUTCSeconds()).padStart(2, "0");
  return `${y}${m}${d}T${hh}${mm}${ss}Z`;
}

/**
 * Serialize one or more meetings into an RFC 5545 `.ics` calendar string.
 */
export function buildMeetingsIcs(
  events: StaticMeetingEvent[],
  opts?: { calendarName?: string; now?: Date },
): string {
  const stamp = formatUtcStamp(opts?.now ?? new Date());
  const calName = opts?.calendarName || "Glass Government Meetings";
  const lines: string[] = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Glass Government//Mobile App//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    foldIcsLine(`X-WR-CALNAME:${escapeIcsText(calName)}`),
    `X-WR-TIMEZONE:${TZID}`,
  ];

  for (const ev of events) {
    const start = parseStartWallClock(ev.date, ev.time);
    if (!start) continue;

    const uid = `gg-${safeName(ev.jurisdiction)}-${safeName(String(ev.event_id))}@glassgovernment.org`;
    const descParts: string[] = [];
    if (ev.agenda_status) descParts.push(`Agenda: ${ev.agenda_status}`);
    if (ev.agenda_url) descParts.push(`Agenda PDF: ${ev.agenda_url}`);
    if (ev.minutes_url) descParts.push(`Minutes: ${ev.minutes_url}`);
    if (ev.source_url) descParts.push(`Official Legistar record: ${ev.source_url}`);

    lines.push("BEGIN:VEVENT");
    lines.push(foldIcsLine(`UID:${uid}`));
    lines.push(`DTSTAMP:${stamp}`);
    if (start.kind === "allday") {
      lines.push(`DTSTART;VALUE=DATE:${start.value}`);
      lines.push(`DTEND;VALUE=DATE:${start.endValue}`);
    } else {
      lines.push(`DTSTART;TZID=${TZID}:${start.value}`);
      lines.push(`DTEND;TZID=${TZID}:${start.endValue}`);
    }
    lines.push(foldIcsLine(`SUMMARY:${escapeIcsText(ev.body || "Public Meeting")}`));
    if (descParts.length > 0) {
      lines.push(foldIcsLine(`DESCRIPTION:${escapeIcsText(descParts.join("\n"))}`));
    }
    const link = ev.source_url || ev.agenda_url || "";
    if (link) {
      lines.push(foldIcsLine(`URL:${link}`));
    }
    lines.push("END:VEVENT");
  }

  lines.push("END:VCALENDAR");
  return `${lines.join("\r\n")}\r\n`;
}

export async function shareMeetingsIcs(
  events: StaticMeetingEvent[],
  filename = "glass-government-meetings.ics",
  calendarName?: string,
): Promise<boolean> {
  const ics = buildMeetingsIcs(events, { calendarName });
  const uri = await writeExportText(filename, ics);
  return shareFile(uri, {
    mimeType: "text/calendar",
    title: calendarName || "Export meetings (.ics)",
  });
}
