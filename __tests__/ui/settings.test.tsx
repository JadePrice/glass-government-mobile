import React from "react";
import { StyleSheet } from "react-native";
import { fireEvent, render, screen } from "@testing-library/react-native";
import SettingsScreen from "../../app/settings";
import {
  loadPrefs,
  loadSelectedJurisdiction,
  savePrefs,
  saveSelectedJurisdiction,
} from "../../src/data/prefs";
import { clampTextScale, scaleStyles, ThemeProvider, type ThemePrefs } from "../../src/theme/ThemeContext";

function fakeDb() {
  const rows = new Map<string, string>();
  return {
    rows,
    getAllAsync: async (_sql: string, keys: string[]) =>
      keys.filter((k) => rows.has(k)).map((k) => ({ key: k, value: rows.get(k)! })),
    getFirstAsync: async (_sql: string, [key]: string[]) =>
      rows.has(key) ? { value: rows.get(key)! } : null,
    runAsync: async (_sql: string, [key, value]: string[]) => {
      rows.set(key, value);
    },
  };
}

describe("display preferences", () => {
  it("round-trips through sync_meta and falls back to defaults", async () => {
    const db = fakeDb();
    expect(await loadPrefs(db as never)).toEqual({
      mode: "system",
      textScale: 1.15,
      layoutMode: "auto",
      coverSize: "standard",
      defaultRecordView: "document",
    });
    await savePrefs(db as never, {
      mode: "dark",
      textScale: 1.3,
      layoutMode: "split",
      coverSize: "large",
      defaultRecordView: "text",
    });
    expect(await loadPrefs(db as never)).toEqual({
      mode: "dark",
      textScale: 1.3,
      layoutMode: "split",
      coverSize: "large",
      defaultRecordView: "text",
    });
    db.rows.set("pref_theme_mode", "sepia");
    db.rows.set("pref_text_scale", "9");
    db.rows.set("pref_layout_mode", "bogus");
    expect(await loadPrefs(db as never)).toEqual({
      mode: "system",
      textScale: 2,
      layoutMode: "auto",
      coverSize: "large",
      defaultRecordView: "text",
    });
  });

  it("persists selected jurisdiction cleanly", async () => {
    const db = fakeDb();
    expect(await loadSelectedJurisdiction(db as never)).toBe("madison");
    await saveSelectedJurisdiction(db as never, "Dane");
    expect(await loadSelectedJurisdiction(db as never)).toBe("dane");
  });

  it("snaps a stored scale to the nearest step", () => {
    expect(clampTextScale(1.2)).toBe(1.15);
    expect(clampTextScale("abc")).toBe(1.15);
  });

  it("scales font size and line height only", () => {
    const base = StyleSheet.create({ t: { fontSize: 16, lineHeight: 24, padding: 10 } });
    expect(scaleStyles(base, 1)).toBe(base);
    expect(scaleStyles(base, 1.5).t).toEqual({ fontSize: 24, lineHeight: 36, padding: 10 });
  });
});

describe("SettingsScreen", () => {
  it("switches the theme and steps the text size, saving each change, and renders About Glass Government", async () => {
    const saved: ThemePrefs[] = [];
    await render(
      <ThemeProvider onPrefsChange={(p) => saved.push(p)}>
        <SettingsScreen />
      </ThemeProvider>,
    );
    expect(screen.getByRole("radio", { name: "Match device" }).props.accessibilityState).toMatchObject({ selected: true });
    expect(screen.getByRole("link", { name: "Visit glassgovernment.org" })).toBeTruthy();
    await fireEvent.press(screen.getByRole("radio", { name: "Dark" }));
    expect(screen.getByRole("radio", { name: "Dark" }).props.accessibilityState).toMatchObject({ selected: true });
    await fireEvent.press(screen.getByRole("button", { name: "Larger text, now 115 percent" }));
    expect(screen.getByText("130%")).toBeTruthy();
    await fireEvent.press(screen.getByRole("radio", { name: "Single column" }));
    await fireEvent.press(screen.getByRole("radio", { name: "Large" }));
    await fireEvent.press(screen.getByRole("radio", { name: "Text" }));
    expect(saved).toEqual([
      { mode: "dark", textScale: 1.15, layoutMode: "auto", coverSize: "standard", defaultRecordView: "document" },
      { mode: "dark", textScale: 1.3, layoutMode: "auto", coverSize: "standard", defaultRecordView: "document" },
      { mode: "dark", textScale: 1.3, layoutMode: "single", coverSize: "standard", defaultRecordView: "document" },
      { mode: "dark", textScale: 1.3, layoutMode: "single", coverSize: "large", defaultRecordView: "document" },
      { mode: "dark", textScale: 1.3, layoutMode: "single", coverSize: "large", defaultRecordView: "text" },
    ]);
  });
});
