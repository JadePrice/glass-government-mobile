import React from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { minTouchTargetStyle, useScaledStyles, useTheme } from "../theme/ThemeContext";
import { useDevBridge } from "./DevBridgeProvider";

/** Settings > Developer testing. Only in builds that carry the bridge (see ./index.ts). */
export function DevBridgeSection() {
  const styles = useScaledStyles(baseStyles);
  const { colors, radii, fontFamilies, activeButtonStyle } = useTheme();
  const { enabled, status, url, setEnabled } = useDevBridge();
  return (
    <>
      <Text accessibilityRole="header" style={[styles.heading, { color: colors.ink, fontFamily: fontFamilies.display }]}>
        Developer testing
      </Text>
      <Text style={[styles.note, { color: colors["ink-soft"], fontFamily: fontFamilies.body }]}>
        {`Connects only to ${url} on this device so an automated test runner can inspect state and run checks. Off by default.`}
      </Text>
      <View style={styles.row}>
        <Pressable
          focusable
          accessibilityRole="switch"
          accessibilityLabel="Developer bridge"
          accessibilityHint="Connects only to localhost for automated testing. Off by default."
          accessibilityState={{ checked: enabled }}
          onPress={() => setEnabled(!enabled)}
          style={[
            styles.chip,
            minTouchTargetStyle,
            { borderColor: colors.rule, backgroundColor: colors.surface, borderRadius: radii.radius },
            enabled ? activeButtonStyle.container : null,
          ]}
        >
          <Text
            style={[
              styles.chipText,
              { color: colors.ink, fontFamily: fontFamilies.display },
              enabled ? activeButtonStyle.text : null,
            ]}
          >
            {enabled ? "Developer bridge: On" : "Developer bridge: Off"}
          </Text>
        </Pressable>
        {enabled ? (
          <Text style={[styles.note, { color: colors["ink-soft"], fontFamily: fontFamilies.body }]}>
            {status === "connected"
              ? "Connected to localhost"
              : status === "error"
                ? "Waiting for local bridge (retrying)"
                : "Connecting to localhost…"}
          </Text>
        ) : null}
      </View>
    </>
  );
}

const baseStyles = StyleSheet.create({
  heading: { fontSize: 20, fontWeight: "700", marginTop: 8 },
  note: { fontSize: 14, lineHeight: 20 },
  row: { flexDirection: "row", flexWrap: "wrap", gap: 8, alignItems: "center" },
  chip: { borderWidth: 1, paddingHorizontal: 14, justifyContent: "center", alignItems: "center" },
  chipText: { fontSize: 16, fontWeight: "700" },
});
