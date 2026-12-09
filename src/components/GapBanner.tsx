import React from "react";
import { StyleSheet, Text, View } from "react-native";
import { useTheme, useScaledStyles } from "../theme/ThemeContext";

export type GapBannerKind = "unavailable" | "none_listed";

export interface GapBannerProps {
  kind: GapBannerKind;
  subject?: string;
  reason?: string | null;
}

export function GapBanner({ kind, subject, reason }: GapBannerProps) {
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
    <View
      style={[
        styles.banner,
        containerStyle,
        { borderRadius: radii.radius },
      ]}
      accessibilityRole="text"
      accessibilityLabel={`${headingText}. ${bodyText}`}
    >
      <View style={styles.row}>
        <View
          style={[
            styles.tag,
            {
              borderColor: isUnavailable ? status["warn-border"] : colors.rule,
              backgroundColor: isUnavailable ? colors.surface : colors["page-bg"],
              borderRadius: radii.radiusPill,
            },
          ]}
        >
          <Text
            style={[
              styles.tagText,
              { color: titleColor, fontFamily: fontFamilies.display },
            ]}
          >
            {statusLabel}
          </Text>
        </View>
        {subject ? (
          <Text
            style={[
              styles.subject,
              { color: titleColor, fontFamily: fontFamilies.display },
            ]}
          >
            {subject}
          </Text>
        ) : null}
      </View>
      <Text
        style={[
          styles.reason,
          { color: bodyColor, fontFamily: fontFamilies.body },
        ]}
      >
        {bodyText}
      </Text>
    </View>
  );
}

const baseStyles = StyleSheet.create({
  banner: {
    borderWidth: 1,
    padding: 12,
    gap: 6,
    marginVertical: 6,
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    gap: 8,
  },
  tag: {
    borderWidth: 1,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  tagText: {
    fontSize: 12,
    fontWeight: "700",
    textTransform: "uppercase",
    letterSpacing: 0.5,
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
