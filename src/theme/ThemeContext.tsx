import React, { createContext, useContext, useEffect, useMemo, useState } from "react";
import { AccessibilityInfo, Platform, StyleSheet, useColorScheme } from "react-native";
import { TOKENS } from "./tokens";

export type ThemeMode = "system" | "light" | "dark";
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
  textScale: number;
  layoutMode?: LayoutModePref;
  coverSize?: CoverSizePref;
  defaultRecordView?: DefaultRecordViewPref;
}

export type ThemeColors = {
  readonly [K in keyof typeof TOKENS.light]: string;
};

export type StatusColors = typeof TOKENS.status;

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
  resolvedScheme: ResolvedColorScheme;
  isDark: boolean;
  setMode: (mode: ThemeMode) => void;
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

export function resolveThemePalette(scheme: ResolvedColorScheme): {
  colors: ThemeColors;
  status: StatusColors;
  activeButtonStyle: ActiveButtonStyle;
} {
  const colors: ThemeColors = scheme === "dark" ? TOKENS.dark : TOKENS.light;
  return {
    colors,
    status: TOKENS.status,
    activeButtonStyle: resolveActiveButtonStyle(colors),
  };
}

const DEFAULT_PALETTE = resolveThemePalette("light");

const DEFAULT_CONTEXT: ThemeContextValue = {
  mode: "system",
  resolvedScheme: "light",
  isDark: false,
  setMode: () => {},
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
  const [textScale, setTextScaleState] = useState<number>(DEFAULT_TEXT_SCALE);
  const [layoutMode, setLayoutModeState] = useState<LayoutModePref>("auto");
  const [coverSize, setCoverSizeState] = useState<CoverSizePref>("standard");
  const [defaultRecordView, setDefaultRecordViewState] = useState<DefaultRecordViewPref>("document");

  useEffect(() => {
    if (!loadedPrefs) return;
    setModeState(loadedPrefs.mode);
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
    const palette = resolveThemePalette(resolvedScheme);
    const emitPrefs = (overrides: Partial<ThemePrefs>) => {
      const next: ThemePrefs = {
        mode: overrides.mode ?? mode,
        textScale: overrides.textScale ?? textScale,
        layoutMode: overrides.layoutMode ?? layoutMode,
        coverSize: overrides.coverSize ?? coverSize,
        defaultRecordView: overrides.defaultRecordView ?? defaultRecordView,
      };
      onPrefsChange?.(next);
    };
    return {
      mode,
      resolvedScheme,
      isDark: resolvedScheme === "dark",
      setMode: (next: ThemeMode) => {
        setModeState(next);
        emitPrefs({ mode: next });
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
      colors: palette.colors,
      status: palette.status,
      radii: {
        radius: parsePx(TOKENS.radii.radius, 6),
        radiusPill: parsePx(TOKENS.radii["radius-pill"], 4),
      },
      fontFamilies: fontsLoaded ? getBundledFontFamilies() : getPlatformFontFamilies(),
      reduceMotion,
      activeButtonStyle: palette.activeButtonStyle,
    };
  }, [mode, resolvedScheme, reduceMotion, fontsLoaded, textScale, layoutMode, coverSize, defaultRecordView, onPrefsChange]);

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
  return useMemo(() => scaleStyles(styles, textScale), [styles, textScale]);
}
