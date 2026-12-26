import React from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { minTouchTargetStyle, useTheme, useScaledStyles } from "../theme/ThemeContext";
import { StatusText } from "../components/StatusText";

/**
 * The reader's fallback, after the web engine's contract: when a renderer
 * can't show a file, say why in one plain status line and offer actions that
 * work (read the text, open the official source, save, open in another app).
 * Never a blank screen.
 */
export interface FallbackAction {
  key: string;
  label: string;
  /** Spoken hint, when the label alone doesn't say what happens. */
  hint?: string;
  onPress: () => void;
}

export interface FallbackProps {
  message: string;
  actions?: FallbackAction[];
}

export function Fallback({ message, actions = [] }: FallbackProps) {
  const styles = useScaledStyles(baseStyles);
  const { colors, status, radii, fontFamilies } = useTheme();
  return (
    <View
      style={[styles.box, { backgroundColor: status["warn-bg"], borderColor: status["warn-border"], borderRadius: radii.radius }]}
      testID="reader-fallback"
    >
      <StatusText
        accessibilityRole="text"
        style={[styles.message, { color: status["warn-ink"], fontFamily: fontFamilies.body }]}
      >
        {message}
      </StatusText>
      {actions.length > 0 ? (
        <View style={styles.actions}>
          {actions.map((a) => (
            <Pressable
              key={a.key}
              accessibilityRole="button"
              accessibilityLabel={a.label}
              accessibilityHint={a.hint}
              onPress={a.onPress}
              style={[
                styles.action,
                minTouchTargetStyle,
                { borderColor: colors.rule, backgroundColor: colors.surface, borderRadius: radii.radius },
              ]}
            >
              <Text style={[styles.actionText, { color: colors.ink, fontFamily: fontFamilies.display }]}>{a.label}</Text>
            </Pressable>
          ))}
        </View>
      ) : null}
    </View>
  );
}

const baseStyles = StyleSheet.create({
  box: { borderWidth: 1, padding: 14, gap: 12, margin: 12 },
  message: { fontSize: 16, lineHeight: 22 },
  actions: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  action: { borderWidth: 1, paddingHorizontal: 14, paddingVertical: 10, justifyContent: "center", alignItems: "center" },
  actionText: { fontSize: 15, fontWeight: "700" },
});
