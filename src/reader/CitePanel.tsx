import React, { useEffect, useState } from "react";
import { AccessibilityInfo, Pressable, Share, StyleSheet, Text, View } from "react-native";
import { minTouchTargetStyle, useTheme } from "../theme/ThemeContext";
import type { PageCite } from "./contracts/cite";

/**
 * A page citation from pages.json, with the web's notes when the exact
 * passage can't be resolved. Shows the website's citation styles as tabs
 * (MLA 9th, Chicago 17th, APA 7th) when the record has them, with the page on
 * its own line. Copy and Share both go through the system share sheet, which
 * offers Copy (the app has no clipboard module). Works offline.
 */
export interface CitePanelProps {
  cite: PageCite;
  onClose: () => void;
  share?: (message: string) => Promise<unknown>;
  /** Defaults to the share sheet, whose Copy action puts the text on the clipboard. */
  copy?: (message: string) => Promise<unknown>;
}

export function CitePanel({ cite, onClose, share, copy }: CitePanelProps) {
  const { colors, radii, fontFamilies, textScale } = useTheme();
  const [styleId, setStyleId] = useState<string | null>(null);
  useEffect(() => {
    AccessibilityInfo.announceForAccessibility(cite.announcement);
    setStyleId(null);
  }, [cite]);
  const safeShare = async (message: string) => {
    try {
      await Share.share({ message });
    } catch {
      // User cancelled or share sheet unavailable.
    }
  };
  const doShare = share ?? safeShare;
  const doCopy = copy ?? safeShare;
  const selected = cite.styles.find((s) => s.id === styleId) ?? cite.styles[0] ?? null;
  const shown = selected ? selected.text : cite.reference;
  const btn = [styles.button, minTouchTargetStyle, { borderColor: colors.rule, backgroundColor: colors.surface, borderRadius: radii.radius }];
  return (
    <View style={[styles.panel, { borderColor: colors.rule, backgroundColor: colors.surface }]} testID="cite-panel">
      <Text accessibilityRole="header" style={{ color: colors.ink, fontFamily: fontFamilies.display, fontWeight: "700", fontSize: 16 * textScale }}>
        {cite.title}
      </Text>
      {cite.note ? (
        <Text style={{ color: colors["ink-soft"], fontFamily: fontFamilies.body, fontStyle: "italic", fontSize: 14 * textScale }}>{cite.note}</Text>
      ) : null}
      {cite.styles.length ? (
        <View accessibilityRole="tablist" style={styles.row}>
          {cite.styles.map((style) => {
            const on = selected?.id === style.id;
            return (
              <Pressable
                key={style.id}
                accessibilityRole="tab"
                accessibilityLabel={style.label}
                accessibilityState={{ selected: on }}
                onPress={() => setStyleId(style.id)}
                style={[btn, on ? { backgroundColor: colors["surface-sunk"], borderWidth: 2 } : null]}
              >
                <Text style={{ color: colors.ink, fontFamily: fontFamilies.display, fontWeight: on ? "700" : "400", fontSize: 14 * textScale }}>{style.label}</Text>
              </Pressable>
            );
          })}
        </View>
      ) : null}
      {shown ? (
        <Text selectable style={{ color: colors.ink, fontFamily: fontFamilies.body, fontSize: 15 * textScale, lineHeight: Math.round(22 * textScale) }} testID="cite-reference">
          {shown}
        </Text>
      ) : null}
      {cite.pageLine ? (
        <Text style={{ color: colors["ink-soft"], fontFamily: fontFamilies.body, fontSize: 14 * textScale }} testID="cite-page-line">
          {cite.pageLine}
        </Text>
      ) : null}
      <View style={styles.row}>
        {shown ? (
          <>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Copy citation"
              accessibilityHint="Opens the share sheet; choose Copy there."
              onPress={() => void doCopy(shown)}
              style={btn}
            >
              <Text style={{ color: colors.ink, fontFamily: fontFamilies.display, fontWeight: "700", fontSize: 14 * textScale }}>Copy citation</Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Share citation"
              accessibilityHint="Opens the share sheet."
              onPress={() => void doShare(shown)}
              style={btn}
            >
              <Text style={{ color: colors.ink, fontFamily: fontFamilies.display, fontWeight: "700", fontSize: 14 * textScale }}>Share citation</Text>
            </Pressable>
          </>
        ) : null}
        <Pressable accessibilityRole="button" accessibilityLabel="Close citation" onPress={onClose} style={btn}>
          <Text style={{ color: colors.ink, fontFamily: fontFamilies.display, fontWeight: "700", fontSize: 14 * textScale }}>Close</Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  panel: { borderBottomWidth: 1, padding: 10, gap: 6 },
  row: { flexDirection: "row", gap: 8, flexWrap: "wrap" },
  button: { borderWidth: 1, paddingHorizontal: 12, justifyContent: "center", alignItems: "center" },
});
