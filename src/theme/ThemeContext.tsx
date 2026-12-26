import React, { createContext, useContext, useEffect, useMemo, useState } from "react";
import { AccessibilityInfo, Platform, StyleSheet, useColorScheme, useWindowDimensions } from "react-native";
import { TOKENS } from "./tokens";

export type ThemeMode = "system" | "light" | "dark";
export type PalettePref = "default" | "colorblind";
export type ResolvedColorScheme = "light" | "dark";
export type LayoutModePref = "auto" | "single" | "split";
export type CoverSizePref = "standard" | "large";
export type DefaultRecordViewPref = "document" | "text";

/**
 * App-wide text size, on top of the device's own Larger Text setting (which
 * React Native already applies). One step list so the Settings control and the
 * stored value can't disagree.
 */
export const TEXT_SCALE_STEPS = [0.85, 1, 1.15, 1.3, 1.5, 1.75, 2] as const;

/** Text size until someone picks one in Settings (owner request 2026-12-07: a bit bigger). */
export const DEFAULT_TEXT_SCALE = 1.15;

export function clampTextScale(value: unknown): number {
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n)) return DEFAULT_TEXT_SCALE;
  let best: number = TEXT_SCALE_STEPS[0];
  for (const s of TEXT_SCALE_STEPS) if (Math.abs(s - n) < Math.abs(best - n)) best = s;
  return best;
}

export interface ThemePrefs {
  mode: ThemeMode;
  palette?: PalettePref;
  textScale: number;
  layoutMode?: LayoutModePref;
  coverSize?: CoverSizePref;
  defaultRecordView?: DefaultRecordViewPref;
}

export type ThemeColors = {
  readonly [K in keyof typeof TOKENS.light]: string;
};

export type StatusColors = {
  readonly [K in keyof typeof TOKENS.status]: string;
};

export interface FontFamilies {
  body: string;
  display: string;
  mono: string;
}

export interface ActiveButtonStyle {
  container: {
    backgroundColor: string;
    borderColor: string;
  };
  text: {
    color: string;
  };
}

export interface ThemeContextValue {
  mode: ThemeMode;
  palette: PalettePref;
  resolvedScheme: ResolvedColorScheme;
  isDark: boolean;
  setMode: (mode: ThemeMode) => void;
  setPalette: (palette: PalettePref) => void;
  textScale: number;
  setTextScale: (scale: number) => void;
  layoutMode: LayoutModePref;
  setLayoutMode: (layoutMode: LayoutModePref) => void;
  coverSize: CoverSizePref;
  setCoverSize: (coverSize: CoverSizePref) => void;
  defaultRecordView: DefaultRecordViewPref;
  setDefaultRecordView: (view: DefaultRecordViewPref) => void;
  colors: ThemeColors;
  status: StatusColors;
  /** Filled star of a favorite or starred body. */
  starColor: string;
  radii: {
    radius: number;
    radiusPill: number;
  };
  fontFamilies: FontFamilies;
  reduceMotion: boolean;
  activeButtonStyle: ActiveButtonStyle;
}

// 48: Android's minimum (48 dp), used on both platforms (owner, 2026-12-08).
export const TOUCH_TARGET_MIN = 48;

export const minTouchTargetStyle = {
  minHeight: TOUCH_TARGET_MIN,
  minWidth: TOUCH_TARGET_MIN,
} as const;

function parsePx(raw: string, fallback: number): number {
  const n = Number.parseFloat(raw);
  return Number.isFinite(n) ? n : fallback;
}

export function getPlatformFontFamilies(): FontFamilies {
  // Use reliable platform families as clean fallbacks until bundled TTF assets finish loading.
  return {
    body:
      Platform.select({ ios: "System", android: "sans-serif", default: "sans-serif" }) ??
      "sans-serif",
    display:
      Platform.select({ ios: "System", android: "sans-serif", default: "sans-serif" }) ??
      "sans-serif",
    mono:
      Platform.select({ ios: "Menlo", android: "monospace", default: "monospace" }) ?? "monospace",
  };
}

export function getBundledFontFamilies(): FontFamilies {
  return {
    // Body text is Atkinson Hyperlegible too (owner request 2026-12-07):
    // it was designed for legibility, which matters more here than an
    // editorial serif.
    body: "AtkinsonHyperlegible-Regular",
    display: "AtkinsonHyperlegible-Regular",
    mono: "AtkinsonHyperlegibleMono-Regular",
  };
}

/**
 * Enforces GG-RRPM-02: active controls pair `accent` background with `on-accent` foreground
 * so dark mode renders dark ink (#191511) on warm parchment (#e8e4dd), never low-contrast salmon/grey.
 */
export function resolveActiveButtonStyle(colors: ThemeColors): ActiveButtonStyle {
  return {
    container: {
      backgroundColor: colors.accent,
      borderColor: colors.accent,
    },
    text: {
      color: colors["on-accent"],
    },
  };
}

const COLORBLIND_LIGHT_COLORS: ThemeColors = {
  ...TOKENS.light,
  accent: "#004477",
  focus: "#005288",
  ink: "#1a1410",
  "ink-soft": "#3d352e",
  link: "#005288",
  "on-accent": "#ffffff",
  "page-ink": "#1a1410",
  "page-ink-soft": "#3d352e",
  "page-link": "#005288",
  rule: "rgba(26, 20, 16, 0.55)",
};

const COLORBLIND_DARK_COLORS: ThemeColors = {
  ...TOKENS.dark,
  accent: "#7cc6fe",
  focus: "#7cc6fe",
  ink: "#f4f1ea",
  "ink-soft": "#d2cdc4",
  link: "#7cc6fe",
  "on-accent": "#0d151d",
  "page-ink": "#f4f1ea",
  "page-ink-soft": "#d2cdc4",
  "page-link": "#7cc6fe",
  rule: "rgba(244, 241, 234, 0.5)",
};

// Okabe-Ito-inspired blue / amber / plum pairs (no red/green ambiguity, WCAG AA+ contrast).
const COLORBLIND_LIGHT_STATUS: StatusColors = {
  "ok-bg": "#e6f2fa",
  "ok-border": "#005288",
  "ok-ink": "#003c66",
  "warn-bg": "#fff4d6",
  "warn-border": "#946000",
  "warn-ink": "#613e00",
  "bad-bg": "#fceaf4",
  "bad-border": "#8f2460",
  "bad-ink": "#6b1345",
};

const COLORBLIND_DARK_STATUS: StatusColors = {
  "ok-bg": "#0e2a3d",
  "ok-border": "#56b4e9",
  "ok-ink": "#b3e0fa",
  "warn-bg": "#332200",
  "warn-border": "#e69f00",
  "warn-ink": "#ffd980",
  "bad-bg": "#381226",
  "bad-border": "#e082b4",
  "bad-ink": "#fbd2e8",
};

const CIVIC_LIGHT_COLORS: ThemeColors = {
  ...TOKENS.light,
  accent: "#304B5D",
  "on-accent": "#fdfcf9",
  focus: "#0E5A9D",
  link: "#7B3D32",
  "page-link": "#7B3D32",
  // Outlines of buttons and text boxes: at least 3 to 1.
  rule: "rgba(41, 31, 24, 0.52)",
};

const CIVIC_DARK_COLORS: ThemeColors = {
  ...TOKENS.dark,
  accent: "#7ab3d6",
  "on-accent": "#121b22",
  focus: "#7ab3d6",
  link: "#eb8376",
  "page-link": "#eb8376",
  rule: "rgba(232, 228, 221, 0.40)",
};

// Status text also sits straight on the page and on cards, so each ink reads
// on those too (at least 4.5 to 1), not only on its own background.
const CIVIC_LIGHT_STATUS: StatusColors = {
  ...TOKENS.status,
  "warn-ink": "#735a12",
};

const CIVIC_DARK_STATUS: StatusColors = {
  "ok-bg": "#12291d",
  "ok-border": "#6fb58d",
  "ok-ink": "#a9dcbd",
  "warn-bg": "#2e2408",
  "warn-border": "#c9a640",
  "warn-ink": "#f0d27a",
  "bad-bg": "#3a1818",
  "bad-border": "#d98a8a",
  "bad-ink": "#f7b9b9",
};

const STAR_COLOR = { light: "#8f6400", dark: "#d49b00" } as const;

export function resolveThemePalette(
  scheme: ResolvedColorScheme,
  palette: PalettePref = "default",
): {
  colors: ThemeColors;
  status: StatusColors;
  starColor: string;
  activeButtonStyle: ActiveButtonStyle;
} {
  if (palette === "colorblind") {
    const colors = scheme === "dark" ? COLORBLIND_DARK_COLORS : COLORBLIND_LIGHT_COLORS;
    const status = scheme === "dark" ? COLORBLIND_DARK_STATUS : COLORBLIND_LIGHT_STATUS;
    return {
      colors,
      status,
      starColor: STAR_COLOR[scheme],
      activeButtonStyle: resolveActiveButtonStyle(colors),
    };
  }
  const colors: ThemeColors = scheme === "dark" ? CIVIC_DARK_COLORS : CIVIC_LIGHT_COLORS;
  return {
    colors,
    status: scheme === "dark" ? CIVIC_DARK_STATUS : CIVIC_LIGHT_STATUS,
    starColor: STAR_COLOR[scheme],
    activeButtonStyle: resolveActiveButtonStyle(colors),
  };
}

const DEFAULT_PALETTE = resolveThemePalette("light", "default");

const DEFAULT_CONTEXT: ThemeContextValue = {
  mode: "system",
  palette: "default",
  resolvedScheme: "light",
  isDark: false,
  setMode: () => {},
  setPalette: () => {},
  textScale: DEFAULT_TEXT_SCALE,
  setTextScale: () => {},
  layoutMode: "auto",
  setLayoutMode: () => {},
  coverSize: "standard",
  setCoverSize: () => {},
  defaultRecordView: "document",
  setDefaultRecordView: () => {},
  colors: DEFAULT_PALETTE.colors,
  status: DEFAULT_PALETTE.status,
  starColor: DEFAULT_PALETTE.starColor,
  radii: {
    radius: parsePx(TOKENS.radii.radius, 6),
    radiusPill: parsePx(TOKENS.radii["radius-pill"], 4),
  },
  fontFamilies: getPlatformFontFamilies(),
  reduceMotion: false,
  activeButtonStyle: DEFAULT_PALETTE.activeButtonStyle,
};

const ThemeContext = createContext<ThemeContextValue>(DEFAULT_CONTEXT);

export interface ThemeProviderProps {
  children: React.ReactNode;
  initialMode?: ThemeMode;
  fontsLoaded?: boolean;
  /** Saved preferences, once loaded (they arrive after the first render). */
  loadedPrefs?: ThemePrefs | null;
  /** Called after the person changes the theme or text size, to save it. */
  onPrefsChange?: (prefs: ThemePrefs) => void;
}

export function ThemeProvider({
  children,
  initialMode = "system",
  fontsLoaded = false,
  loadedPrefs = null,
  onPrefsChange,
}: ThemeProviderProps) {
  const systemScheme = useColorScheme();
  const [mode, setModeState] = useState<ThemeMode>(initialMode);
  const [palette, setPaletteState] = useState<PalettePref>("default");
  const [textScale, setTextScaleState] = useState<number>(DEFAULT_TEXT_SCALE);
  const [layoutMode, setLayoutModeState] = useState<LayoutModePref>("auto");
  const [coverSize, setCoverSizeState] = useState<CoverSizePref>("standard");
  const [defaultRecordView, setDefaultRecordViewState] = useState<DefaultRecordViewPref>("document");

  useEffect(() => {
    if (!loadedPrefs) return;
    setModeState(loadedPrefs.mode);
    if (loadedPrefs.palette) setPaletteState(loadedPrefs.palette);
    setTextScaleState(clampTextScale(loadedPrefs.textScale));
    if (loadedPrefs.layoutMode) setLayoutModeState(loadedPrefs.layoutMode);
    if (loadedPrefs.coverSize) setCoverSizeState(loadedPrefs.coverSize);
    if (loadedPrefs.defaultRecordView) setDefaultRecordViewState(loadedPrefs.defaultRecordView);
  }, [loadedPrefs]);
  const [reduceMotion, setReduceMotion] = useState<boolean>(false);

  useEffect(() => {
    let active = true;
    if (typeof AccessibilityInfo?.isReduceMotionEnabled === "function") {
      AccessibilityInfo.isReduceMotionEnabled()
        .then((enabled) => {
          if (active) setReduceMotion(Boolean(enabled));
        })
        .catch(() => {});
    }
    const sub =
      typeof AccessibilityInfo?.addEventListener === "function"
        ? AccessibilityInfo.addEventListener("reduceMotionChanged", (enabled: boolean) => {
            if (active) setReduceMotion(Boolean(enabled));
          })
        : null;
    return () => {
      active = false;
      sub?.remove?.();
    };
  }, []);

  const resolvedScheme: ResolvedColorScheme =
    mode === "system" ? (systemScheme === "dark" ? "dark" : "light") : mode;

  const value = useMemo<ThemeContextValue>(() => {
    const resolvedPalette = resolveThemePalette(resolvedScheme, palette);
    const emitPrefs = (overrides: Partial<ThemePrefs>) => {
      const next: ThemePrefs = {
        mode: overrides.mode ?? mode,
        palette: overrides.palette ?? palette,
        textScale: overrides.textScale ?? textScale,
        layoutMode: overrides.layoutMode ?? layoutMode,
        coverSize: overrides.coverSize ?? coverSize,
        defaultRecordView: overrides.defaultRecordView ?? defaultRecordView,
      };
      onPrefsChange?.(next);
    };
    return {
      mode,
      palette,
      resolvedScheme,
      isDark: resolvedScheme === "dark",
      setMode: (next: ThemeMode) => {
        setModeState(next);
        emitPrefs({ mode: next });
      },
      setPalette: (next: PalettePref) => {
        setPaletteState(next);
        emitPrefs({ palette: next });
      },
      textScale,
      setTextScale: (next: number) => {
        const v = clampTextScale(next);
        setTextScaleState(v);
        emitPrefs({ textScale: v });
      },
      layoutMode,
      setLayoutMode: (next: LayoutModePref) => {
        setLayoutModeState(next);
        emitPrefs({ layoutMode: next });
      },
      coverSize,
      setCoverSize: (next: CoverSizePref) => {
        setCoverSizeState(next);
        emitPrefs({ coverSize: next });
      },
      defaultRecordView,
      setDefaultRecordView: (next: DefaultRecordViewPref) => {
        setDefaultRecordViewState(next);
        emitPrefs({ defaultRecordView: next });
      },
      colors: resolvedPalette.colors,
      status: resolvedPalette.status,
      starColor: resolvedPalette.starColor,
      radii: {
        radius: parsePx(TOKENS.radii.radius, 6),
        radiusPill: parsePx(TOKENS.radii["radius-pill"], 4),
      },
      fontFamilies: fontsLoaded ? getBundledFontFamilies() : getPlatformFontFamilies(),
      reduceMotion,
      activeButtonStyle: resolvedPalette.activeButtonStyle,
    };
  }, [mode, palette, resolvedScheme, reduceMotion, fontsLoaded, textScale, layoutMode, coverSize, defaultRecordView, onPrefsChange]);

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme(): ThemeContextValue {
  return useContext(ThemeContext);
}

type NamedStyles = Record<string, Record<string, unknown>>;

/** A copy of a StyleSheet with fontSize and lineHeight times `scale`. */
export function scaleStyles<T extends NamedStyles>(styles: T, scale: number): T {
  if (scale === 1) return styles;
  const out: NamedStyles = {};
  for (const [name, style] of Object.entries(styles)) {
    const flat = (StyleSheet.flatten(style as never) ?? {}) as Record<string, unknown>;
    const next: Record<string, unknown> = { ...flat };
    for (const key of ["fontSize", "lineHeight"]) {
      if (typeof flat[key] === "number") next[key] = Math.round((flat[key] as number) * scale * 10) / 10;
    }
    out[name] = next;
  }
  return out as T;
}

/**
 * The app-wide text size for a component's StyleSheet: call it in the
 * component and use what it returns in place of the module's styles.
 */
export function useScaledStyles<T extends NamedStyles>(styles: T): T {
  const { textScale } = useTheme();
  const { width } = useWindowDimensions();
  const desktopBoost = width >= 768 ? 1.12 : 1;
  const effectiveScale = Math.round(textScale * desktopBoost * 100) / 100;
  return useMemo(() => scaleStyles(styles, effectiveScale), [styles, effectiveScale]);
}
