import React from "react";
import { act, fireEvent, render, screen } from "@testing-library/react-native";
import { ContentGate } from "../../src/components/ContentGate";
import { GapBanner } from "../../src/components/GapBanner";
import { MESSAGE_AUTO_HIDE_MS, MessageLine } from "../../src/components/MessageLine";
import { Text } from "react-native";
import { ThemeProvider } from "../../src/theme/ThemeContext";

const wrap = (el: React.ReactElement) => render(<ThemeProvider initialMode="light">{el}</ThemeProvider>);

describe("MessageLine", () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it("clears a confirmation by itself, but keeps an error until it is closed", async () => {
    const okClosed = jest.fn();
    const badClosed = jest.fn();
    await wrap(
      <>
        <MessageLine message="Added to Favorites." autoHide onClose={okClosed} />
        <MessageLine message="Download failed." tone="bad" closeLabel="Close error" onClose={badClosed} />
      </>,
    );
    await act(async () => {
      jest.advanceTimersByTime(MESSAGE_AUTO_HIDE_MS + 1);
    });
    expect(okClosed).toHaveBeenCalledTimes(1);
    expect(badClosed).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByRole("button", { name: "Close error" }));
    expect(badClosed).toHaveBeenCalledTimes(1);
  });

  it("keeps its space when it clears by itself, and gives it back when closed", async () => {
    function Line() {
      const [message, setMessage] = React.useState<string | null>("Added to Favorites.");
      return (
        <>
          <MessageLine message={message} autoHide onClose={() => setMessage(null)} />
          <Text onPress={() => setMessage("Removed.")}>again</Text>
        </>
      );
    }
    await wrap(<Line />);
    const layout = { nativeEvent: { layout: { x: 0, y: 0, width: 300, height: 48 } } };
    await fireEvent(screen.getByTestId("message-line"), "layout", layout);
    await act(async () => {
      jest.advanceTimersByTime(MESSAGE_AUTO_HIDE_MS + 1);
    });
    expect(screen.queryByText("Added to Favorites.")).toBeNull();
    expect(screen.getByTestId("message-space")).toHaveStyle({ height: 48 });

    await fireEvent.press(screen.getByText("again"));
    expect(screen.getByText("Removed.")).toBeTruthy();
    await fireEvent.press(screen.getByRole("button", { name: "Close message" }));
    expect(screen.queryByTestId("message-space")).toBeNull();
  });
});

it("leaves a way back to a closed record notice", async () => {
  await wrap(
    <ContentGate notice={{ heading: "About these records", body: "Many claims are unverified." }}>
      <Text>record</Text>
    </ContentGate>,
  );
  await fireEvent.press(screen.getByRole("button", { name: "Hide About these records notice" }));
  expect(screen.queryByText("Many claims are unverified.")).toBeNull();
  await fireEvent.press(screen.getByRole("button", { name: "Show About these records notice" }));
  expect(screen.getByText("Many claims are unverified.")).toBeTruthy();
});

it("offers to close a warning only where the screen asks for it", async () => {
  await wrap(<GapBanner kind="unavailable" subject="Sponsors" reason="No answer." />);
  expect(screen.queryByRole("button")).toBeNull();
});
