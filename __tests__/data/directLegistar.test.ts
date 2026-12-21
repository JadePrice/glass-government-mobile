import {
  assertAllowedDirectLegistarUrl,
  assertAllowedFetchUrl,
} from "../../src/data/allowlist";
import {
  DIRECT_LEGISTAR_KEY,
  fetchDirectLegistarUpcoming,
  isDirectLegistarEnabled,
  setDirectLegistarEnabled,
} from "../../src/data/legisSync";

function fakeDb() {
  const rows = new Map<string, string>();
  return {
    rows,
    getFirstAsync: async (_sql: string, [key]: string[]) =>
      rows.has(key) ? { value: rows.get(key)! } : null,
    runAsync: async (_sql: string, [key, value]: string[]) => {
      rows.set(key, value);
    },
  };
}

describe("assertAllowedDirectLegistarUrl", () => {
  it("accepts https://webapi.legistar.com/v1/... URLs", () => {
    const parsed = assertAllowedDirectLegistarUrl(
      "https://webapi.legistar.com/v1/madison/Events?$top=25",
    );
    expect(parsed.hostname).toBe("webapi.legistar.com");
    expect(parsed.pathname).toBe("/v1/madison/Events");
  });

  it("rejects non-v1 paths, other hosts, non-HTTPS, ports, credentials, and empty/malformed URLs", () => {
    expect(() => assertAllowedDirectLegistarUrl("")).toThrow();
    expect(() => assertAllowedDirectLegistarUrl("not a url")).toThrow();
    expect(() =>
      assertAllowedDirectLegistarUrl("http://webapi.legistar.com/v1/madison/Events"),
    ).toThrow();
    expect(() =>
      assertAllowedDirectLegistarUrl("https://webapi.legistar.com/v2/madison/Events"),
    ).toThrow();
    expect(() =>
      assertAllowedDirectLegistarUrl("https://webapi.legistar.com/v1/"),
    ).toThrow();
    expect(() =>
      assertAllowedDirectLegistarUrl("https://madison.legistar.com/v1/madison/Events"),
    ).toThrow();
    expect(() =>
      assertAllowedDirectLegistarUrl("https://glassgovernment.org/v1/madison/Events"),
    ).toThrow();
    expect(() =>
      assertAllowedDirectLegistarUrl("https://user:pass@webapi.legistar.com/v1/madison/Events"),
    ).toThrow();
    expect(() =>
      assertAllowedDirectLegistarUrl("https://webapi.legistar.com:8443/v1/madison/Events"),
    ).toThrow();
  });

  it("leaves assertAllowedFetchUrl strictly limited to glassgovernment.org and legis.glassgovernment.org", () => {
    expect(() =>
      assertAllowedFetchUrl("https://webapi.legistar.com/v1/madison/Events"),
    ).toThrow();
    expect(
      assertAllowedFetchUrl("https://legis.glassgovernment.org/legiskit/api/upcoming").hostname,
    ).toBe("legis.glassgovernment.org");
  });
});

describe("direct Legistar preference helpers", () => {
  it("defaults to false and round-trips through sync_meta", async () => {
    const db = fakeDb();
    expect(await isDirectLegistarEnabled(db as never)).toBe(false);

    await setDirectLegistarEnabled(db as never, true);
    expect(db.rows.get(DIRECT_LEGISTAR_KEY)).toBe("true");
    expect(await isDirectLegistarEnabled(db as never)).toBe(true);

    await setDirectLegistarEnabled(db as never, false);
    expect(db.rows.get(DIRECT_LEGISTAR_KEY)).toBe("false");
    expect(await isDirectLegistarEnabled(db as never)).toBe(false);
  });
});

describe("fetchDirectLegistarUpcoming", () => {
  it("fetches from webapi.legistar.com/v1/.../Events?$top=25 and maps rows to StaticMeetingEvent[]", async () => {
    const calls: string[] = [];
    const mockFetch = async (input: RequestInfo | URL) => {
      calls.push(String(input));
      return {
        ok: true,
        status: 200,
        json: async () => [
          {
            EventId: 12345,
            EventBodyName: "Common Council",
            EventDate: "2026-12-22T00:00:00",
            EventTime: "6:30 PM",
            EventAgendaStatusName: "Final",
            EventInSiteURL: "https://madison.legistar.com/MeetingDetail.aspx?ID=12345",
          },
          {
            EventId: 12346,
            EventBodyName: "",
            EventDate: "2026-12-23",
            EventTime: null,
            EventAgendaStatusName: null,
            EventInSiteURL: "https://evil.example.com/phish",
          },
          {
            EventBodyName: "Missing Id",
          },
        ],
      } as unknown as Response;
    };

    const events = await fetchDirectLegistarUpcoming("madison", mockFetch as typeof fetch);
    expect(calls).toEqual([
      "https://webapi.legistar.com/v1/madison/Events?$top=25",
    ]);
    expect(events).toHaveLength(2);
    expect(events[0]).toMatchObject({
      jurisdiction: "madison",
      event_id: "12345",
      body: "Common Council",
      date: "2026-12-22",
      time: "6:30 PM",
      agenda_status: "Final",
      minutes_status: "",
      agenda_url: "",
      minutes_url: "",
      source_url: "https://madison.legistar.com/MeetingDetail.aspx?ID=12345",
      scheduled_only: false,
    });
    expect(events[1]).toMatchObject({
      jurisdiction: "madison",
      event_id: "12346",
      body: "Public Meeting",
      date: "2026-12-23",
      time: "",
      agenda_status: "",
      source_url: "",
      scheduled_only: false,
    });
  });

  it("returns [] on HTTP errors, non-array payloads, or network exceptions", async () => {
    const httpErrFetch = async () =>
      ({ ok: false, status: 503 }) as unknown as Response;
    expect(await fetchDirectLegistarUpcoming("madison", httpErrFetch as typeof fetch)).toEqual([]);

    const badJsonFetch = async () =>
      ({
        ok: true,
        status: 200,
        json: async () => ({ error: "unexpected" }),
      }) as unknown as Response;
    expect(await fetchDirectLegistarUpcoming("madison", badJsonFetch as typeof fetch)).toEqual([]);

    const throwingFetch = async () => {
      throw new Error("Network down");
    };
    expect(await fetchDirectLegistarUpcoming("madison", throwingFetch as typeof fetch)).toEqual([]);
    expect(await fetchDirectLegistarUpcoming("   ", throwingFetch as typeof fetch)).toEqual([]);
  });
});
