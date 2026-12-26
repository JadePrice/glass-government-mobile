import React from "react";
import { act, fireEvent, render, screen } from "@testing-library/react-native";
import { initDatabase, setAppDbForTesting } from "../../src/data/db";
import { ThemeProvider } from "../../src/theme/ThemeContext";
import { InMemorySqliteAdapter } from "../helpers/inMemoryDb";

jest.mock(
  "../../src/components/ZipFinderModal",
  () => ({
    ZipFinderModal: () => null,
  }),
  { virtual: true },
);

import MeetingsScreen from "../../app/(tabs)/meetings/index";

const SAMPLE_ICS = [
  "BEGIN:VCALENDAR",
  "VERSION:2.0",
  "BEGIN:VEVENT",
  "UID:gg-meet-madison-28492@legiskit",
  "DTSTAMP:20261206T182207Z",
  "DTSTART;TZID=America/Chicago:20991208T183000",
  "SUMMARY:Madison: COMMON COUNCIL (ICS)",
  "DESCRIPTION:Agenda: Approved",
  "URL:https://madison.legistar.com/MeetingDetail.aspx?LEGID=28492",
  "END:VEVENT",
  "BEGIN:VEVENT",
  "UID:gg-meet-dane-11643@legiskit",
  "DTSTAMP:20261206T182207Z",
  "DTSTART;TZID=America/Chicago:20991207T173000",
  "SUMMARY:Dane County: Personnel & Finance Committee",
  "DESCRIPTION:Agenda: Final",
  "URL:https://dane.legistar.com/MeetingDetail.aspx?LEGID=11643",
  "END:VEVENT",
  "END:VCALENDAR",
].join("\r\n");

describe("MeetingsScreen live & fallback loading", () => {
  const originalFetch = global.fetch;

  afterEach(() => {
    global.fetch = originalFetch;
    setAppDbForTesting(null);
  });

  it("loads live Madison meetings even when mobile-meetings.v1.json is 404, and switches cleanly to Dane County and Calendar", async () => {
    const db = new InMemorySqliteAdapter();
    await initDatabase(db);
    setAppDbForTesting(db);

    global.fetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("mobile-meetings.v1.json") || url.includes("mobile-jurisdictions.v1.json")) {
        return new Response("Not Found", { status: 404 });
      }
      if (url.includes("madison-dane-meetings.ics")) {
        return new Response(SAMPLE_ICS, { status: 200 });
      }
      if (url.includes("/legiskit/api/jurisdictions")) {
        return new Response(
          JSON.stringify({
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
              {
                slug: "dane",
                name: "Dane County",
                short_name: "Dane County",
                primary_body_id: 138,
                primary_body_name: "County Board",
                web_host: "dane.legistar.com",
                api_base: "https://webapi.legistar.com/v1/dane",
                watch_url: "https://www.cityofmadison.com/WatchDaneCountyBoard",
                attend_url: null,
                written_inbox: null,
                zip_codes: ["53703"],
              },
            ],
          }),
          { status: 200 },
        );
      }
      if (url.includes("/upcoming?jurisdiction=madison")) {
        return new Response(
          JSON.stringify({
            meetings: [
              {
                id: 28492,
                body_name: "COMMON COUNCIL",
                date: "2099-12-08",
                time: "6:30 PM",
                agenda_status: "Approved",
                official_url: "https://madison.legistar.com/MeetingDetail.aspx?LEGID=28492",
                registration: { state: "open" },
              },
              {
                id: 99901,
                body_name: "OLD ARCHIVED COMMITTEE",
                date: "2020-01-01",
                time: "9:00 AM",
                agenda_status: "Final",
                official_url: "https://madison.legistar.com/MeetingDetail.aspx?LEGID=99901",
              },
            ],
            source: { mode: "live", retrieved_at: "2026-12-07T16:00:00Z" },
          }),
          { status: 200 },
        );
      }
      if (url.includes("/upcoming?jurisdiction=dane")) {
        return new Response(
          JSON.stringify({
            meetings: [
              {
                id: 12460,
                body_name: "County Board",
                date: "2099-12-11",
                time: "8:30 AM",
                agenda_status: "Final",
                official_url: "https://dane.legistar.com/MeetingDetail.aspx?LEGID=12460",
                registration: { state: "open" },
              },
            ],
            source: { mode: "live", retrieved_at: "2026-12-07T16:01:00Z" },
          }),
          { status: 200 },
        );
      }
      return new Response("", { status: 404 });
    }) as typeof fetch;

    await render(
      <ThemeProvider initialMode="light">
        <MeetingsScreen />
      </ThemeProvider>,
    );

    expect(await screen.findByText("COMMON COUNCIL")).toBeTruthy();
    expect(screen.queryByText("OLD ARCHIVED COMMITTEE")).toBeNull();
    expect(screen.getByText("Registration open")).toBeTruthy();

    await fireEvent.press(screen.getByRole("tab", { name: "Calendar view" }));
    expect(await screen.findByText("Meetings on 2099-12-08 (1)")).toBeTruthy();

    await fireEvent.press(screen.getByRole("tab", { name: "List view" }));
    await fireEvent.press(screen.getByRole("button", { name: "Dane County" }));
    expect(await screen.findByText("County Board")).toBeTruthy();
  });

  it("shows fast madison-dane-meetings.ics rows immediately when Legiskit /upcoming fails", async () => {
    const db = new InMemorySqliteAdapter();
    await initDatabase(db);
    setAppDbForTesting(db);

    global.fetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("madison-dane-meetings.ics")) {
        return new Response(SAMPLE_ICS, { status: 200 });
      }
      return new Response("Unavailable", { status: 503 });
    }) as typeof fetch;

    await render(
      <ThemeProvider initialMode="light">
        <MeetingsScreen />
      </ThemeProvider>,
    );

    await act(async () => {
      await Promise.resolve();
    });
    expect(await screen.findByText("COMMON COUNCIL (ICS)")).toBeTruthy();
  });

  it("shows the daily schedule as soon as it downloads, dated by its last real check", async () => {
    const db = new InMemorySqliteAdapter();
    await initDatabase(db);
    setAppDbForTesting(db);
    global.fetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("madison-dane-meetings.ics")) return new Response(SAMPLE_ICS, { status: 200 });
      if (url.includes("mobile-meetings.v1.json")) {
        await new Promise((r) => setTimeout(r, 50));
        const event = {
          jurisdiction: "madison", event_id: "site-2099-12-09-library-board", body: "Library Board",
          date: "2099-12-09", time: "5:00 PM", agenda_status: "agenda not posted", minutes_status: "",
          agenda_url: "", minutes_url: "", source_url: "", as_of: "2026-01-16T18:20:51+00:00",
        };
        return new Response(
          JSON.stringify({ schema_version: 1, as_of: "2026-12-26T16:03:37+00:00", events: [event], items: [] }),
          { status: 200 },
        );
      }
      return new Response("Unavailable", { status: 503 });
    }) as typeof fetch;

    await render(
      <ThemeProvider initialMode="light">
        <MeetingsScreen />
      </ThemeProvider>,
    );
    expect(await screen.findByText("Library Board")).toBeTruthy();
    expect(screen.queryByText("COMMON COUNCIL (ICS)")).toBeNull();
    expect(await screen.findByText(/As of: Jan 16, 2026/)).toBeTruthy();
    expect(screen.getByText("Stale copy")).toBeTruthy();
  });

  it.each([
    ["first", 0, 60],
    ["last", 60, 0],
  ])("keeps the newer daily schedule and its date when an old lookup answers %s", async (_when, liveMs, feedMs) => {
    const db = new InMemorySqliteAdapter();
    await initDatabase(db);
    setAppDbForTesting(db);
    const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
    global.fetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("madison-dane-meetings.ics")) return new Response(SAMPLE_ICS, { status: 200 });
      if (url.includes("mobile-meetings.v1.json")) {
        await wait(feedMs);
        const event = {
          jurisdiction: "madison", event_id: "web1", body: "Library Board",
          date: "2099-12-09", time: "5:00 PM", agenda_status: "", minutes_status: "",
          agenda_url: "", minutes_url: "", source_url: "", as_of: "2026-01-16T18:20:51+00:00",
        };
        return new Response(
          JSON.stringify({ schema_version: 1, as_of: "2026-12-26T16:03:37+00:00", events: [event], items: [] }),
          { status: 200 },
        );
      }
      if (url.includes("/upcoming?")) {
        await wait(liveMs);
        // As the server really answered on 2026-12-26: rows without ids, an old date.
        return new Response(
          JSON.stringify({
            meetings: [],
            scheduled: [{ web_meeting_id: "1", body_name: "Library Board", date: "2099-12-09", time: "5:00 PM" }],
            source: { mode: "fallback", retrieved_at: "2026-01-07 10:03:41" },
          }),
          { status: 200 },
        );
      }
      return new Response("Unavailable", { status: 503 });
    }) as typeof fetch;

    await render(
      <ThemeProvider initialMode="light">
        <MeetingsScreen />
      </ThemeProvider>,
    );
    expect(await screen.findByText("Library Board")).toBeTruthy();
    expect(await screen.findByText(/As of: Jan 16, 2026/)).toBeTruthy();
    await act(async () => {
      await wait(120);
    });
    expect(screen.getByText(/As of: Jan 16, 2026/)).toBeTruthy();
    expect(screen.getByText("Stale copy")).toBeTruthy();
    expect(screen.queryByText("Offline export")).toBeNull();
    expect(screen.getAllByText("Library Board")).toHaveLength(1);
  });
});
