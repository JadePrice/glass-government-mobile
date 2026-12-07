import React, { useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { appVersionLabel } from "../src/appInfo";
import { BrandMark } from "../src/components/BrandMark";
import { FeedsAndExportsSheet } from "../src/components/FeedsAndExportsSheet";
import { WebsiteLink } from "../src/components/WebsiteLink";
import { openRoute } from "../src/reader/nav";
import {
  minTouchTargetStyle,
  TEXT_SCALE_STEPS,
  useScaledStyles,
  useTheme,
  type ThemeMode,
} from "../src/theme/ThemeContext";
import { useLayout } from "../src/theme/useLayout";

const MODES: { mode: ThemeMode; label: string; hint: string }[] = [
  { mode: "system", label: "Match device", hint: "Follows the device's Light or Dark setting." },
  { mode: "light", label: "Light", hint: "Always light." },
  { mode: "dark", label: "Dark", hint: "Always dark." },
];

export function textScaleLabel(scale: number): string {
  return `${Math.round(scale * 100)} percent`;
}

export default function SettingsScreen() {
  const styles = useScaledStyles(baseStyles);
  const { colors, radii, fontFamilies, activeButtonStyle, mode, setMode, textScale, setTextScale } = useTheme();
  const layout = useLayout();
  const [feedsOpen, setFeedsOpen] = useState(false);
  const step = TEXT_SCALE_STEPS.indexOf(textScale as (typeof TEXT_SCALE_STEPS)[number]);
  const canSmaller = step > 0;
  const canLarger = step >= 0 && step < TEXT_SCALE_STEPS.length - 1;

  const chip = (selected: boolean) => [
    styles.chip,
    minTouchTargetStyle,
    { borderColor: colors.rule, borderRadius: radii.radius, backgroundColor: colors.surface },
    selected ? activeButtonStyle.container : null,
  ];

  return (
    <ScrollView
      style={{ backgroundColor: colors["page-bg"] }}
      contentContainerStyle={[
        styles.body,
        {
          maxWidth: layout.proseMaxWidth,
          width: "100%",
          alignSelf: "center",
        },
      ]}
    >
      <Text accessibilityRole="header" style={[styles.heading, { color: colors.ink, fontFamily: fontFamilies.display }]}>
        Appearance
      </Text>
      <View style={styles.row} accessibilityRole="radiogroup" accessibilityLabel="Appearance">
        {MODES.map((m) => {
          const selected = mode === m.mode;
          return (
            <Pressable
              key={m.mode}
              accessibilityRole="radio"
              accessibilityLabel={m.label}
              accessibilityHint={m.hint}
              accessibilityState={{ selected, checked: selected }}
              onPress={() => setMode(m.mode)}
              style={chip(selected)}
            >
              <Text
                style={[
                  styles.chipText,
                  { color: colors.ink, fontFamily: fontFamilies.display },
                  selected ? activeButtonStyle.text : null,
                ]}
              >
                {m.label}
              </Text>
            </Pressable>
          );
        })}
      </View>

      <Text accessibilityRole="header" style={[styles.heading, { color: colors.ink, fontFamily: fontFamilies.display }]}>
        Text size
      </Text>
      <Text style={[styles.note, { color: colors["ink-soft"], fontFamily: fontFamilies.body }]}>
        Applies to the whole app, on top of the device's own text size setting.
      </Text>
      <View style={styles.row}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Smaller text, now ${textScaleLabel(textScale)}`}
          accessibilityState={{ disabled: !canSmaller }}
          disabled={!canSmaller}
          onPress={() => setTextScale(TEXT_SCALE_STEPS[step - 1])}
          style={[chip(false), { opacity: canSmaller ? 1 : 0.5 }]}
        >
          <Text style={[styles.chipText, { color: colors.ink, fontFamily: fontFamilies.display }]}>A−</Text>
        </Pressable>
        <Text
          accessibilityLiveRegion="polite"
          style={[styles.scaleValue, { color: colors.ink, fontFamily: fontFamilies.display }]}
        >
          {Math.round(textScale * 100)}%
        </Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Larger text, now ${textScaleLabel(textScale)}`}
          accessibilityState={{ disabled: !canLarger }}
          disabled={!canLarger}
          onPress={() => setTextScale(TEXT_SCALE_STEPS[step + 1])}
          style={[chip(false), { opacity: canLarger ? 1 : 0.5 }]}
        >
          <Text style={[styles.chipText, { color: colors.ink, fontFamily: fontFamilies.display }]}>A+</Text>
        </Pressable>
      </View>
      <Text style={[styles.sample, { color: colors.ink, fontFamily: fontFamilies.body }]}>
        Sample: Records released under the Wisconsin public records law.
      </Text>

      <Text accessibilityRole="header" style={[styles.heading, { color: colors.ink, fontFamily: fontFamilies.display }]}>
        Check the app
      </Text>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Run the self-test"
        accessibilityHint="Checks the feeds, the catalog, storage and a sample download."
        onPress={() => openRoute("/self-test")}
        style={chip(false)}
      >
        <Text style={[styles.chipText, { color: colors.ink, fontFamily: fontFamilies.display }]}>Run the self-test</Text>
      </Pressable>

      <Text accessibilityRole="header" style={[styles.heading, { color: colors.ink, fontFamily: fontFamilies.display }]}>
        About Glass Government
      </Text>
      <View
        style={[
          styles.aboutCard,
          {
            backgroundColor: colors.surface,
            borderColor: colors.rule,
            borderRadius: radii.radius,
          },
        ]}
      >
        <BrandMark height={26} />
        <Text style={[styles.note, { color: colors["ink-soft"], fontFamily: fontFamilies.body }]}>
          Independent public-records and local-government transparency project based in Madison, Wisconsin.
        </Text>
        <View style={styles.row}>
          <WebsiteLink label="Visit glassgovernment.org" />
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Feeds and exports"
            onPress={() => setFeedsOpen(true)}
            style={chip(false)}
          >
            <Text style={[styles.chipText, { color: colors.ink, fontFamily: fontFamilies.display }]}>
              Feeds / Export
            </Text>
          </Pressable>
        </View>
        <Text style={[styles.note, { color: colors["ink-soft"], fontFamily: fontFamilies.body }]}>
          {`Version ${appVersionLabel() ?? "unknown"}`}
        </Text>
      </View>

      <FeedsAndExportsSheet visible={feedsOpen} onClose={() => setFeedsOpen(false)} />
    </ScrollView>
  );
}

const baseStyles = StyleSheet.create({
  body: { padding: 16, gap: 12 },
  heading: { fontSize: 20, fontWeight: "700", marginTop: 8 },
  note: { fontSize: 14, lineHeight: 20 },
  row: { flexDirection: "row", flexWrap: "wrap", gap: 8, alignItems: "center" },
  chip: { borderWidth: 1, paddingHorizontal: 14, justifyContent: "center", alignItems: "center" },
  chipText: { fontSize: 16, fontWeight: "700" },
  scaleValue: { fontSize: 16, fontWeight: "700", minWidth: 56, textAlign: "center" },
  sample: { fontSize: 16, lineHeight: 24 },
  aboutCard: { borderWidth: 1, padding: 14, gap: 10 },
});
