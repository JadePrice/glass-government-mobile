import React from "react";
import { Image, StyleSheet, Text, View } from "react-native";
import { useTheme } from "../theme/ThemeContext";

export interface BrandMarkProps {
  variant?: "horizontal" | "mark";
  height?: number;
  decorative?: boolean;
  /**
   * One word per line, for the narrow tablet sidebar. Each word shrinks to fit
   * its line, so "Government" never breaks inside the word.
   */
  stacked?: boolean;
}

const ASSETS = {
  mark: require("../../assets/brand/icon-any-192.png"),
} as const;

/**
 * Understated Direction C Glass Government mark/lockup. The horizontal
 * lockup is the kit's mark (`icon-any-192.png`) beside the name set as live
 * text, not the kit's PNG lockup: at app sizes the PNG's wordmark came out
 * around 6 pt and ignored the app text size. Live text stays readable,
 * follows the theme colors and scales with Settings > Text size.
 */
export function BrandMark({
  variant = "horizontal",
  height = 24,
  decorative = true,
  stacked = false,
}: BrandMarkProps) {
  const { colors, fontFamilies, textScale } = useTheme();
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

  const wordSize = Math.round(17 * textScale);
  const wordStyle = { color: colors.ink, fontFamily: fontFamilies.display, fontSize: wordSize };
  const glassStyle =
    fontFamilies.display === "AtkinsonHyperlegible-Regular"
      ? { fontFamily: "AtkinsonHyperlegible-Bold" }
      : styles.glass;
  return (
    <View
      accessible={!decorative}
      accessibilityRole={decorative ? undefined : "image"}
      accessibilityLabel={decorative ? undefined : "Glass Government"}
      importantForAccessibility={decorative ? "no-hide-descendants" : "yes"}
      accessibilityElementsHidden={decorative}
      style={[styles.wrap, stacked && styles.wrapStacked]}
    >
      <Image
        source={ASSETS.mark}
        accessibilityIgnoresInvertColors
        accessible={false}
        resizeMode="contain"
        style={{ width: safeHeight, height: safeHeight, borderRadius: 4 }}
      />
      {stacked ? (
        <View style={styles.stack}>
          {["Glass", "Government"].map((word, i) => (
            <Text
              key={word}
              accessible={false}
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.4}
              style={[styles.word, wordStyle, i === 0 && glassStyle]}
            >
              {word}
            </Text>
          ))}
        </View>
      ) : (
        <Text accessible={false} style={[styles.word, wordStyle]}>
          <Text style={glassStyle}>Glass</Text> Government
        </Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    alignSelf: "flex-start",
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    flexShrink: 1,
  },
  wrapStacked: {
    flex: 1,
    minWidth: 0,
  },
  stack: {
    flex: 1,
    minWidth: 0,
  },
  word: {
    flexShrink: 1,
    fontWeight: "400",
  },
  glass: {
    fontWeight: "700",
  },
});
