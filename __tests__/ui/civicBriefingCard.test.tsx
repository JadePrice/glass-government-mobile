import React from "react";
import { StyleSheet } from "react-native";
import { fireEvent, render, screen } from "@testing-library/react-native";
import { CivicBriefingCard } from "../../src/components/CivicBriefingCard";
import { TOUCH_TARGET_MIN, ThemeProvider } from "../../src/theme/ThemeContext";

function meetsTarget(el: { props: { style?: unknown } }) {
  const s = StyleSheet.flatten(el.props.style as never) as {
    minHeight?: number;
    minWidth?: number;
  };
  expect(s.minHeight).toBeGreaterThanOrEqual(TOUCH_TARGET_MIN);
  expect(s.minWidth).toBeGreaterThanOrEqual(TOUCH_TARGET_MIN);
}

describe("CivicBriefingCard", () => {
  it("renders all sections, enforces touch targets, and fires callbacks", async () => {
    const onOpenMeetings = jest.fn();
    const onOpenSearch = jest.fn();
    const onOpenRequests = jest.fn();
    const onDismiss = jest.fn();

    await render(
      <ThemeProvider initialMode="light">
        <CivicBriefingCard
          placeLabel="Madison, WI"
          upcomingMeetingsCount={3}
          nextMeeting={{ title: "Common Council", date: "2026-12-22" }}
          watchedAlerts={[
            { query: "ALPR", new_count: 2 },
            { query: "zoning", new_count: 0 },
            { query: "budget", new_count: 5 },
          ]}
          pendingFoiaCount={2}
          onOpenMeetings={onOpenMeetings}
          onOpenSearch={onOpenSearch}
          onOpenRequests={onOpenRequests}
          onDismiss={onDismiss}
        />
      </ThemeProvider>,
    );

    expect(screen.getByText("Your Civic Briefing")).toBeTruthy();
    expect(screen.getByText("Madison, WI")).toBeTruthy();
    expect(screen.getByText("3 upcoming meeting(s)")).toBeTruthy();
    expect(screen.getByText("Common Council · 2026-12-22")).toBeTruthy();
    expect(screen.getByText("ALPR · 2 new")).toBeTruthy();
    expect(screen.getByText("budget · 5 new")).toBeTruthy();
    expect(screen.queryByText("zoning · 0 new")).toBeNull();
    expect(screen.getByText("2 open records request(s)")).toBeTruthy();

    const dismissBtn = screen.getByRole("button", { name: "Dismiss" });
    const meetingsBtn = screen.getByRole("button", { name: /3 upcoming meeting\(s\)/ });
    const alprChip = screen.getByRole("button", { name: "ALPR · 2 new" });
    const budgetChip = screen.getByRole("button", { name: "budget · 5 new" });
    const requestsBtn = screen.getByRole("button", { name: "2 open records request(s)" });

    meetsTarget(dismissBtn);
    meetsTarget(meetingsBtn);
    meetsTarget(alprChip);
    meetsTarget(budgetChip);
    meetsTarget(requestsBtn);

    await fireEvent.press(dismissBtn);
    expect(onDismiss).toHaveBeenCalledTimes(1);

    await fireEvent.press(meetingsBtn);
    expect(onOpenMeetings).toHaveBeenCalledTimes(1);

    await fireEvent.press(alprChip);
    expect(onOpenSearch).toHaveBeenCalledWith("ALPR");

    await fireEvent.press(budgetChip);
    expect(onOpenSearch).toHaveBeenCalledWith("budget");

    await fireEvent.press(requestsBtn);
    expect(onOpenRequests).toHaveBeenCalledTimes(1);
  });

  it("omits next meeting, empty alert chips, and pending requests when absent or zero", async () => {
    const onOpenMeetings = jest.fn();
    const onOpenSearch = jest.fn();
    const onOpenRequests = jest.fn();
    const onDismiss = jest.fn();

    await render(
      <ThemeProvider initialMode="dark">
        <CivicBriefingCard
          placeLabel="Dane County"
          upcomingMeetingsCount={0}
          nextMeeting={null}
          watchedAlerts={[{ query: "transit", new_count: 0 }]}
          pendingFoiaCount={0}
          onOpenMeetings={onOpenMeetings}
          onOpenSearch={onOpenSearch}
          onOpenRequests={onOpenRequests}
          onDismiss={onDismiss}
        />
      </ThemeProvider>,
    );

    expect(screen.getByText("Your Civic Briefing")).toBeTruthy();
    expect(screen.getByText("Dane County")).toBeTruthy();
    expect(screen.getByText("0 upcoming meeting(s)")).toBeTruthy();
    expect(screen.queryByText(/transit/)).toBeNull();
    expect(screen.queryByText(/open records request/)).toBeNull();

    await fireEvent.press(screen.getByRole("button", { name: "0 upcoming meeting(s)" }));
    expect(onOpenMeetings).toHaveBeenCalledTimes(1);
  });
});
