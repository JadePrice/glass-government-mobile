import React from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { minTouchTargetStyle, useScaledStyles, useTheme } from "../theme/ThemeContext";

export interface CivicBriefingNextMeeting {
  title: string;
  date: string;
}

export interface CivicBriefingWatchedAlert {
  query: string;
  new_count: number;
}

export interface CivicBriefingCardProps {
  placeLabel: string;
  upcomingMeetingsCount: number;
  nextMeeting?: CivicBriefingNextMeeting | null;
  watchedAlerts: Array<CivicBriefingWatchedAlert>;
  pendingFoiaCount: number;
  onOpenMeetings: () => void;
  onOpenSearch: (query: string) => void;
  onOpenRequests: () => void;
  onDismiss: () => void;
}

export function CivicBriefingCard({
  placeLabel,
  upcomingMeetingsCount,
  nextMeeting,
  watchedAlerts,
  pendingFoiaCount,
  onOpenMeetings,
  onOpenSearch,
  onOpenRequests,
  onDismiss,
}: CivicBriefingCardProps) {
  const styles = useScaledStyles(baseStyles);
  const { colors, radii, fontFamilies } = useTheme();

  const activeAlerts = watchedAlerts.filter((alert) => alert.new_count > 0);

  return (
    <View
      testID="civic-briefing-card"
      style={[
        styles.card,
        {
          backgroundColor: colors.surface,
          borderColor: colors.rule,
          borderRadius: radii.radius,
        },
      ]}
    >
      <View style={styles.header}>
        <View style={styles.headerText}>
          <Text
            style={[
              styles.placeLabel,
              { color: colors["ink-soft"], fontFamily: fontFamilies.mono },
            ]}
          >
            {placeLabel}
          </Text>
          <Text
            accessibilityRole="header"
            style={[
              styles.title,
              { color: colors.ink, fontFamily: fontFamilies.display },
            ]}
          >
            Your Civic Briefing
          </Text>
        </View>

        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Dismiss"
          accessibilityHint="Dismisses Your Civic Briefing."
          onPress={onDismiss}
          style={[
            styles.dismissBtn,
            minTouchTargetStyle,
            {
              backgroundColor: colors["surface-sunk"],
              borderColor: colors.rule,
              borderRadius: radii.radiusPill,
            },
          ]}
        >
          <Text
            style={[
              styles.dismissText,
              { color: colors["ink-soft"], fontFamily: fontFamilies.body },
            ]}
          >
            Dismiss
          </Text>
        </Pressable>
      </View>

      <Pressable
        accessibilityRole="button"
        accessibilityHint="Opens upcoming meetings."
        onPress={onOpenMeetings}
        style={[
          styles.sectionBtn,
          minTouchTargetStyle,
          {
            backgroundColor: colors["surface-sunk"],
            borderColor: colors.rule,
            borderRadius: radii.radius,
          },
        ]}
      >
        <Text
          style={[
            styles.sectionPrimary,
            { color: colors.ink, fontFamily: fontFamilies.display },
          ]}
        >
          {`${upcomingMeetingsCount} upcoming meeting(s)`}
        </Text>
        {nextMeeting ? (
          <Text
            style={[
              styles.sectionSecondary,
              { color: colors["ink-soft"], fontFamily: fontFamilies.body },
            ]}
          >
            {`${nextMeeting.title} · ${nextMeeting.date}`}
          </Text>
        ) : null}
      </Pressable>

      {activeAlerts.length > 0 ? (
        <View style={styles.alertsRow}>
          {activeAlerts.map((alert) => (
            <Pressable
              key={alert.query}
              accessibilityRole="button"
              accessibilityHint={`Opens search for ${alert.query}.`}
              onPress={() => onOpenSearch(alert.query)}
              style={[
                styles.alertChip,
                minTouchTargetStyle,
                {
                  backgroundColor: colors["surface-sunk"],
                  borderColor: colors.rule,
                  borderRadius: radii.radiusPill,
                },
              ]}
            >
              <Text
                style={[
                  styles.alertChipText,
                  { color: colors.link, fontFamily: fontFamilies.body },
                ]}
              >
                {`${alert.query} · ${alert.new_count} new`}
              </Text>
            </Pressable>
          ))}
        </View>
      ) : null}

      {pendingFoiaCount > 0 ? (
        <Pressable
          accessibilityRole="button"
          accessibilityHint="Opens pending records requests."
          onPress={onOpenRequests}
          style={[
            styles.sectionBtn,
            minTouchTargetStyle,
            {
              backgroundColor: colors["surface-sunk"],
              borderColor: colors.rule,
              borderRadius: radii.radius,
            },
          ]}
        >
          <Text
            style={[
              styles.sectionPrimary,
              { color: colors.link, fontFamily: fontFamilies.display },
            ]}
          >
            {`${pendingFoiaCount} open records request(s)`}
          </Text>
        </Pressable>
      ) : null}
    </View>
  );
}

const baseStyles = StyleSheet.create({
  card: {
    borderWidth: 1,
    padding: 14,
    gap: 10,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
  },
  headerText: {
    flex: 1,
    gap: 2,
  },
  placeLabel: {
    fontSize: 11,
    fontWeight: "700",
    letterSpacing: 0.4,
  },
  title: {
    fontSize: 17,
    fontWeight: "700",
    lineHeight: 22,
  },
  dismissBtn: {
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 8,
    alignItems: "center",
    justifyContent: "center",
  },
  dismissText: {
    fontSize: 13,
    fontWeight: "600",
  },
  sectionBtn: {
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 10,
    justifyContent: "center",
    gap: 2,
  },
  sectionPrimary: {
    fontSize: 14,
    fontWeight: "700",
    lineHeight: 20,
  },
  sectionSecondary: {
    fontSize: 13,
    lineHeight: 18,
  },
  alertsRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
  },
  alertChip: {
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 8,
    alignItems: "center",
    justifyContent: "center",
  },
  alertChipText: {
    fontSize: 13,
    fontWeight: "600",
  },
});
