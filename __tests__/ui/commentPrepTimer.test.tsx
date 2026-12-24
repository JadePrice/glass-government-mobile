import React from "react";
import { StyleSheet } from "react-native";
import { act, fireEvent, render, screen } from "@testing-library/react-native";
import { CommentPrepTimer } from "../../src/components/CommentPrepTimer";
import { TOUCH_TARGET_MIN, ThemeProvider } from "../../src/theme/ThemeContext";

function meetsTarget(el: { props: { style?: unknown } }) {
  const s = StyleSheet.flatten(el.props.style as never) as {
    minHeight?: number;
    minWidth?: number;
  };
  expect(s.minHeight).toBeGreaterThanOrEqual(TOUCH_TARGET_MIN);
  expect(s.minWidth).toBeGreaterThanOrEqual(TOUCH_TARGET_MIN);
}

describe("CommentPrepTimer", () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it("renders initial 03:00 state with polite live region off until running or warning", async () => {
    await render(
      <ThemeProvider initialMode="light">
        <CommentPrepTimer />
      </ThemeProvider>,
    );

    const display = screen.getByTestId("comment-prep-timer-display");
    expect(display).toHaveTextContent("03:00");
    expect(display.props.accessibilityLiveRegion).toBe("none");

    const startBtn = screen.getByRole("button", { name: "Start comment rehearsal timer" });
    const resetBtn = screen.getByRole("button", { name: "Reset comment rehearsal timer" });
    meetsTarget(startBtn);
    meetsTarget(resetBtn);
  });

  it("toggles Start/Pause and counts down while running", async () => {
    await render(
      <ThemeProvider initialMode="light">
        <CommentPrepTimer />
      </ThemeProvider>,
    );

    await fireEvent.press(screen.getByRole("button", { name: "Start comment rehearsal timer" }));

    expect(screen.getByRole("button", { name: "Pause comment rehearsal timer" })).toBeTruthy();
    expect(screen.getByTestId("comment-prep-timer-display").props.accessibilityLiveRegion).toBe(
      "none", // quiet while someone rehearses
    );

    await act(async () => {
      jest.advanceTimersByTime(5000);
    });

    expect(screen.getByTestId("comment-prep-timer-display")).toHaveTextContent("02:55");

    await fireEvent.press(screen.getByRole("button", { name: "Pause comment rehearsal timer" }));
    expect(screen.getByRole("button", { name: "Start comment rehearsal timer" })).toBeTruthy();
    expect(screen.getByTestId("comment-prep-timer-display").props.accessibilityLiveRegion).toBe(
      "none",
    );

    await act(async () => {
      jest.advanceTimersByTime(5000);
    });

    expect(screen.getByTestId("comment-prep-timer-display")).toHaveTextContent("02:55");
  });

  it("highlights warning at <= 30s and resets back to 03:00", async () => {
    await render(
      <ThemeProvider initialMode="light">
        <CommentPrepTimer />
      </ThemeProvider>,
    );

    await fireEvent.press(screen.getByRole("button", { name: "Start comment rehearsal timer" }));

    await act(async () => {
      jest.advanceTimersByTime(150_000);
    });

    const display = screen.getByTestId("comment-prep-timer-display");
    expect(display).toHaveTextContent("00:30");
    expect(display.props.accessibilityLiveRegion).toBe("polite");

    await fireEvent.press(screen.getByRole("button", { name: "Reset comment rehearsal timer" }));

    expect(screen.getByTestId("comment-prep-timer-display")).toHaveTextContent("03:00");
    expect(screen.getByRole("button", { name: "Start comment rehearsal timer" })).toBeTruthy();
    expect(screen.getByTestId("comment-prep-timer-display").props.accessibilityLiveRegion).toBe(
      "none",
    );
  });
});
