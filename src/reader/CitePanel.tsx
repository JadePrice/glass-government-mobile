import React, { useEffect } from "react";
import { AccessibilityInfo, Pressable, Share, StyleSheet, Text, View } from "react-native";
import { minTouchTargetStyle, useTheme } from "../theme/ThemeContext";
import type { PageCite } from "./contracts/cite";

/**
 * A page citation from pages.json, with the web's notes when the exact
 * passage can't be resolved. Shared through the system share sheet (which
 * offers Copy). Works offline: nothing here needs the network.
 */
export interface CitePanelProps {
  cite: PageCite;
  onClose: () => void;
  share?: (message: string) => Promise<unknown>;
}

export function CitePanel({ cite, onClose, share }: CitePanelProps) {
  const { colors, radii, fontFamilies, textScale } = useTheme();
  useEffect(() => {
    AccessibilityInfo.announceForAccessibility(cite.announcement);
  }, [cite]);
  const doShare = share ?? ((message: string) => Share.share({ message }));
  const btn = [styles.button, minTouchTargetStyle, { borderColor: colors.rule, backgroundColor: colors.surface, borderRadius: radii.radius }];
  return (
    <View style={[styles.panel, { borderColor: colors.rule, backgroundColor: colors.surface }]} testID="cite-panel">
      <Text accessibilityRole="header" style={{ color: colors.ink, fontFamily: fontFamilies.display, fontWeight: "700", fontSize: 16 * textScale }}>
        {cite.title}
      </Text>
      {cite.note ? (
        <Text style={{ color: colors["ink-soft"], fontFamily: fontFamilies.body, fontStyle: "italic" }}>{cite.note}</Text>
      ) : null}
      {cite.reference ? (
        <Text selectable style={{ color: colors.ink, fontFamily: fontFamilies.body, lineHeight: 22 }} testID="cite-reference">
          {cite.reference}
        </Text>
      ) : null}
      <View style={styles.row}>
        {cite.reference ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Share citation"
            accessibilityHint="Opens the share sheet, which can copy it."
            onPress={() => void doShare(cite.reference as string)}
            style={btn}
          >
            <Text style={{ color: colors.ink, fontFamily: fontFamilies.display, fontWeight: "700" }}>Share citation</Text>
          </Pressable>
        ) : null}
        <Pressable accessibilityRole="button" accessibilityLabel="Close citation" onPress={onClose} style={btn}>
          <Text style={{ color: colors.ink, fontFamily: fontFamilies.display, fontWeight: "700" }}>Close</Text>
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
