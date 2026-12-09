import React from "react";
import { Linking, StyleSheet } from "react-native";
import { fireEvent, render, screen } from "@testing-library/react-native";
import { BrandMark } from "../../src/components/BrandMark";
import { buildMonthCells, MeetingsCalendar } from "../../src/components/MeetingsCalendar";
import { WebsiteLink } from "../../src/components/WebsiteLink";
import { TOUCH_TARGET_MIN, ThemeProvider } from "../../src/theme/ThemeContext";
import type { StaticMeetingEvent } from "../../src/types/contracts";

function meetsTarget(el: { props: { style?: unknown } }) {
  const s = StyleSheet.flatten(el.props.style as never) as { minHeight?: number; minWidth?: number };
  expect(s.minHeight).toBeGreaterThanOrEqual(TOUCH_TARGET_MIN);
  expect(s.minWidth).toBeGreaterThanOrEqual(TOUCH_TARGET_MIN);
}

describe("MeetingsCalendar", () => {
  const events: StaticMeetingEvent[] = [
    {
      jurisdiction: "madison",
      event_id: "1",
      body: "Common Council",
      date: "2026-12-08",
      time: "6:30 PM",
      agenda_status: "Approved",
      minutes_status: "",
      agenda_url: "",
      minutes_url: "",
      source_url: "",
      as_of: "",
      scheduled_only: false,
    },
    {
      jurisdiction: "madison",
      event_id: "2",
      body: "Plan Commission",
      date: "2026-12-08",
      time: "5:00 PM",
      agenda_status: "Final",
      minutes_status: "",
      agenda_url: "",
      minutes_url: "",
      source_url: "",
      as_of: "",
      scheduled_only: false,
    },
  ];

  it("builds padded calendar grids and announces meeting counts on >=44dp day targets", async () => {
    const cells = buildMonthCells(2026, 11);
    expect(cells.length % 7).toBe(0);
    expect(cells.filter((c) => c.day !== null)).toHaveLength(31);

    const onSelectDate = jest.fn();
    await render(
      <ThemeProvider initialMode="light">
        <MeetingsCalendar
          events={events}
          selectedDate="2026-12-08"
          onSelectDate={onSelectDate}
        />
      </ThemeProvider>,
    );

    expect(screen.getByText("December 2026")).toBeTruthy();
    const day8 = screen.getByRole("button", { name: "December 8, 2026, 2 meetings" });
    meetsTarget(day8);
    expect(day8.props.accessibilityState).toEqual({ selected: true });
    await fireEvent.press(day8);
    expect(onSelectDate).toHaveBeenCalledWith("2026-12-08");

    await fireEvent.press(screen.getByRole("button", { name: "Next month" }));
    expect(screen.getByText("January 2027")).toBeTruthy();
    await fireEvent.press(screen.getByRole("button", { name: "Previous month" }));
    expect(screen.getByText("December 2026")).toBeTruthy();
  });
});

describe("BrandMark and WebsiteLink", () => {
  it("renders understated brand lockup and allowlisted website link", async () => {
    const openSpy = jest.spyOn(Linking, "openURL").mockResolvedValue(true as never);
    await render(
      <ThemeProvider initialMode="dark">
        <BrandMark decorative={false} />
        <WebsiteLink />
        <WebsiteLink url="https://evil.example.com" label="Bad link" />
      </ThemeProvider>,
    );

    expect(screen.getByRole("image", { name: "Glass Government" })).toBeTruthy();
    const link = screen.getByRole("link", { name: "Visit glassgovernment.org" });
    meetsTarget(link);
    expect(screen.queryByText("Bad link")).toBeNull();
    await fireEvent.press(link);
    expect(openSpy).toHaveBeenCalledWith("https://glassgovernment.org/");
    openSpy.mockRestore();
  });
});
