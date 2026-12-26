import React, { useEffect, useRef, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { minTouchTargetStyle, useScaledStyles, useTheme } from "../theme/ThemeContext";
import { StatusText } from "./StatusText";

export const MESSAGE_AUTO_HIDE_MS = 6000;

export interface MessageLineProps {
  message: string | null;
  tone?: "ok" | "bad" | "quiet";
  onClose: () => void;
  /** For plain confirmations such as "Added to Favorites." Never for errors or instructions. */
  autoHide?: boolean;
  closeLabel?: string;
}

/**
 * One line of feedback with a close button. When a message clears by itself its space
 * stays, so the buttons around it do not move as someone reaches for them.
 */
export function MessageLine({
  message,
  tone = "ok",
  onClose,
  autoHide = false,
  closeLabel = "Close message",
}: MessageLineProps) {
  const styles = useScaledStyles(baseStyles);
  const { colors, status, fontFamilies } = useTheme();
  const close = useRef(onClose);
  close.current = onClose;

  const height = useRef(0);
  const [heldHeight, setHeldHeight] = useState(0);

  useEffect(() => {
    if (!message || !autoHide) return;
    const t = setTimeout(() => {
      setHeldHeight(height.current);
      close.current();
    }, MESSAGE_AUTO_HIDE_MS);
    return () => clearTimeout(t);
  }, [message, autoHide]);

  if (!message) {
    return heldHeight > 0 ? <View testID="message-space" style={{ height: heldHeight }} /> : null;
  }
  const ink = tone === "ok" ? status["ok-ink"] : tone === "bad" ? status["bad-ink"] : colors["ink-soft"];
  return (
    <View
      testID="message-line"
      style={styles.row}
      onLayout={(e) => {
        height.current = e.nativeEvent.layout.height;
      }}
    >
      <StatusText style={[styles.text, { color: ink, fontFamily: fontFamilies.display }]}>{message}</StatusText>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={closeLabel}
        onPress={() => {
          setHeldHeight(0);
          onClose();
        }}
        style={[minTouchTargetStyle, styles.close]}
      >
        <Text style={[styles.x, { color: ink }]}>✕</Text>
      </Pressable>
    </View>
  );
}

const baseStyles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: 8 },
  text: { flex: 1, fontSize: 13, lineHeight: 18 },
  close: { alignItems: "center", justifyContent: "center" },
  x: { fontSize: 16, fontWeight: "700" },
});
