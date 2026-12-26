import React, { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { minTouchTargetStyle, useTheme, useScaledStyles } from "../theme/ThemeContext";
import { useHiddenNotice } from "./useHiddenNotice";
import type { RecordNotice } from "../types/contracts";

const NOTES_NOTICE_HEADING = "About these records";

/**
 * The notice above a record, and the notes left to show elsewhere. As on the
 * website, notes that open with "About these records" are a notice: they frame
 * everything in the record. A notice from the feed wins.
 */
export function recordNotice(
  notice: RecordNotice | undefined,
  notes: string,
): { notice: RecordNotice | undefined; notes: string } {
  const own = notes.startsWith(`${NOTES_NOTICE_HEADING}\n`)
    ? { heading: NOTES_NOTICE_HEADING, body: notes.slice(NOTES_NOTICE_HEADING.length + 1).trim() }
    : null;
  if (!own) return { notice, notes };
  if (!notice) return { notice: own, notes: "" };
  return { notice, notes: notice.heading === NOTES_NOTICE_HEADING ? "" : notes };
}

export interface ContentGateProps {
  gate?: boolean;
  notice?: RecordNotice;
  /** Remembers a closed notice for this record. */
  hideKey?: string;
  children: React.ReactNode;
  onUnlock?: () => void;
}

export function ContentGate({ gate, notice, hideKey, children, onUnlock }: ContentGateProps) {
  const styles = useScaledStyles(baseStyles);
  const { colors, status, radii, fontFamilies, activeButtonStyle, textScale } = useTheme();
  const [unlocked, setUnlocked] = useState(false);
  const { closedWith, hide, show } = useHiddenNotice(hideKey);

  const isBlocked = Boolean(gate) && Boolean(notice) && !unlocked;

  if (isBlocked && notice) {
    return (
      <View
        style={[
          styles.gateCard,
          {
            backgroundColor: colors.surface,
            borderColor: status["warn-border"],
            borderRadius: radii.radius,
          },
        ]}
        accessibilityRole="alert"
      >
        <View
          style={[
            styles.badge,
            {
              backgroundColor: status["warn-bg"],
              borderColor: status["warn-border"],
              borderRadius: radii.radiusPill,
            },
          ]}
        >
          <Text
            style={[
              styles.badgeText,
              { color: status["warn-ink"], fontFamily: fontFamilies.display },
            ]}
          >
            Content notice
          </Text>
        </View>

        <Text
          style={[
            styles.heading,
            { color: colors.ink, fontFamily: fontFamilies.display },
          ]}
        >
          {notice.heading}
        </Text>

        <Text
          style={[
            styles.body,
            { color: colors["ink-soft"], fontFamily: fontFamilies.body },
          ]}
        >
          {notice.body}
        </Text>

        {notice.report ? (
          <Text
            style={[
              styles.report,
              { color: colors["ink-soft"], fontFamily: fontFamilies.display },
            ]}
          >
            {notice.report}
          </Text>
        ) : null}

        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Show document"
          accessibilityHint="Reveals the gated document reader and extracted text"
          onPress={() => {
            setUnlocked(true);
            onUnlock?.();
          }}
          style={[
            styles.button,
            minTouchTargetStyle,
            activeButtonStyle.container,
            { borderRadius: radii.radius },
          ]}
        >
          <Text
            style={[
              styles.buttonText,
              activeButtonStyle.text,
              { fontFamily: fontFamilies.display },
            ]}
          >
            Show document
          </Text>
        </Pressable>
      </View>
    );
  }

  return (
    <View style={styles.unlockedWrap}>
      {notice && typeof closedWith === "string" ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Show ${notice.heading} notice`}
          onPress={show}
          style={[minTouchTargetStyle, { justifyContent: "center" }]}
        >
          <Text style={[styles.inlineBody, { color: colors["ink-soft"], fontFamily: fontFamilies.display }]}>
            {`${notice.heading}: show notice`}
          </Text>
        </Pressable>
      ) : null}
      {notice && closedWith === null ? (
        <View
          style={[
            styles.inlineNotice,
            {
              backgroundColor: status["warn-bg"],
              borderColor: status["warn-border"],
              borderRadius: radii.radius,
            },
          ]}
        >
          <View style={{ flexDirection: "row", alignItems: "flex-start", justifyContent: "space-between", gap: 8 }}>
            <Text
              style={[
                styles.inlineHeading,
                { color: status["warn-ink"], fontFamily: fontFamilies.display, flex: 1 },
              ]}
            >
              {notice.heading}
            </Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Hide ${notice.heading} notice`}
              onPress={() => hide()}
              style={[minTouchTargetStyle, { alignItems: "center", justifyContent: "center", paddingHorizontal: 8 }]}
            >
              <Text style={{ color: status["warn-ink"], fontSize: 16 * textScale, fontWeight: "700" }}>✕</Text>
            </Pressable>
          </View>
          {notice.lead ? (
            <Text style={[styles.inlineBody, { color: status["warn-ink"], fontFamily: fontFamilies.body, fontWeight: "700" }]}>
              {notice.lead}
            </Text>
          ) : null}
          <Text
            style={[
              styles.inlineBody,
              { color: status["warn-ink"], fontFamily: fontFamilies.body },
            ]}
          >
            {notice.body}
          </Text>
          {notice.report ? (
            <Text style={[styles.inlineBody, { color: status["warn-ink"], fontFamily: fontFamilies.body }]}>
              {notice.report}
            </Text>
          ) : null}
        </View>
      ) : null}
      {children}
    </View>
  );
}

const baseStyles = StyleSheet.create({
  gateCard: {
    borderWidth: 1,
    padding: 18,
    gap: 12,
    marginVertical: 8,
  },
  badge: {
    alignSelf: "flex-start",
    borderWidth: 1,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  badgeText: {
    fontSize: 12,
    fontWeight: "700",
    textTransform: "uppercase",
    letterSpacing: 0.6,
  },
  heading: {
    fontSize: 18,
    fontWeight: "700",
    lineHeight: 24,
  },
  body: {
    fontSize: 16,
    lineHeight: 24,
  },
  report: {
    fontSize: 13,
    lineHeight: 19,
  },
  button: {
    alignSelf: "flex-start",
    borderWidth: 1,
    paddingHorizontal: 18,
    paddingVertical: 12,
    justifyContent: "center",
    alignItems: "center",
    marginTop: 4,
  },
  buttonText: {
    fontSize: 15,
    fontWeight: "700",
  },
  unlockedWrap: {
    gap: 12,
  },
  inlineNotice: {
    borderWidth: 1,
    padding: 12,
    gap: 4,
  },
  inlineHeading: {
    fontSize: 14,
    fontWeight: "700",
  },
  inlineBody: {
    fontSize: 14,
    lineHeight: 20,
  },
});
