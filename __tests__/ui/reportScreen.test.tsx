import React from "react";
import { Linking } from "react-native";
import { fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import ReportScreen from "../../app/report";
import { CrashScreen } from "../../src/diagnostics/CrashScreen";
import { initDatabase, setAppDbForTesting } from "../../src/data/db";
import { logError } from "../../src/diagnostics/errorLog";
import { ThemeProvider } from "../../src/theme/ThemeContext";
import { InMemorySqliteAdapter } from "../helpers/inMemoryDb";

jest.setTimeout(20000);
afterEach(() => {
  jest.restoreAllMocks();
  setAppDbForTesting(null);
});

it("shows the report and sends only what is shown, when asked", async () => {
  const db = new InMemorySqliteAdapter();
  await initDatabase(db);
  setAppDbForTesting(db);
  await logError(new Error("page failed"), async () => db);
  const open = jest.spyOn(Linking, "openURL").mockResolvedValue(undefined);

  await render(
    <ThemeProvider>
      <ReportScreen />
    </ThemeProvider>,
  );
  await waitFor(() => expect(screen.getByText(/page failed/)).toBeTruthy());
  await fireEvent.changeText(screen.getByLabelText("What went wrong"), "The map is blank");
  await fireEvent.press(screen.getByRole("switch", { name: "Include technical details" }));
  expect(screen.queryByText(/page failed/)).toBeNull();
  expect(open).not.toHaveBeenCalled();

  await fireEvent.press(screen.getByRole("button", { name: "Email the report" }));
  const url = decodeURIComponent(String(open.mock.calls[0][0]));
  expect(url).toContain("The map is blank");
  expect(url).not.toContain("page failed");
});

it("offers a retry when a screen fails", async () => {
  const retry = jest.fn().mockResolvedValue(undefined);
  await render(<CrashScreen error={new Error("draw failed")} retry={retry} />);
  await fireEvent.press(screen.getByRole("button", { name: "Try again" }));
  expect(retry).toHaveBeenCalled();
});
