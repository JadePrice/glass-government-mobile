import React from "react";
import { Image, StyleSheet, Text, View } from "react-native";
import { useTheme } from "../theme/ThemeContext";

export interface BrandMarkProps {
  variant?: "horizontal" | "mark";
  height?: number;
  decorative?: boolean;
}

const ASSETS = {
  lightHorizontal: require("../../assets/brand/logo-horizontal-light@2x.png"),
  darkHorizontal: require("../../assets/brand/logo-horizontal-dark@2x.png"),
  mark: require("../../assets/brand/icon-any-192.png"),
} as const;

/**
 * Understated Direction C Glass Government mark/lockup using the canonical
 * brand kit assets (`logo-horizontal-light@2x.png`, `logo-horizontal-dark@2x.png`,
 * and `icon-any-192.png`).
 */
export function BrandMark({
  variant = "horizontal",
  height = 24,
  decorative = true,
}: BrandMarkProps) {
  const { isDark, colors, fontFamilies } = useTheme();
  const safeHeight = Math.max(20, Math.min(36, Math.round(height)));

  if (variant === "mark") {
    return (
      <Image
        source={ASSETS.mark}
        accessibilityIgnoresInvertColors
        accessible={!decorative}
        accessibilityLabel={decorative ? undefined : "Glass Government"}
        resizeMode="contain"
        style={{ width: safeHeight, height: safeHeight, borderRadius: 4 }}
      />
    );
  }

  // Horizontal lockup asset aspect ratio is roughly 4.9:1 (`196x40` scaled)
  const width = Math.round(safeHeight * 4.9);
  const source = isDark ? ASSETS.darkHorizontal : ASSETS.lightHorizontal;

  return (
    <View
      accessible={!decorative}
      accessibilityRole={decorative ? undefined : "image"}
      accessibilityLabel={decorative ? undefined : "Glass Government"}
      style={styles.wrap}
    >
      <Image
        source={source}
        accessibilityIgnoresInvertColors
        accessible={false}
        resizeMode="contain"
        style={{ width, height: safeHeight }}
      />
      {/* Accessible fallback text kept visually minimal if image fails to decode in tests */}
      {false ? (
        <Text style={{ color: colors.ink, fontFamily: fontFamilies.display }}>
          Glass Government
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    alignSelf: "flex-start",
    justifyContent: "center",
  },
});
