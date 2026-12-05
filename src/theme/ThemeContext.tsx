import React, { createContext, useContext, useEffect, useMemo, useState } from "react";
import { AccessibilityInfo, Platform, useColorScheme } from "react-native";
import { TOKENS } from "./tokens";

export type ThemeMode = "system" | "light" | "dark";
export type ResolvedColorScheme = "light" | "dark";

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

export const TOUCH_TARGET_MIN = 44;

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
    body: Platform.select({ ios: "Georgia", android: "serif", default: "serif" }) ?? "serif",
    display:
      Platform.select({ ios: "System", android: "sans-serif", default: "sans-serif" }) ??
      "sans-serif",
    mono:
      Platform.select({ ios: "Menlo", android: "monospace", default: "monospace" }) ?? "monospace",
  };
}

export function getBundledFontFamilies(): FontFamilies {
  return {
    body: "Spectral-Regular",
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
}

export function ThemeProvider({
  children,
  initialMode = "system",
  fontsLoaded = false,
}: ThemeProviderProps) {
  const systemScheme = useColorScheme();
  const [mode, setMode] = useState<ThemeMode>(initialMode);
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
    return {
      mode,
      resolvedScheme,
      isDark: resolvedScheme === "dark",
      setMode,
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
  }, [mode, resolvedScheme, reduceMotion, fontsLoaded]);

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme(): ThemeContextValue {
  return useContext(ThemeContext);
}
