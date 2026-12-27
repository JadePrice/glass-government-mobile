import React from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { splitParagraphs } from "../audio/listenFrom";
import { minTouchTargetStyle, useTheme } from "../theme/ThemeContext";

/** The page's text in the Listen tab. Tapping a paragraph starts reading there. */
export function ListenParagraphs({
  text,
  fontSize,
  lineHeightScale,
  onPick,
}: {
  text: string;
  fontSize: number;
  lineHeightScale: number;
  onPick: (paragraph: number) => void;
}) {
  const { colors, radii, fontFamilies, textScale } = useTheme();
  const size = fontSize * textScale;
  return (
    <View testID="listen-paragraphs" style={styles.list}>
      <Text style={{ color: colors["ink-soft"], fontFamily: fontFamilies.display, fontSize: 14 * textScale }}>
        Tap a paragraph to start listening there.
      </Text>
      {splitParagraphs(text).map((para, i) => (
        <Pressable
          key={i}
          testID={`listen-paragraph-${i}`}
          accessibilityRole="button"
          accessibilityLabel={para}
          accessibilityHint="Starts reading aloud from this paragraph."
          onPress={() => onPick(i)}
          style={({ pressed }) => [
            styles.paragraph,
            minTouchTargetStyle,
            {
              borderColor: colors.rule,
              backgroundColor: pressed ? colors["surface-sunk"] : colors.surface,
              borderRadius: radii.radius,
            },
          ]}
        >
          <Text
            style={{
              color: colors.ink,
              fontFamily: fontFamilies.body,
              fontSize: size,
              lineHeight: Math.round(size * lineHeightScale),
            }}
          >
            {para}
          </Text>
        </Pressable>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  list: { gap: 8, marginTop: 12 },
  paragraph: { borderWidth: 1, paddingHorizontal: 12, paddingVertical: 10, justifyContent: "center" },
});
