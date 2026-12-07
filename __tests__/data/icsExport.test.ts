import { buildMeetingsIcs, escapeIcsText, foldIcsLine } from "../../src/data/icsExport";
import type { StaticMeetingEvent } from "../../src/types/contracts";

describe("icsExport", () => {
  it("escapes RFC 5545 delimiters and folds long lines at <= 75 UTF-8 octets", () => {
    expect(escapeIcsText("Committee; Review, Plan\\Draft\nLine 2")).toBe(
      "Committee\\; Review\\, Plan\\\\Draft\\nLine 2",
    );

    const longLine = `SUMMARY:${"A".repeat(120)}`;
    const folded = foldIcsLine(longLine);
    const parts = folded.split("\r\n");
    expect(parts.length).toBeGreaterThan(1);
    for (const part of parts) {
      expect(Buffer.byteLength(part, "utf8")).toBeLessThanOrEqual(75);
    }
    expect(parts[1].startsWith(" ")).toBe(true);
  });

  it("serializes timed meetings in America/Chicago and missing times as all-day events", () => {
    const events: StaticMeetingEvent[] = [
      {
        jurisdiction: "madison",
        event_id: "28492",
        body: "COMMON COUNCIL",
        date: "2026-12-08",
        time: "6:30 PM",
        agenda_status: "Approved",
        minutes_status: "Draft",
        agenda_url: "https://madison.legistar1.com/agenda.pdf",
        minutes_url: "",
        source_url: "https://madison.legistar.com/MeetingDetail.aspx?LEGID=28492",
        as_of: "2026-12-07T12:00:00Z",
        scheduled_only: false,
      },
      {
        jurisdiction: "dane",
        event_id: "999",
        body: "County Board",
        date: "2026-12-11",
        time: "",
        agenda_status: "Final",
        minutes_status: "",
        agenda_url: "",
        minutes_url: "",
        source_url: "",
        as_of: "2026-12-07T12:00:00Z",
        scheduled_only: true,
      },
    ];

    const ics = buildMeetingsIcs(events, {
      calendarName: "Madison Meetings",
      now: new Date("2026-12-07T16:00:00Z"),
    });
    expect(ics).toContain("BEGIN:VCALENDAR");
    expect(ics).toContain("DTSTAMP:20261207T160000Z");
    expect(ics).toContain("DTSTART;TZID=America/Chicago:20261208T183000");
    expect(ics).toContain("DTEND;TZID=America/Chicago:20261208T200000");
    expect(ics).toContain("DTSTART;VALUE=DATE:20261211");
    expect(ics).toContain("DTEND;VALUE=DATE:20261212");
    expect(ics).toContain("UID:gg-madison-28492@glassgovernment.org");
    expect(ics).toContain("END:VCALENDAR");
  });
});
