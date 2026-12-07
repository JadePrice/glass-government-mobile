import { useMemo } from "react";
import { useWindowDimensions } from "react-native";

export type LayoutTier = "compact" | "medium" | "wide";

export interface LayoutMetrics {
  width: number;
  height: number;
  tier: LayoutTier;
  isCompact: boolean;
  isMedium: boolean;
  isWide: boolean;
  columns: 1 | 2;
  proseMaxWidth: number;
  contentMaxWidth: number;
  thumbWidth: number;
  thumbHeight: number;
  displayFontBoost: number;
}

/**
 * Pure responsive breakpoint resolver for phone (`compact`), tablet portrait
 * (`medium`), and tablet landscape / split / Mac window (`wide`).
 */
export function resolveLayoutSize(width: number, height: number): LayoutMetrics {
  const safeWidth = Number.isFinite(width) && width > 0 ? width : 390;
  const safeHeight = Number.isFinite(height) && height > 0 ? height : 844;
  const tier: LayoutTier =
    safeWidth >= 1100 ? "wide" : safeWidth >= 768 ? "medium" : "compact";
  const isCompact = tier === "compact";
  const isMedium = tier === "medium";
  const isWide = tier === "wide";
  return {
    width: safeWidth,
    height: safeHeight,
    tier,
    isCompact,
    isMedium,
    isWide,
    columns: isCompact ? 1 : 2,
    proseMaxWidth: isCompact ? safeWidth : 760,
    contentMaxWidth: isCompact ? safeWidth : 1120,
    thumbWidth: isWide ? 112 : isMedium ? 96 : 64,
    thumbHeight: isWide ? 146 : isMedium ? 124 : 84,
    displayFontBoost: isWide ? 1.12 : isMedium ? 1.06 : 1.0,
  };
}

export function useLayout(): LayoutMetrics {
  const { width, height } = useWindowDimensions();
  return useMemo(() => resolveLayoutSize(width, height), [width, height]);
}
