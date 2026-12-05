import React from "react";
import { act, fireEvent, render, screen } from "@testing-library/react-native";
import { NowReadingControls } from "../../src/components/NowReadingControls";
import type { ReadAloudState } from "../../src/audio/readAloudController";

function fakeController(status: ReadAloudState["status"]) {
  let state = { status, title: "Camera Contract", slug: "c" } as ReadAloudState;
  const listeners = new Set<(s: ReadAloudState) => void>();
  return {
    set(next: Partial<ReadAloudState>) {
      state = { ...state, ...next };
      listeners.forEach((l) => l(state));
    },
    getState: () => state,
    subscribe(l: (s: ReadAloudState) => void) {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    pause: jest.fn(async () => undefined),
    resume: jest.fn(async () => undefined),
    stop: jest.fn(async () => undefined),
  };
}

describe("NowReadingControls", () => {
  it("shows nothing when nothing is being read", async () => {
    await render(<NowReadingControls controller={fakeController("idle")} />);
    expect(screen.queryByTestId("now-reading-controls")).toBeNull();
  });

  it("pauses, resumes and stops the record being read, from any tab", async () => {
    const c = fakeController("playing");
    await render(<NowReadingControls controller={c} />);
    await fireEvent.press(screen.getByRole("button", { name: "Pause reading Camera Contract" }));
    expect(c.pause).toHaveBeenCalled();
    await act(async () => c.set({ status: "paused" }));
    await fireEvent.press(screen.getByRole("button", { name: "Resume reading Camera Contract" }));
    expect(c.resume).toHaveBeenCalled();
    await fireEvent.press(screen.getByRole("button", { name: "Stop reading Camera Contract" }));
    expect(c.stop).toHaveBeenCalled();
    await act(async () => c.set({ status: "idle" }));
    expect(screen.queryByTestId("now-reading-controls")).toBeNull();
  });
});
