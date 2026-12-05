import React, { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { MACHINE_AUDIO_DISCLAIMER } from "../audio/readAloudController";
import { minTouchTargetStyle, useTheme, useScaledStyles } from "../theme/ThemeContext";

export const READ_ALOUD_SPEEDS = [0.75, 1.0, 1.25, 1.5] as const;

export const FALLBACK_MACHINE_AUDIO_DISCLAIMER =
  "Machine-read audio. Verify quotes against the original document.";

export interface ReadAloudVoiceOption {
  identifier: string;
  name: string;
}

export interface ReadAloudBarProps {
  isPlaying: boolean;
  currentPage: number;
  totalPages: number;
  rate: number;
  voiceName?: string | null;
  voices?: ReadAloudVoiceOption[];
  disabled?: boolean;
  disabledReason?: string | null;
  onTogglePlay: () => void;
  onPrevPage: () => void;
  onNextPage: () => void;
  onSelectRate: (rate: number) => void;
  onSelectVoice?: (identifier: string) => void;
}

export function ReadAloudBar({
  isPlaying,
  currentPage,
  totalPages,
  rate,
  voiceName,
  voices = [],
  disabled = false,
  disabledReason,
  onTogglePlay,
  onPrevPage,
  onNextPage,
  onSelectRate,
  onSelectVoice,
}: ReadAloudBarProps) {
  const styles = useScaledStyles(baseStyles);
  const { colors, status, radii, fontFamilies, activeButtonStyle } = useTheme();
  const [showVoices, setShowVoices] = useState(false);

  const disclaimer =
    typeof MACHINE_AUDIO_DISCLAIMER === "string" && MACHINE_AUDIO_DISCLAIMER.length > 0
      ? MACHINE_AUDIO_DISCLAIMER
      : FALLBACK_MACHINE_AUDIO_DISCLAIMER;

  const canPrev = !disabled && currentPage > 1;
  const canNext = !disabled && totalPages > 0 && currentPage < totalPages;

  return (
    <View
      style={[
        styles.container,
        {
          backgroundColor: colors.surface,
          borderColor: colors.rule,
          borderRadius: radii.radius,
        },
      ]}
    >
      <View
        style={[
          styles.disclaimerBox,
          {
            backgroundColor: status["warn-bg"],
            borderColor: status["warn-border"],
            borderRadius: radii.radius,
          },
        ]}
        accessibilityRole="text"
      >
        <Text
          style={[
            styles.disclaimerText,
            { color: status["warn-ink"], fontFamily: fontFamilies.display },
          ]}
        >
          {disclaimer}
        </Text>
      </View>

      {disabled ? (
        <Text
          style={[
            styles.disabledReason,
            { color: colors["ink-soft"], fontFamily: fontFamilies.body },
          ]}
        >
          {disabledReason ||
            "Read Aloud is unavailable because this document has no extracted page text."}
        </Text>
      ) : null}

      <View style={styles.transportRow}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Previous page"
          accessibilityState={{ disabled: !canPrev }}
          disabled={!canPrev}
          onPress={onPrevPage}
          style={[
            styles.controlBtn,
            minTouchTargetStyle,
            {
              backgroundColor: colors["surface-sunk"],
              borderColor: colors.rule,
              borderRadius: radii.radius,
              opacity: canPrev ? 1 : 0.45,
            },
          ]}
        >
          <Text
            style={[
              styles.controlBtnText,
              { color: colors.ink, fontFamily: fontFamilies.display },
            ]}
          >
            Prev Page
          </Text>
        </Pressable>

        <Pressable
          accessibilityRole="button"
          accessibilityLabel={isPlaying ? "Pause reading aloud" : "Play reading aloud"}
          accessibilityState={{ disabled, selected: isPlaying }}
          disabled={disabled}
          onPress={onTogglePlay}
          style={[
            styles.playBtn,
            minTouchTargetStyle,
            activeButtonStyle.container,
            {
              borderRadius: radii.radius,
              opacity: disabled ? 0.45 : 1,
            },
          ]}
        >
          <Text
            style={[
              styles.playBtnText,
              activeButtonStyle.text,
              { fontFamily: fontFamilies.display },
            ]}
          >
            {isPlaying ? "Pause" : "Play"}
          </Text>
        </Pressable>

        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Next page"
          accessibilityState={{ disabled: !canNext }}
          disabled={!canNext}
          onPress={onNextPage}
          style={[
            styles.controlBtn,
            minTouchTargetStyle,
            {
              backgroundColor: colors["surface-sunk"],
              borderColor: colors.rule,
              borderRadius: radii.radius,
              opacity: canNext ? 1 : 0.45,
            },
          ]}
        >
          <Text
            style={[
              styles.controlBtnText,
              { color: colors.ink, fontFamily: fontFamilies.display },
            ]}
          >
            Next Page
          </Text>
        </Pressable>
      </View>

      <Text
        style={[
          styles.pageIndicator,
          { color: colors["ink-soft"], fontFamily: fontFamilies.mono },
        ]}
      >
        Page {totalPages > 0 ? currentPage : 0} of {totalPages}
      </Text>

      <View style={styles.speedRow} accessibilityRole="radiogroup" accessibilityLabel="Playback speed">
        {READ_ALOUD_SPEEDS.map((speed) => {
          const active = Math.abs(rate - speed) < 0.01;
          return (
            <Pressable
              key={speed}
              accessibilityRole="radio"
              accessibilityLabel={`Speed ${speed}x`}
              accessibilityState={{ selected: active, disabled }}
              disabled={disabled}
              onPress={() => onSelectRate(speed)}
              style={[
                styles.speedChip,
                minTouchTargetStyle,
                active
                  ? activeButtonStyle.container
                  : {
                      backgroundColor: colors["surface-sunk"],
                      borderColor: colors.rule,
                    },
                {
                  borderRadius: radii.radiusPill,
                  opacity: disabled ? 0.45 : 1,
                },
              ]}
            >
              <Text
                style={[
                  styles.speedText,
                  active ? activeButtonStyle.text : { color: colors.ink },
                  { fontFamily: fontFamilies.mono },
                ]}
              >
                {speed.toFixed(2).replace(/\.00$/, ".0")}x
              </Text>
            </Pressable>
          );
        })}
      </View>

      <View style={styles.voiceRow}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Voice selector: ${voiceName || "System default"}`}
          accessibilityState={{ expanded: showVoices, disabled }}
          disabled={disabled}
          onPress={() => {
            if (voices.length > 1) {
              setShowVoices((prev) => !prev);
            } else if (voices.length === 1 && onSelectVoice) {
              onSelectVoice(voices[0].identifier);
            }
          }}
          style={[
            styles.voiceButton,
            minTouchTargetStyle,
            {
              backgroundColor: colors["surface-sunk"],
              borderColor: colors.rule,
              borderRadius: radii.radius,
              opacity: disabled ? 0.45 : 1,
            },
          ]}
        >
          <Text
            style={[
              styles.voiceBtnText,
              { color: colors.ink, fontFamily: fontFamilies.display },
            ]}
          >
            Voice: {voiceName || "System default"}
          </Text>
        </Pressable>
      </View>

      {showVoices && voices.length > 0 ? (
        <View style={[styles.voiceList, { borderColor: colors.rule, borderRadius: radii.radius }]}>
          {voices.map((v) => {
            const active = v.name === voiceName;
            return (
              <Pressable
                key={v.identifier}
                accessibilityRole="button"
                accessibilityLabel={`Select voice ${v.name}`}
                accessibilityState={{ selected: active }}
                onPress={() => {
                  onSelectVoice?.(v.identifier);
                  setShowVoices(false);
                }}
                style={[
                  styles.voiceOption,
                  minTouchTargetStyle,
                  active
                    ? activeButtonStyle.container
                    : { backgroundColor: colors.surface, borderColor: colors.rule },
                ]}
              >
                <Text
                  style={[
                    styles.voiceOptionText,
                    active ? activeButtonStyle.text : { color: colors.ink },
                    { fontFamily: fontFamilies.display },
                  ]}
                >
                  {v.name}
                </Text>
              </Pressable>
            );
          })}
        </View>
      ) : null}
    </View>
  );
}

const baseStyles = StyleSheet.create({
  container: {
    borderWidth: 1,
    padding: 14,
    gap: 12,
  },
  disclaimerBox: {
    borderWidth: 1,
    padding: 10,
  },
  disclaimerText: {
    fontSize: 13,
    fontWeight: "700",
    lineHeight: 18,
  },
  disabledReason: {
    fontSize: 14,
    lineHeight: 20,
  },
  transportRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  controlBtn: {
    flex: 1,
    borderWidth: 1,
    paddingHorizontal: 10,
    paddingVertical: 10,
    alignItems: "center",
    justifyContent: "center",
  },
  controlBtnText: {
    fontSize: 14,
    fontWeight: "600",
  },
  playBtn: {
    flex: 1,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 10,
    alignItems: "center",
    justifyContent: "center",
  },
  playBtnText: {
    fontSize: 15,
    fontWeight: "700",
  },
  pageIndicator: {
    fontSize: 13,
    textAlign: "center",
  },
  speedRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
    justifyContent: "center",
  },
  speedChip: {
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 8,
    alignItems: "center",
    justifyContent: "center",
  },
  speedText: {
    fontSize: 13,
    fontWeight: "700",
  },
  voiceRow: {
    alignItems: "stretch",
  },
  voiceButton: {
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 10,
    justifyContent: "center",
  },
  voiceBtnText: {
    fontSize: 13,
    fontWeight: "600",
  },
  voiceList: {
    borderWidth: 1,
    overflow: "hidden",
    gap: 1,
  },
  voiceOption: {
    borderBottomWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 12,
    paddingVertical: 10,
    justifyContent: "center",
  },
  voiceOptionText: {
    fontSize: 13,
    fontWeight: "600",
  },
});
