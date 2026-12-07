import { useMemo } from "react";
import { useWindowDimensions } from "react-native";
import { useTheme, type CoverSizePref, type LayoutModePref } from "./ThemeContext";

export type LayoutTier = "compact" | "medium" | "wide";

export interface LayoutOptions {
  layoutMode?: LayoutModePref;
  coverSize?: CoverSizePref;
}

export interface LayoutMetrics {
  width: number;
  height: number;
  tier: LayoutTier;
  isCompact: boolean;
  isMedium: boolean;
  isWide: boolean;
  allowSplit: boolean;
  railWidth: number;
  columns: 1 | 2;
  proseMaxWidth: number;
  contentMaxWidth: number;
  thumbWidth: number;
  thumbHeight: number;
  displayFontBoost: number;
}

/**
 * Pure responsive breakpoint resolver for compact (`< 768dp`), medium
 * (`768..1099dp`), and wide (`>= 1100dp`) layouts.
 */
export function resolveLayoutSize(
  width: number,
  height: number,
  options?: LayoutOptions,
): LayoutMetrics {
  const safeWidth = Number.isFinite(width) && width > 0 ? width : 390;
  const safeHeight = Number.isFinite(height) && height > 0 ? height : 844;
  const tier: LayoutTier =
    safeWidth >= 1100 ? "wide" : safeWidth >= 768 ? "medium" : "compact";
  const isCompact = tier === "compact";
  const isMedium = tier === "medium";
  const isWide = tier === "wide";
  const layoutMode = options?.layoutMode ?? "auto";
  const largeCovers = options?.coverSize === "large";

  const columns: 1 | 2 = isCompact || layoutMode === "single" ? 1 : 2;
  const allowSplit = !isCompact && (layoutMode === "split" ? true : layoutMode === "single" ? false : isWide);
  const railWidth = isWide ? 220 : isMedium ? 88 : 0;

  const baseThumbWidth = isWide ? 112 : isMedium ? 96 : 64;
  const baseThumbHeight = isWide ? 146 : isMedium ? 124 : 84;
  const thumbWidth = largeCovers ? (isWide ? 140 : isMedium ? 120 : 80) : baseThumbWidth;
  const thumbHeight = largeCovers ? (isWide ? 182 : isMedium ? 156 : 104) : baseThumbHeight;

  return {
    width: safeWidth,
    height: safeHeight,
    tier,
    isCompact,
    isMedium,
    isWide,
    allowSplit,
    railWidth,
    columns,
    proseMaxWidth: isCompact ? safeWidth : 760,
    contentMaxWidth: isCompact ? safeWidth : 1120,
    thumbWidth,
    thumbHeight,
    displayFontBoost: isWide ? 1.15 : isMedium ? 1.08 : 1.0,
  };
}

export function useLayout(): LayoutMetrics {
  const { width, height } = useWindowDimensions();
  const { layoutMode, coverSize } = useTheme();
  return useMemo(
    () => resolveLayoutSize(width, height, { layoutMode, coverSize }),
    [width, height, layoutMode, coverSize],
  );
}
