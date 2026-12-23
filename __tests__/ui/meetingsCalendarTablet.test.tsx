import React from "react";
import { render, screen } from "@testing-library/react-native";
import { initDatabase, setAppDbForTesting } from "../../src/data/db";
import { ThemeProvider } from "../../src/theme/ThemeContext";
import { InMemorySqliteAdapter } from "../helpers/inMemoryDb";
import MeetingsScreen from "../../app/(tabs)/meetings/index";

// Tablets open on the calendar, without a tap on the Calendar tab.
jest.mock("../../src/theme/useLayout", () => {
  const actual = jest.requireActual("../../src/theme/useLayout");
  return { ...actual, useLayout: () => actual.resolveLayoutSize(820, 1180) };
});

jest.setTimeout(20000);

it("opens the calendar on the next meeting when the live service is unavailable", async () => {
  const db = new InMemorySqliteAdapter();
  await initDatabase(db);
  setAppDbForTesting(db);
  const originalFetch = global.fetch;
  global.fetch = (async (input: RequestInfo | URL) =>
    String(input).includes("madison-dane-meetings.ics")
      ? new Response(
          [
            "BEGIN:VCALENDAR",
            "BEGIN:VEVENT",
            "UID:gg-meet-madison-28492@legiskit",
            "DTSTAMP:20261206T182207Z",
            "DTSTART;TZID=America/Chicago:20991208T183000",
            "SUMMARY:Madison: COMMON COUNCIL (ICS)",
            "URL:https://madison.legistar.com/MeetingDetail.aspx?LEGID=28492",
            "END:VEVENT",
            "END:VCALENDAR",
          ].join("\r\n"),
          { status: 200 },
        )
      : new Response("Unavailable", { status: 503 })) as typeof fetch;
  try {
    await render(
      <ThemeProvider initialMode="light">
        <MeetingsScreen />
      </ThemeProvider>,
    );
    expect(await screen.findByText("Meetings on 2099-12-08 (1)")).toBeTruthy();
    expect(screen.getByText("December 2099")).toBeTruthy();
  } finally {
    global.fetch = originalFetch;
    setAppDbForTesting(null);
  }
});
