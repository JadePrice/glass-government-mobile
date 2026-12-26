import React from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { minTouchTargetStyle, useTheme, useScaledStyles } from "../theme/ThemeContext";

export type GapBannerKind = "unavailable" | "none_listed";

export interface GapBannerProps {
  kind: GapBannerKind;
  subject?: string;
  reason?: string | null;
  /** For passing trouble only, never for a gap in the record itself. */
  onClose?: () => void;
}

export function GapBanner({ kind, subject, reason, onClose }: GapBannerProps) {
  const styles = useScaledStyles(baseStyles);
  const { colors, status, radii, fontFamilies } = useTheme();

  const isUnavailable = kind === "unavailable";
  const statusLabel = isUnavailable ? "Unavailable" : "None listed";
  const headingText = subject ? `${subject}: ${statusLabel}` : statusLabel;
  const bodyText =
    reason && reason.trim().length > 0
      ? reason.trim()
      : isUnavailable
        ? "Official source data is currently unavailable."
        : "The official record lists zero entries for this section.";

  const containerStyle = isUnavailable
    ? {
        backgroundColor: status["warn-bg"],
        borderColor: status["warn-border"],
      }
    : {
        backgroundColor: colors["surface-sunk"],
        borderColor: colors.rule,
      };

  const titleColor = isUnavailable ? status["warn-ink"] : colors.ink;
  const bodyColor = isUnavailable ? status["warn-ink"] : colors["ink-soft"];

  if (!isUnavailable) {
    // An empty section is information, not a problem: one quiet sentence.
    const line = `${subject ? `${subject}: ` : ""}${statusLabel}. ${bodyText}`;
    return (
      <Text
        accessibilityRole="text"
        style={[styles.quiet, { color: bodyColor, fontFamily: fontFamilies.body }]}
      >
        {line}
      </Text>
    );
  }

  return (
    <View style={[styles.banner, containerStyle, { borderRadius: radii.radius }]}>
      <View
        style={styles.words}
        accessible
        accessibilityRole="text"
        accessibilityLabel={`${headingText}. ${bodyText}`}
      >
        <Text style={[styles.subject, { color: titleColor, fontFamily: fontFamilies.display }]}>{headingText}</Text>
        <Text style={[styles.reason, { color: bodyColor, fontFamily: fontFamilies.body }]}>{bodyText}</Text>
      </View>
      {onClose ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Hide ${subject ?? "unavailable"} notice`}
          onPress={onClose}
          style={[minTouchTargetStyle, styles.close]}
        >
          <Text style={[styles.subject, { color: titleColor }]}>✕</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

const baseStyles = StyleSheet.create({
  banner: {
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 8,
    gap: 8,
    marginVertical: 6,
    flexDirection: "row",
    alignItems: "center",
  },
  words: {
    flex: 1,
    gap: 2,
  },
  close: {
    alignItems: "center",
    justifyContent: "center",
  },
  subject: {
    fontSize: 14,
    fontWeight: "700",
  },
  reason: {
    fontSize: 14,
    lineHeight: 20,
  },
  quiet: {
    fontSize: 14,
    lineHeight: 20,
    marginVertical: 6,
  },
});
