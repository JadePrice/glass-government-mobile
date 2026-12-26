import React, { useEffect, useState } from "react";
import { AccessibilityInfo, Platform, Pressable, StyleSheet, Text, View } from "react-native";
import { minTouchTargetStyle, useScaledStyles, useTheme } from "../theme/ThemeContext";

const DEFAULT_DURATION_SECONDS = 180;
const WARN_THRESHOLD_SECONDS = 30;

export function formatCommentTimer(totalSeconds: number): string {
  const clamped = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(clamped / 60);
  const secs = clamped % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

export interface CommentPrepTimerProps {
  durationSeconds?: number;
}

export function CommentPrepTimer({
  durationSeconds = DEFAULT_DURATION_SECONDS,
}: CommentPrepTimerProps) {
  const styles = useScaledStyles(baseStyles);
  const { colors, status, radii, fontFamilies, activeButtonStyle } = useTheme();
  const [remaining, setRemaining] = useState<number>(durationSeconds);
  const [running, setRunning] = useState<boolean>(false);

  useEffect(() => {
    setRemaining(durationSeconds);
    setRunning(false);
  }, [durationSeconds]);

  useEffect(() => {
    if (!running) return;
    const id = setInterval(() => {
      setRemaining((prev) => {
        if (prev <= 1) {
          setRunning(false);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(id);
  }, [running]);

  // Android speaks these two moments through accessibilityLiveRegion below; iOS ignores that.
  useEffect(() => {
    if (running && Platform.OS === "ios" && remaining === WARN_THRESHOLD_SECONDS) {
      AccessibilityInfo.announceForAccessibilityWithOptions(`${WARN_THRESHOLD_SECONDS} seconds left`, { queue: true });
    }
  }, [remaining, running]);
  useEffect(() => {
    if (Platform.OS === "ios" && remaining === 0) {
      AccessibilityInfo.announceForAccessibilityWithOptions("Time is up", { queue: true });
    }
  }, [remaining]);

  const isWarning = remaining <= WARN_THRESHOLD_SECONDS;
  const formatted = formatCommentTimer(remaining);

  const handleToggle = () => {
    if (running) {
      setRunning(false);
      return;
    }
    if (remaining === 0) {
      setRemaining(durationSeconds);
    }
    setRunning(true);
  };

  const handleReset = () => {
    setRunning(false);
    setRemaining(durationSeconds);
  };

  return (
    <View
      style={[
        styles.container,
        {
          backgroundColor: isWarning ? status["warn-bg"] : colors["surface-sunk"],
          borderColor: isWarning ? status["warn-border"] : colors.rule,
          borderRadius: radii.radius,
        },
      ]}
    >
      <View style={styles.headerRow}>
        <Text
          style={[
            styles.label,
            {
              color: isWarning ? status["warn-ink"] : colors["ink-soft"],
              fontFamily: fontFamilies.display,
            },
          ]}
        >
          Rehearsal timer (3 min)
        </Text>
        <Text
          testID="comment-prep-timer-display"
          // Spoken at 30 seconds and at zero, not every second over the person rehearsing.
          accessibilityLiveRegion={remaining === WARN_THRESHOLD_SECONDS || remaining === 0 ? "polite" : "none"}
          accessibilityLabel={`Time remaining ${formatted}`}
          style={[
            styles.timeText,
            {
              color: isWarning ? status["warn-ink"] : colors.ink,
              fontFamily: fontFamilies.mono,
            },
          ]}
        >
          {formatted}
        </Text>
      </View>

      <View style={styles.controlsRow}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={
            running ? "Pause comment rehearsal timer" : "Start comment rehearsal timer"
          }
          onPress={handleToggle}
          style={[
            styles.btn,
            minTouchTargetStyle,
            activeButtonStyle.container,
            { borderRadius: radii.radius },
          ]}
        >
          <Text
            style={[
              styles.btnText,
              activeButtonStyle.text,
              { fontFamily: fontFamilies.display },
            ]}
          >
            {running ? "Pause" : "Start"}
          </Text>
        </Pressable>

        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Reset comment rehearsal timer"
          onPress={handleReset}
          style={[
            styles.btn,
            minTouchTargetStyle,
            {
              backgroundColor: colors.surface,
              borderColor: colors.rule,
              borderRadius: radii.radius,
            },
          ]}
        >
          <Text
            style={[
              styles.btnText,
              { color: colors.ink, fontFamily: fontFamilies.display },
            ]}
          >
            Reset
          </Text>
        </Pressable>
      </View>
    </View>
  );
}

const baseStyles = StyleSheet.create({
  container: {
    borderWidth: 1,
    padding: 12,
    gap: 10,
  },
  headerRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  label: {
    fontSize: 13,
    fontWeight: "600",
  },
  timeText: {
    fontSize: 22,
    fontWeight: "700",
    fontVariant: ["tabular-nums"],
  },
  controlsRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    flexWrap: "wrap",
  },
  btn: {
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 8,
    justifyContent: "center",
    alignItems: "center",
  },
  btnText: {
    fontSize: 14,
    fontWeight: "700",
  },
});
