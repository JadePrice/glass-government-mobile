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
import {
  clampTextScale,
  resolveThemePalette,
  scaleStyles,
  ThemeProvider,
  type ThemePrefs,
} from "../../src/theme/ThemeContext";

// A development build, where the developer bridge section is shown
// (store builds: settingsDevBridgeHidden.test.tsx).
jest.mock("../../src/dev/bridgeAvailable", () => ({
  DEV_BRIDGE_AVAILABLE: true,
  isDevBridgeAvailable: () => true,
}));

jest.setTimeout(20000);

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace("#", "");
  const n = Number.parseInt(clean, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function relativeLuminance(hex: string): number {
  const [r, g, b] = hexToRgb(hex).map((c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrastRatio(a: string, b: string): number {
  const l1 = relativeLuminance(a);
  const l2 = relativeLuminance(b);
  const [hi, lo] = l1 > l2 ? [l1, l2] : [l2, l1];
  return (hi + 0.05) / (lo + 0.05);
}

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
      palette: "default",
      textScale: 1.15,
      layoutMode: "auto",
      coverSize: "standard",
      defaultRecordView: "document",
    });
    await savePrefs(db as never, {
      mode: "dark",
      palette: "colorblind",
      textScale: 1.3,
      layoutMode: "split",
      coverSize: "large",
      defaultRecordView: "text",
    });
    expect(await loadPrefs(db as never)).toEqual({
      mode: "dark",
      palette: "colorblind",
      textScale: 1.3,
      layoutMode: "split",
      coverSize: "large",
      defaultRecordView: "text",
    });
    db.rows.set("pref_theme_mode", "sepia");
    db.rows.set("pref_palette", "neon");
    db.rows.set("pref_text_scale", "9");
    db.rows.set("pref_layout_mode", "bogus");
    expect(await loadPrefs(db as never)).toEqual({
      mode: "system",
      palette: "default",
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

  it("maintains WCAG AA contrast (>= 4.5:1) for colorblind-safe light and dark palettes", () => {
    for (const scheme of ["light", "dark"] as const) {
      const def = resolveThemePalette(scheme, "default");
      const cb = resolveThemePalette(scheme, "colorblind");

      expect(cb.colors.accent).not.toBe(def.colors.accent);
      expect(cb.status["ok-ink"]).not.toBe(def.status["ok-ink"]);
      expect(cb.status["bad-ink"]).not.toBe(def.status["bad-ink"]);

      expect(contrastRatio(cb.colors.ink, cb.colors.surface)).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(cb.colors.ink, cb.colors["page-bg"])).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(cb.colors.link, cb.colors.surface)).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(cb.colors["on-accent"], cb.colors.accent)).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(cb.status["ok-ink"], cb.status["ok-bg"])).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(cb.status["warn-ink"], cb.status["warn-bg"])).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(cb.status["bad-ink"], cb.status["bad-bg"])).toBeGreaterThanOrEqual(4.5);
    }
  });
});

describe("SettingsScreen", () => {
  it("switches the theme, colorblind-safe palette, and steps the text size, saving each change, and renders About Glass Government", async () => {
    const saved: ThemePrefs[] = [];
    await render(
      <ThemeProvider onPrefsChange={(p) => saved.push(p)}>
        <SettingsScreen />
      </ThemeProvider>,
    );
    expect(screen.getByRole("radio", { name: "Match device" }).props.accessibilityState).toMatchObject({ selected: true, checked: true });
    expect(screen.getByRole("radio", { name: "Standard palette" }).props.accessibilityState).toMatchObject({ selected: true, checked: true });
    expect(screen.getByRole("radio", { name: "Colorblind-safe" }).props.accessibilityHint).toBeTruthy();
    expect(screen.getByLabelText("Colorblind-safe palette").props.accessibilityRole).toBe("radiogroup");
    expect(screen.getByLabelText("Text size 115 percent").props.accessibilityLiveRegion).toBe("polite");
    expect(screen.getByRole("link", { name: "Visit glassgovernment.org" })).toBeTruthy();
    expect(screen.getByText("Developer testing")).toBeTruthy();

    await fireEvent.press(screen.getByRole("radio", { name: "Dark" }));
    expect(screen.getByRole("radio", { name: "Dark" }).props.accessibilityState).toMatchObject({ selected: true, checked: true });
    await fireEvent.press(screen.getByRole("radio", { name: "Colorblind-safe" }));
    expect(screen.getByRole("radio", { name: "Colorblind-safe" }).props.accessibilityState).toMatchObject({ selected: true, checked: true });
    await fireEvent.press(screen.getByRole("button", { name: "Larger text, now 115 percent" }));
    expect(screen.getByText("130%")).toBeTruthy();
    await fireEvent.press(screen.getByRole("radio", { name: "Single column" }));
    await fireEvent.press(screen.getByRole("radio", { name: "Large" }));
    await fireEvent.press(screen.getByRole("radio", { name: "Text" }));
    expect(saved).toEqual([
      { mode: "dark", palette: "default", textScale: 1.15, layoutMode: "auto", coverSize: "standard", defaultRecordView: "document" },
      { mode: "dark", palette: "colorblind", textScale: 1.15, layoutMode: "auto", coverSize: "standard", defaultRecordView: "document" },
      { mode: "dark", palette: "colorblind", textScale: 1.3, layoutMode: "auto", coverSize: "standard", defaultRecordView: "document" },
      { mode: "dark", palette: "colorblind", textScale: 1.3, layoutMode: "single", coverSize: "standard", defaultRecordView: "document" },
      { mode: "dark", palette: "colorblind", textScale: 1.3, layoutMode: "single", coverSize: "large", defaultRecordView: "document" },
      { mode: "dark", palette: "colorblind", textScale: 1.3, layoutMode: "single", coverSize: "large", defaultRecordView: "text" },
    ]);
  });
});
