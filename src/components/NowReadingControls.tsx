import React, { useEffect, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import {
  readAloudController as defaultController,
  type ReadAloudController,
  type ReadAloudState,
} from "../audio/readAloudController";
import { minTouchTargetStyle, useTheme } from "../theme/ThemeContext";

/**
 * Listen keeps playing after you leave the record (on purpose: it also keeps
 * going with the screen locked). Without this, the only way to stop it from
 * another tab was the lock screen. Shown in every tab's header while a record
 * is being read; renders nothing otherwise.
 */
export function NowReadingControls({
  controller = defaultController,
}: {
  controller?: Pick<ReadAloudController, "subscribe" | "getState" | "pause" | "resume" | "stop">;
}) {
  const { colors, radii, fontFamilies, textScale } = useTheme();
  const [state, setState] = useState<ReadAloudState>(() => controller.getState());

  useEffect(() => controller.subscribe(setState), [controller]);

  if (state.status !== "playing" && state.status !== "paused") return null;

  const playing = state.status === "playing";
  const title = state.title || "this record";
  const button = (label: string, a11y: string, onPress: () => void) => (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={a11y}
      onPress={onPress}
      style={[
        styles.button,
        minTouchTargetStyle,
        { borderColor: colors.rule, backgroundColor: colors.surface, borderRadius: radii.radius },
      ]}
    >
      <Text style={{ color: colors.ink, fontFamily: fontFamilies.display, fontSize: 14 * textScale, fontWeight: "700" }}>{label}</Text>
    </Pressable>
  );

  return (
    <View style={styles.row} testID="now-reading-controls">
      {button(
        playing ? "Pause" : "Resume",
        playing ? `Pause reading ${title}` : `Resume reading ${title}`,
        () => void (playing ? controller.pause() : controller.resume()),
      )}
      {button("Stop", `Stop reading ${title}`, () => void controller.stop())}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", gap: 6, marginRight: 8 },
  button: { borderWidth: 1, paddingHorizontal: 10, justifyContent: "center", alignItems: "center" },
});
