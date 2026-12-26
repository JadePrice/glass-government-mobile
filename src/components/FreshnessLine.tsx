import React from "react";
import { StyleSheet, Text, View } from "react-native";
import { useTheme, useScaledStyles } from "../theme/ThemeContext";
import { asOfMillis } from "../data/asOf";
import type { SourceMode } from "../types/contracts";

export interface FreshnessLineProps {
  timestamp?: string | null;
  mode?: SourceMode | null;
  label?: string;
}

const MODE_LABELS: Record<SourceMode, string> = {
  live: "Live",
  cached: "Recent copy",
  stale: "Stale copy",
  fallback: "Saved copy",
  fixture: "Offline export",
  "offline-export": "Offline export",
};

export function formatTimestamp(raw?: string | null): string {
  if (!raw || !raw.trim()) {
    return "Timestamp unavailable";
  }
  // asOfMillis also reads ICS stamps ("20261204T120000Z"), which ICS meetings carry.
  const parsed = asOfMillis(raw);
  if (!parsed) {
    return raw.trim();
  }
  try {
    return new Date(parsed).toLocaleString(undefined, {
      year: "numeric",
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
    });
  } catch {
    return raw.trim();
  }
}

export function FreshnessLine({
  timestamp,
  mode = "offline-export",
  label,
}: FreshnessLineProps) {
  const styles = useScaledStyles(baseStyles);
  const { colors, status, radii, fontFamilies } = useTheme();

  const resolvedMode: SourceMode = mode ?? "offline-export";
  const badgeText = MODE_LABELS[resolvedMode] ?? "Offline export";

  const badgeColors =
    resolvedMode === "live" || resolvedMode === "cached"
      ? {
          bg: status["ok-bg"],
          border: status["ok-border"],
          ink: status["ok-ink"],
        }
      : resolvedMode === "stale"
        ? {
            bg: status["warn-bg"],
            border: status["warn-border"],
            ink: status["warn-ink"],
          }
        : {
            bg: colors["surface-sunk"],
            border: colors.rule,
            ink: colors["ink-soft"],
          };

  const prefix = label ?? (resolvedMode === "live" ? "Retrieved" : "As of");
  const formattedTime = formatTimestamp(timestamp);

  return (
    <View
      style={styles.row}
      accessibilityRole="text"
      accessibilityLabel={`${badgeText}. ${prefix} ${formattedTime}`}
    >
      <View
        style={[
          styles.badge,
          {
            backgroundColor: badgeColors.bg,
            borderColor: badgeColors.border,
            borderRadius: radii.radiusPill,
          },
        ]}
      >
        <Text
          style={[
            styles.badgeText,
            { color: badgeColors.ink, fontFamily: fontFamilies.display },
          ]}
        >
          {badgeText}
        </Text>
      </View>
      <Text
        style={[
          styles.timestamp,
          { color: colors["ink-soft"], fontFamily: fontFamilies.display },
        ]}
      >
        {prefix}: {formattedTime}
      </Text>
    </View>
  );
}

const baseStyles = StyleSheet.create({
  row: {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    gap: 8,
    paddingVertical: 4,
  },
  badge: {
    borderWidth: 1,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  badgeText: {
    fontSize: 12,
    fontWeight: "700",
  },
  timestamp: {
    fontSize: 12,
    lineHeight: 16,
  },
});
