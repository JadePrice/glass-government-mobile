import type { JurisdictionSlug } from "../types/contracts";
import type { SqliteAdapter } from "./db";
import {
  clampTextScale, DEFAULT_TEXT_SCALE,
  type CoverSizePref,
  type DefaultRecordViewPref,
  type LayoutModePref,
  type PalettePref,
  type ThemeMode,
  type ThemePrefs,
} from "../theme/ThemeContext";

/**
 * Display and navigation preferences, kept in sync_meta.
 * "Wipe all local data" clears sync_meta, so it also resets these to the
 * defaults: follow the device, normal size, Madison jurisdiction.
 */
const MODE_KEY = "pref_theme_mode";
const PALETTE_KEY = "pref_palette";
const SCALE_KEY = "pref_text_scale";
const LAYOUT_KEY = "pref_layout_mode";
const COVER_KEY = "pref_cover_size";
const RECORD_VIEW_KEY = "pref_default_record_view";
const JURISDICTION_KEY = "pref_jurisdiction";
const MODES: readonly ThemeMode[] = ["system", "light", "dark"];
const PALETTES: readonly PalettePref[] = ["default", "colorblind"];
const LAYOUT_MODES: readonly LayoutModePref[] = ["auto", "single", "split"];
const COVER_SIZES: readonly CoverSizePref[] = ["standard", "large"];
const RECORD_VIEWS: readonly DefaultRecordViewPref[] = ["document", "text"];

export const DEFAULT_PREFS: Required<ThemePrefs> = {
  mode: "system",
  palette: "default",
  textScale: DEFAULT_TEXT_SCALE,
  layoutMode: "auto",
  coverSize: "standard",
  defaultRecordView: "document",
};
export const DEFAULT_JURISDICTION: JurisdictionSlug = "madison";

export async function loadPrefs(db: SqliteAdapter): Promise<Required<ThemePrefs>> {
  const rows = await db.getAllAsync<{ key: string; value: string }>(
    "SELECT key, value FROM sync_meta WHERE key IN (?, ?, ?, ?, ?, ?)",
    [MODE_KEY, PALETTE_KEY, SCALE_KEY, LAYOUT_KEY, COVER_KEY, RECORD_VIEW_KEY],
  );
  const byKey = new Map((rows ?? []).map((r) => [r.key, r.value]));
  const mode = byKey.get(MODE_KEY);
  const palette = byKey.get(PALETTE_KEY);
  const layoutMode = byKey.get(LAYOUT_KEY);
  const coverSize = byKey.get(COVER_KEY);
  const defaultRecordView = byKey.get(RECORD_VIEW_KEY);
  return {
    mode: MODES.includes(mode as ThemeMode) ? (mode as ThemeMode) : DEFAULT_PREFS.mode,
    palette: PALETTES.includes(palette as PalettePref) ? (palette as PalettePref) : DEFAULT_PREFS.palette,
    textScale: byKey.has(SCALE_KEY) ? clampTextScale(byKey.get(SCALE_KEY)) : DEFAULT_PREFS.textScale,
    layoutMode: LAYOUT_MODES.includes(layoutMode as LayoutModePref)
      ? (layoutMode as LayoutModePref)
      : DEFAULT_PREFS.layoutMode,
    coverSize: COVER_SIZES.includes(coverSize as CoverSizePref)
      ? (coverSize as CoverSizePref)
      : DEFAULT_PREFS.coverSize,
    defaultRecordView: RECORD_VIEWS.includes(defaultRecordView as DefaultRecordViewPref)
      ? (defaultRecordView as DefaultRecordViewPref)
      : DEFAULT_PREFS.defaultRecordView,
  };
}

export async function savePrefs(db: SqliteAdapter, prefs: ThemePrefs): Promise<void> {
  const now = new Date().toISOString();
  const pairs: readonly (readonly [string, string])[] = [
    [MODE_KEY, prefs.mode],
    [PALETTE_KEY, prefs.palette ?? DEFAULT_PREFS.palette],
    [SCALE_KEY, String(clampTextScale(prefs.textScale))],
    [LAYOUT_KEY, prefs.layoutMode ?? DEFAULT_PREFS.layoutMode],
    [COVER_KEY, prefs.coverSize ?? DEFAULT_PREFS.coverSize],
    [RECORD_VIEW_KEY, prefs.defaultRecordView ?? DEFAULT_PREFS.defaultRecordView],
  ];
  for (const [key, value] of pairs) {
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
