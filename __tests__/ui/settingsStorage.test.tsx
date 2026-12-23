import React from "react";
import { render, screen, waitFor } from "@testing-library/react-native";
import SettingsScreen from "../../app/settings";
import { initDatabase, setAppDbForTesting } from "../../src/data/db";
import { isDirectLegistarEnabled, setDirectLegistarEnabled } from "../../src/data/legisSync";
import { ThemeProvider } from "../../src/theme/ThemeContext";
import { InMemorySqliteAdapter } from "../helpers/inMemoryDb";

jest.setTimeout(20000);

it("reopens with the Legistar fallback switch as it was left", async () => {
  const db = new InMemorySqliteAdapter();
  await initDatabase(db);
  setAppDbForTesting(db);
  await setDirectLegistarEnabled(db, true);
  expect(await isDirectLegistarEnabled(db)).toBe(true);
  await render(
    <ThemeProvider>
      <SettingsScreen />
    </ThemeProvider>,
  );
  await waitFor(() => expect(screen.getByRole("switch", { name: "Direct Legistar fallback", checked: true })).toBeTruthy());
  setAppDbForTesting(null);
});
