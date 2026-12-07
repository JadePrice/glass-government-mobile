import type { JurisdictionSlug } from "../types/contracts";
import type { SqliteAdapter } from "./db";
import { clampTextScale, type ThemeMode, type ThemePrefs } from "../theme/ThemeContext";

/**
 * Display and navigation preferences, kept in sync_meta.
 * "Wipe all local data" clears sync_meta, so it also resets these to the
 * defaults: follow the device, normal size, Madison jurisdiction.
 */
const MODE_KEY = "pref_theme_mode";
const SCALE_KEY = "pref_text_scale";
const JURISDICTION_KEY = "pref_jurisdiction";
const MODES: readonly ThemeMode[] = ["system", "light", "dark"];

export const DEFAULT_PREFS: ThemePrefs = { mode: "system", textScale: 1 };
export const DEFAULT_JURISDICTION: JurisdictionSlug = "madison";

export async function loadPrefs(db: SqliteAdapter): Promise<ThemePrefs> {
  const rows = await db.getAllAsync<{ key: string; value: string }>(
    "SELECT key, value FROM sync_meta WHERE key IN (?, ?)",
    [MODE_KEY, SCALE_KEY],
  );
  const byKey = new Map((rows ?? []).map((r) => [r.key, r.value]));
  const mode = byKey.get(MODE_KEY);
  return {
    mode: MODES.includes(mode as ThemeMode) ? (mode as ThemeMode) : DEFAULT_PREFS.mode,
    textScale: byKey.has(SCALE_KEY) ? clampTextScale(byKey.get(SCALE_KEY)) : DEFAULT_PREFS.textScale,
  };
}

export async function savePrefs(db: SqliteAdapter, prefs: ThemePrefs): Promise<void> {
  const now = new Date().toISOString();
  for (const [key, value] of [
    [MODE_KEY, prefs.mode],
    [SCALE_KEY, String(clampTextScale(prefs.textScale))],
  ] as const) {
    await db.runAsync(
      "INSERT INTO sync_meta (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at",
      [key, value, now],
    );
  }
}

export async function loadSelectedJurisdiction(db: SqliteAdapter): Promise<JurisdictionSlug> {
  const row = await db.getFirstAsync<{ value: string }>(
    "SELECT value FROM sync_meta WHERE key = ?",
    [JURISDICTION_KEY],
  );
  const clean = (row?.value ?? "").trim().toLowerCase();
  return clean || DEFAULT_JURISDICTION;
}

export async function saveSelectedJurisdiction(
  db: SqliteAdapter,
  slug: JurisdictionSlug,
): Promise<void> {
  const clean = (slug ?? "").trim().toLowerCase() || DEFAULT_JURISDICTION;
  await db.runAsync(
    "INSERT INTO sync_meta (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at",
    [JURISDICTION_KEY, clean, new Date().toISOString()],
  );
}
