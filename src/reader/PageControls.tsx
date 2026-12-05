import React, { useState } from "react";
import { Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { minTouchTargetStyle, useTheme, useScaledStyles } from "../theme/ThemeContext";
import { clampPage, pageLabel, parsePageTarget, zoomLabel } from "./pageNav";

/**
 * Button alternatives for every gesture the viewer accepts: Previous/Next
 * instead of swiping, a go-to-page field, and +/- instead of pinching. Each
 * control is at least 44x44 and names its action and state.
 */
export interface PageControlsProps {
  page: number;
  total: number;
  onGoTo: (page: number) => void;
  scale?: number;
  onZoomIn?: () => void;
  onZoomOut?: () => void;
  canZoomIn?: boolean;
  canZoomOut?: boolean;
}

export function PageControls({
  page,
  total,
  onGoTo,
  scale,
  onZoomIn,
  onZoomOut,
  canZoomIn = true,
  canZoomOut = true,
}: PageControlsProps) {
  const styles = useScaledStyles(baseStyles);
  const { colors, radii, fontFamilies } = useTheme();
  const [draft, setDraft] = useState("");
  const atFirst = page <= 1;
  const atLast = total > 0 && page >= total;

  const button = (key: string, label: string, text: string, onPress: (() => void) | undefined, disabled: boolean) => (
    <Pressable
      key={key}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={[
        styles.button,
        minTouchTargetStyle,
        { borderColor: colors.rule, backgroundColor: colors.surface, borderRadius: radii.radius, opacity: disabled ? 0.5 : 1 },
      ]}
    >
      <Text style={[styles.buttonText, { color: colors.ink, fontFamily: fontFamilies.display }]}>{text}</Text>
    </Pressable>
  );

  const submit = () => {
    const n = parsePageTarget(draft);
    if (n !== null) onGoTo(clampPage(n, total));
    setDraft("");
  };

  return (
    <View style={[styles.bar, { borderColor: colors.rule, backgroundColor: colors["page-bg"] }]} testID="page-controls">
      <View style={styles.row}>
        {button("prev", "Previous page", "Previous", () => onGoTo(clampPage(page - 1, total)), atFirst)}
        <Text
          accessibilityRole="text"
          style={[styles.status, { color: colors.ink, fontFamily: fontFamilies.body }]}
          testID="page-status"
        >
          {pageLabel(page, total)}
        </Text>
        {button("next", "Next page", "Next", () => onGoTo(clampPage(page + 1, total)), atLast)}
      </View>
      <View style={styles.row}>
        <TextInput
          accessibilityLabel={total > 0 ? `Go to page, 1 to ${total}` : "Go to page"}
          value={draft}
          onChangeText={setDraft}
          onSubmitEditing={submit}
          keyboardType="number-pad"
          returnKeyType="go"
          placeholder="Page"
          placeholderTextColor={colors["ink-soft"]}
          style={[
            styles.input,
            minTouchTargetStyle,
            { borderColor: colors.rule, color: colors.ink, borderRadius: radii.radius, fontFamily: fontFamilies.body },
          ]}
        />
        {button("go", "Go to page", "Go", submit, draft.trim() === "")}
        {onZoomOut ? button("zoom-out", `Zoom out${scale ? `, now ${zoomLabel(scale)}` : ""}`, "−", onZoomOut, !canZoomOut) : null}
        {onZoomIn ? button("zoom-in", `Zoom in${scale ? `, now ${zoomLabel(scale)}` : ""}`, "+", onZoomIn, !canZoomIn) : null}
      </View>
    </View>
  );
}

const baseStyles = StyleSheet.create({
  bar: { borderTopWidth: 1, paddingHorizontal: 8, paddingVertical: 6, gap: 6 },
  row: { flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 8 },
  button: { borderWidth: 1, paddingHorizontal: 12, justifyContent: "center", alignItems: "center" },
  buttonText: { fontSize: 16, fontWeight: "700" },
  status: { fontSize: 16, flexShrink: 1, textAlign: "center", minWidth: 96 },
  input: { borderWidth: 1, paddingHorizontal: 10, fontSize: 16, minWidth: 72 },
});
