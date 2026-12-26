import jurisdictionsGolden from "../../fixtures/mobile-jurisdictions.golden.json";
import meetingsGolden from "../../fixtures/mobile-meetings.golden.json";
import { initDatabase } from "../../src/data/db";
import { toggleStarredBody } from "../../src/data/dossiers";
import {
  extractUpcomingMeetings,
  fetchItemVotes,
  fetchLiveJurisdictions,
  fetchLiveMatter,
  fetchLiveMeeting,
  fetchLiveUpcoming,
  fetchLiveUpcomingRegistration,
  fetchLiveWithCache,
  fetchUpstreamIcsMeetings,
  getStaticMeetingItems,
  LEGIS_API_BASE,
  listMeetings,
  lookupWiAddress,
  parseUpstreamMeetingsIcs,
  STATIC_JURISDICTIONS_URL,
  STATIC_MEETINGS_URL,
  syncStaticLegistar,
  UPSTREAM_MEETINGS_ICS_URL,
  upsertLiveMeetings,
} from "../../src/data/legisSync";
import { InMemorySqliteAdapter } from "../helpers/inMemoryDb";

function makeResponse(
  body: unknown,
  status = 200,
  headers: Record<string, string> = {},
): Response {
  const text = typeof body === "string" ? body : JSON.stringify(body);
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: new Headers(headers),
    text: async () => text,
    json: async () => JSON.parse(text),
  } as unknown as Response;
}

describe("legisSync", () => {
  let db: InMemorySqliteAdapter;

  beforeEach(async () => {
    db = new InMemorySqliteAdapter();
    await initDatabase(db);
  });

  it("syncs static meetings and jurisdictions, and filters starred and open-registration meetings", async () => {
    const res = await syncStaticLegistar(db, async (input) => {
      const url = String(input);
      if (url === STATIC_MEETINGS_URL) return makeResponse(meetingsGolden);
      if (url === STATIC_JURISDICTIONS_URL) {
        return makeResponse(jurisdictionsGolden);
      }
      throw new Error(`Unexpected URL: ${url}`);
    });

    expect(res.eventsCount).toBe(2);
    expect(res.itemsCount).toBe(2);
    expect(res.asOf).toBe(meetingsGolden.as_of);

    const madisonMeetings = await listMeetings(db, { jurisdiction: "madison" });
    expect(madisonMeetings).toHaveLength(1);
    expect(madisonMeetings[0].body).toBe("COMMON COUNCIL");

    const items = await getStaticMeetingItems(db, "madison", "28001");
    expect(items).toHaveLength(1);
    expect(items[0].matter_file).toBe("90001");

    // Starred body filter
    expect(
      await listMeetings(db, { jurisdiction: "madison", starredOnly: true }),
    ).toEqual([]);
    await toggleStarredBody(db, "madison", "Common Council");
    const starredMadison = await listMeetings(db, {
      jurisdiction: "madison",
      starredOnly: true,
    });
    expect(starredMadison).toHaveLength(1);

    // Registration open filter: Madison requires cached live upcoming info, Dane falls back to hybrid attend link
    expect(
      await listMeetings(db, {
        jurisdiction: "madison",
        registrationOpenOnly: true,
      }),
    ).toEqual([]);
    expect(
      await listMeetings(db, {
        jurisdiction: "dane",
        registrationOpenOnly: true,
      }),
    ).toHaveLength(1);

    // Populate live upcoming cache with registration open for 28001
    await fetchLiveUpcoming(db, "madison", async () =>
      makeResponse({
        meetings: [{ id: 28001, registration: { state: "open" } }],
      }),
    );
    expect(
      await listMeetings(db, {
        jurisdiction: "madison",
        registrationOpenOnly: true,
      }),
    ).toHaveLength(1);
  });

  it("filters registration-open meetings from the lazily fetched registration map", async () => {
    await fetchLiveUpcomingRegistration(db, "madison", async () =>
      makeResponse({ registration: { "28001": { state: "open" } } }),
    );
    const open = await listMeetings(db, { jurisdiction: "madison", registrationOpenOnly: true });
    expect(open.every((m) => m.event_id === "28001")).toBe(true);
  });

  it("uses api_cache within TTL, retries 429 with backoff, and falls back to stale cache when offline", async () => {
    let calls = 0;
    const sleepCalls: number[] = [];

    // 1st attempt: 429, 2nd attempt: 200
    const first = await fetchLiveWithCache<{ ok: boolean }>(
      db,
      "/bodies?jurisdiction=madison",
      60,
      async () => {
        calls++;
        if (calls === 1) {
          return makeResponse({ error: "rate_limited" }, 429);
        }
        return makeResponse({ ok: true });
      },
      {
        maxRetries: 2,
        baseDelayMs: 10,
        sleep: async (ms) => {
          sleepCalls.push(ms);
        },
      },
    );
    expect(first.mode).toBe("live");
    expect(first.data).toEqual({ ok: true });
    expect(sleepCalls).toEqual([10]);

    // Within TTL -> returns mode: "cached" without hitting network
    const second = await fetchLiveWithCache<{ ok: boolean }>(
      db,
      "/bodies?jurisdiction=madison",
      60,
      async () => {
        throw new Error("Should not hit network while cache is fresh");
      },
    );
    expect(second.mode).toBe("cached");
    expect(second.data).toEqual({ ok: true });

    // Force cache expiry, then simulate network failure -> returns mode: "stale" with cached data
    await db.runAsync(
      "UPDATE api_cache SET expires_at = ? WHERE cache_key = ?",
      [
        "2000-01-01T00:00:00.000Z",
        `${LEGIS_API_BASE}/bodies?jurisdiction=madison`,
      ],
    );
    const stale = await fetchLiveWithCache<{ ok: boolean }>(
      db,
      "/bodies?jurisdiction=madison",
      60,
      async () => {
        throw new Error("Offline");
      },
    );
    expect(stale.mode).toBe("stale");
    expect(stale.data).toEqual({ ok: true });
    expect(stale.error).toContain("Offline");

    // Exhaust 429 retries -> returns rateLimited: true + stale cached data
    const rateLimited = await fetchLiveWithCache<{ ok: boolean }>(
      db,
      "/bodies?jurisdiction=madison",
      60,
      async () => makeResponse({}, 429),
      {
        maxRetries: 1,
        baseDelayMs: 5,
        sleep: async () => {},
      },
    );
    expect(rateLimited.mode).toBe("stale");
    expect(rateLimited.rateLimited).toBe(true);
    expect(rateLimited.data).toEqual({ ok: true });
  });

  it("unwraps live meeting, live matter, item votes, and keeps wi-lookup uncached", async () => {
    const meetingRes = await fetchLiveMeeting(db, "madison", 28001, async () =>
      makeResponse({
        meeting: {
          id: 28001,
          body_name: "COMMON COUNCIL",
          date: "2026-12-08",
          items: [{ id: 101, title: "ALPR audit" }],
        },
      }),
    );
    expect(meetingRes.data?.body_name).toBe("COMMON COUNCIL");
    expect(meetingRes.data?.source_mode).toBe("live");

    const matterRes = await fetchLiveMatter(db, "madison", 90001, async () =>
      makeResponse({
        matter: {
          id: 90001,
          title: "Resolution authorizing ALPR audit policy",
          sponsors: [{ name: "Tag Evers", sequence: 1 }],
          history: [],
          attachments: [],
        },
      }),
    );
    expect(matterRes.data?.sponsors?.[0].name).toBe("Tag Evers");

    const votesRes = await fetchItemVotes(db, "madison", 101, async () =>
      makeResponse({
        item_id: 101,
        tally: {
          votes: [{ person_name: "Tag Evers", value: "Aye", sort: 1 }],
        },
      }),
    );
    expect(votesRes.data).toEqual([
      { person_name: "Tag Evers", value_name: "Aye", sort: 1 },
    ]);

    const lookupRes = await lookupWiAddress(
      db,
      { street: "210 Martin Luther King Jr Blvd", city: "Madison", zip: "53703" },
      async () => makeResponse({ senate_district: 26, assembly_district: 77 }),
    );
    expect(lookupRes.mode).toBe("live");
    expect(lookupRes.data?.senate_district).toBe(26);

    // Ensure sensitive address lookup was never persisted in api_cache
    const cachedLookup = await db.getFirstAsync<{ cache_key: string }>(
      "SELECT cache_key FROM api_cache WHERE cache_key = ?",
      ["https://legis.glassgovernment.org/legiskit/wi-lookup"],
    );
    expect(cachedLookup).toBeNull();
  });

  it("normalizes and upserts live upcoming meetings and live jurisdictions into SQLite", async () => {
    const jurRes = await fetchLiveJurisdictions(db, async () =>
      makeResponse({
        jurisdictions: [
          {
            slug: "madison",
            name: "City of Madison",
            short_name: "Madison",
            primary_body_id: 1,
            primary_body_name: "Common Council",
            web_host: "madison.legistar.com",
            api_base: "https://webapi.legistar.com/v1/madison",
            watch_url: "https://www.cityofmadison.com/watchmeetings",
            attend_url: null,
            written_inbox: null,
            zip_codes: ["53703"],
          },
        ],
      }),
    );
    expect(jurRes.data?.jurisdictions[0].slug).toBe("madison");

    const livePayload = {
      meetings: [
        {
          id: 28492,
          body_name: "COMMON COUNCIL",
          date: "2026-12-08",
          time: "6:30 PM",
          agenda_status: "Approved",
          official_url: "https://madison.legistar.com/MeetingDetail.aspx?LEGID=28492",
        },
      ],
      scheduled: [
        {
          id: 28510,
          body_name: "FINANCE COMMITTEE",
          date: "2026-12-15",
          time: "4:30 PM",
        },
      ],
      source: { mode: "live", retrieved_at: "2026-12-07T16:00:00Z" },
    };
    const extracted = extractUpcomingMeetings("madison", livePayload);
    expect(extracted).toHaveLength(2);
    expect(extracted[1].scheduled_only).toBe(true);

    await upsertLiveMeetings(db, "madison", livePayload);
    const saved = await listMeetings(db, { jurisdiction: "madison" });
    expect(saved.map((m) => m.event_id)).toEqual(["28492", "28510"]);
  });

  it("parses and persists folded upstream madison-dane-meetings.ics events by jurisdiction", async () => {
    const sampleIcs = [
      "BEGIN:VCALENDAR",
      "VERSION:2.0",
      "BEGIN:VEVENT",
      "UID:gg-meet-dane-11643@legiskit",
      "DTSTAMP:20261206T182207Z",
      "DTSTART;TZID=America/Chicago:20261207T173000",
      "SUMMARY:Dane County: Personnel & Finance Committee",
      "DESCRIPTION:Agenda: Final\\nhttps://legistar2.granicus.com/dane/meetings/202",
      " 6/12/11643.pdf",
      "URL:https://dane.legistar.com/MeetingDetail.aspx?LEGID=11643",
      "END:VEVENT",
      "BEGIN:VEVENT",
      "UID:gg-meet-madison-28492@legiskit",
      "DTSTAMP:20261206T182207Z",
      "DTSTART;TZID=America/Chicago:20261208T183000",
      "SUMMARY:Madison: COMMON COUNCIL",
      "DESCRIPTION:Agenda: Approved\\nBody-worn cameras: 95313",
      "URL:https://madison.legistar.com/MeetingDetail.aspx?LEGID=28492",
      "END:VEVENT",
      "BEGIN:VEVENT",
      "UID:gg-meet-maple-bluff-village-11333@legiskit",
      "DTSTART;TZID=America/Chicago:20261208T193000",
      "SUMMARY:Village of Maple Bluff: Village Board Meeting",
      "URL:https://villageofmaplebluff.com/event/1/",
      "END:VEVENT",
      "END:VCALENDAR",
    ].join("\r\n");

    const madisonOnly = parseUpstreamMeetingsIcs(sampleIcs, "madison");
    expect(madisonOnly).toHaveLength(1);
    expect(madisonOnly[0]).toMatchObject({
      jurisdiction: "madison",
      event_id: "28492",
      body: "COMMON COUNCIL",
      date: "2026-12-08",
      time: "6:30 PM",
      agenda_status: "Approved",
      source_url: "https://madison.legistar.com/MeetingDetail.aspx?LEGID=28492",
    });

    const daneRows = await fetchUpstreamIcsMeetings(db, "dane", async (url) => {
      expect(url).toBe(UPSTREAM_MEETINGS_ICS_URL);
      return new Response(sampleIcs, { status: 200 });
    });
    expect(daneRows).toHaveLength(1);
    expect(daneRows[0]).toMatchObject({
      jurisdiction: "dane",
      event_id: "11643",
      body: "Personnel & Finance Committee",
      time: "5:30 PM",
      agenda_status: "Final",
    });
    const storedDane = await listMeetings(db, { jurisdiction: "dane" });
    expect(storedDane.map((m) => m.event_id)).toEqual(["11643"]);
  });

  describe("static feed and live rows share the cache", () => {
    const staticFetch: typeof fetch = async (input) => {
      const url = String(input);
      if (url === STATIC_MEETINGS_URL) return makeResponse(meetingsGolden);
      if (url === STATIC_JURISDICTIONS_URL) return makeResponse(jurisdictionsGolden);
      throw new Error(`Unexpected URL: ${url}`);
    };
    const livePayload = {
      meetings: [
        {
          id: 28001,
          body_name: "COMMON COUNCIL",
          date: "2026-12-08",
          time: "6:30 PM",
          agenda_status: "Amended",
          official_url: "https://madison.legistar.com/MeetingDetail.aspx?LEGID=28001",
        },
        {
          id: 28492,
          body_name: "FINANCE COMMITTEE",
          date: "2026-12-10",
          time: "4:30 PM",
          agenda_status: "Approved",
        },
      ],
      source: { mode: "live", retrieved_at: "2026-12-07T16:00:00Z" },
    };
    const ftsTitles = async (jur: string, eventId: string) =>
      db
        .rowsOf("meetings_fts")
        .filter((r) => r.jurisdiction === jur && r.event_id === eventId)
        .map((r) => r.item_title);

    it("keeps live-only rows and newer live fields when the static sync lands after the live upsert", async () => {
      await upsertLiveMeetings(db, "madison", livePayload);
      await syncStaticLegistar(db, staticFetch);

      const madison = await listMeetings(db, { jurisdiction: "madison" });
      expect(madison.map((m) => m.event_id).sort()).toEqual(["28001", "28492"]);
      // The live row (2026-12-07) is newer than the feed (2026-12-04): keep it.
      expect(madison.find((m) => m.event_id === "28001")?.agenda_status).toBe("Amended");
      expect(await listMeetings(db, { jurisdiction: "dane" })).toHaveLength(1);

      expect(await getStaticMeetingItems(db, "madison", "28001")).toHaveLength(1);
      expect(await ftsTitles("madison", "28001")).toEqual([
        "Resolution authorizing ALPR audit policy",
      ]);
      expect(await ftsTitles("madison", "28492")).toEqual([""]);
    });

    it("replaces calendar-file stand-ins, which have no real date, with the daily feed", async () => {
      const ics = [
        "BEGIN:VEVENT",
        "UID:gg-meet-madison-web2099-12-08@legiskit",
        "DTSTAMP:20991201T142503Z",
        "DTSTART;TZID=America/Chicago:20991208T183000",
        "SUMMARY:Madison: Common Council",
        "END:VEVENT",
      ].join("\r\n");
      const icsFetch = async () => new Response(ics, { status: 200 });
      await fetchUpstreamIcsMeetings(db, "madison", icsFetch);
      expect(await listMeetings(db, { jurisdiction: "madison" })).toMatchObject([{ as_of: "" }]);

      const feed = JSON.parse(JSON.stringify(meetingsGolden));
      const ev = feed.events.find((e: { jurisdiction: string }) => e.jurisdiction === "madison");
      ev.date = "2099-12-08";
      const ids = feed.events
        .filter((e: { jurisdiction: string }) => e.jurisdiction === "madison")
        .map((e: { event_id: string }) => e.event_id);
      const feedFetch: typeof fetch = async (input) =>
        makeResponse(String(input) === STATIC_MEETINGS_URL ? feed : jurisdictionsGolden);
      await syncStaticLegistar(db, feedFetch);
      const stored = async () =>
        (await listMeetings(db, { jurisdiction: "madison" })).map((m) => m.event_id);
      expect((await stored()).sort()).toEqual([...ids].sort());
      expect(await ftsTitles("madison", "web2099-12-08")).toEqual([]);

      // Once the daily feed is saved, the calendar file adds nothing back.
      await fetchUpstreamIcsMeetings(db, "madison", icsFetch);
      expect((await stored()).sort()).toEqual([...ids].sort());
    });

    it("does not let an older live answer replace a newer saved schedule", async () => {
      const at = (iso: string, status: string) => ({
        meetings: [{ id: 5, body_name: "Plan Commission", date: "2099-12-08", agenda_status: status }],
        source: { mode: "stale", retrieved_at: iso },
      });
      await upsertLiveMeetings(db, "madison", at("2026-12-16T06:20:51+00:00", "Final"));
      expect(await upsertLiveMeetings(db, "madison", at("2026-12-07T16:00:00Z", "Draft"))).toEqual([]);
      expect(await listMeetings(db, { jurisdiction: "madison" })).toMatchObject([{ agenda_status: "Final" }]);
      await upsertLiveMeetings(db, "madison", at("2026-12-20T16:00:00Z", "Amended"));
      expect(await listMeetings(db, { jurisdiction: "madison" })).toMatchObject([{ agenda_status: "Amended" }]);
    });

    it("keeps agenda-item search when the live upsert lands after the static sync", async () => {
      await syncStaticLegistar(db, staticFetch);
      await upsertLiveMeetings(db, "madison", livePayload);

      expect(await ftsTitles("madison", "28001")).toEqual([
        "Resolution authorizing ALPR audit policy",
      ]);
      expect(await ftsTitles("madison", "28492")).toEqual([""]);
    });

    it("lets a newer feed update an older cached row and drops items the feed no longer lists", async () => {
      await upsertLiveMeetings(db, "madison", livePayload);
      await syncStaticLegistar(db, staticFetch);

      const newer = JSON.parse(JSON.stringify(meetingsGolden));
      newer.as_of = "2026-12-09T12:00:00+00:00";
      for (const ev of newer.events) ev.as_of = newer.as_of;
      newer.events[0].agenda_status = "Final Amended";
      newer.items = newer.items.filter(
        (it: { jurisdiction: string }) => it.jurisdiction !== "madison",
      );
      await syncStaticLegistar(db, async (input) => {
        const url = String(input);
        if (url === STATIC_MEETINGS_URL) return makeResponse(newer);
        return makeResponse(jurisdictionsGolden);
      });

      const madison = await listMeetings(db, { jurisdiction: "madison" });
      expect(madison.find((m) => m.event_id === "28001")?.agenda_status).toBe("Final Amended");
      expect(madison.map((m) => m.event_id).sort()).toEqual(["28001", "28492"]);
      expect(await getStaticMeetingItems(db, "madison", "28001")).toEqual([]);
      expect(await ftsTitles("madison", "28001")).toEqual([""]);
      expect(await getStaticMeetingItems(db, "dane", "5001")).toHaveLength(1);
    });
  });
});
