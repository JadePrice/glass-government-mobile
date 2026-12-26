import { latestRead, sourceReadMillis } from "../../src/data/asOf";

describe("when meetings were last checked", () => {
  it("does not count the time a calendar file was built", () => {
    expect(sourceReadMillis("20261226T142503Z")).toBe(0);
    expect(sourceReadMillis("2026-12-16T06:20:51+00:00")).toBeGreaterThan(0);
  });

  it("uses the latest real check among upcoming meetings", () => {
    const rows = [
      { date: "2026-12-01", as_of: "2026-12-25T00:00:00+00:00" },
      { date: "2026-12-29", as_of: "20261226T142503Z" },
      { date: "2026-12-29", as_of: "2026-12-06T18:20:00+00:00" },
      { date: "2027-01-11", as_of: "2026-12-16T06:20:51+00:00" },
    ];
    expect(latestRead(rows, "2026-12-26")).toBe("2026-12-16T06:20:51+00:00");
    expect(latestRead(rows.slice(0, 2), "2026-12-26")).toBeNull();
  });
});
