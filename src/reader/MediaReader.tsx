import React, { useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { minTouchTargetStyle, useScaledStyles, useTheme } from "../theme/ThemeContext";
import type { PageTextEntry } from "../types/contracts";
import { MACHINE_TEXT_NOTICE } from "./contracts/messages";
import { FileHandoff } from "./FileHandoff";

export interface MediaReaderProps {
  uri: string;
  title: string;
  kind: "audio" | "video";
  ext?: string;
  mime?: string;
  bytes?: number;
  pages?: PageTextEntry[];
}

/**
 * Verified local audio/video viewer. Renders system player handoff (and Share)
 * alongside any extracted transcript from pages.json under the machine-text notice.
 */
export function MediaReader({
  uri,
  title,
  kind,
  ext = "",
  mime = "",
  bytes = 0,
  pages = [],
}: MediaReaderProps) {
  const styles = useScaledStyles(baseStyles);
  const { colors, radii, fontFamilies } = useTheme();
  const [showTranscript, setShowTranscript] = useState(true);
  const transcriptText = pages
    .map((p) => (p.text ?? "").trim())
    .filter(Boolean)
    .join("\n\n");

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: colors["page-bg"] }}
      contentContainerStyle={styles.body}
    >
      <View
        style={[
          styles.card,
          {
            backgroundColor: colors.surface,
            borderColor: colors.rule,
            borderRadius: radii.radius,
          },
        ]}
      >
        <Text
          accessibilityRole="header"
          style={[styles.heading, { color: colors.ink, fontFamily: fontFamilies.display }]}
        >
          {kind === "audio" ? "Audio recording" : "Video recording"}
        </Text>
        <Text style={[styles.meta, { color: colors["ink-soft"], fontFamily: fontFamilies.body }]}>
          {title}
        </Text>
        <FileHandoff uri={uri} title={title} ext={ext} mime={mime} bytes={bytes} />
      </View>

      {transcriptText ? (
        <View
          style={[
            styles.card,
            {
              backgroundColor: colors.surface,
              borderColor: colors.rule,
              borderRadius: radii.radius,
            },
          ]}
        >
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={showTranscript ? "Hide transcript" : "Show transcript"}
            accessibilityState={{ expanded: showTranscript }}
            onPress={() => setShowTranscript((v) => !v)}
            style={[styles.toggleBtn, minTouchTargetStyle, { borderColor: colors.rule, borderRadius: radii.radius }]}
          >
            <Text style={[styles.toggleText, { color: colors.ink, fontFamily: fontFamilies.display }]}>
              {showTranscript ? "Hide transcript" : "Show transcript"}
            </Text>
          </Pressable>
          {showTranscript ? (
            <>
              <Text style={[styles.notice, { color: colors["ink-soft"], fontFamily: fontFamilies.display }]}>
                {MACHINE_TEXT_NOTICE}
              </Text>
              <Text selectable style={[styles.transcript, { color: colors.ink, fontFamily: fontFamilies.body }]}>
                {transcriptText}
              </Text>
            </>
          ) : null}
        </View>
      ) : null}
    </ScrollView>
  );
}

const baseStyles = StyleSheet.create({
  body: { padding: 14, gap: 12 },
  card: { borderWidth: 1, padding: 14, gap: 10 },
  heading: { fontSize: 18, fontWeight: "700" },
  meta: { fontSize: 15, lineHeight: 22 },
  toggleBtn: { borderWidth: 1, paddingHorizontal: 12, justifyContent: "center", alignItems: "center", alignSelf: "flex-start" },
  toggleText: { fontSize: 14, fontWeight: "700" },
  notice: { fontSize: 12, lineHeight: 17 },
  transcript: { fontSize: 15, lineHeight: 23 },
});
