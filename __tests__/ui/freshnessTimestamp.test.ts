import { formatTimestamp } from "../../src/components/FreshnessLine";
import { asOfMillis } from "../../src/data/legisSync";

describe("FreshnessLine timestamps", () => {
  it("formats ICS DTSTAMP values instead of showing them raw", () => {
    const out = formatTimestamp("20261204T120000Z");
    expect(out).not.toBe("20261204T120000Z");
    expect(out).toMatch(/2026/);
    expect(out).toBe(formatTimestamp("2026-12-04T12:00:00Z"));
  });

  it("keeps unreadable values and says when there is none", () => {
    expect(formatTimestamp("soon")).toBe("soon");
    expect(formatTimestamp("  ")).toBe("Timestamp unavailable");
  });

  it("asOfMillis reads ISO and ICS basic stamps alike", () => {
    expect(asOfMillis("20261204T120000Z")).toBe(Date.UTC(2026, 11, 4, 12));
    expect(asOfMillis("2026-12-04T12:00:00+00:00")).toBe(Date.UTC(2026, 11, 4, 12));
    expect(asOfMillis("")).toBe(0);
    expect(asOfMillis("garbage")).toBe(0);
  });
});
