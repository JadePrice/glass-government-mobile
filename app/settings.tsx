import React, { useEffect, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { appVersionLabel } from "../src/appInfo";
import { BrandMark } from "../src/components/BrandMark";
import { FeedsAndExportsSheet } from "../src/components/FeedsAndExportsSheet";
import { OnboardingModal } from "../src/components/OnboardingModal";
import { WebsiteLink } from "../src/components/WebsiteLink";
import { WipeLocalDataSection } from "../src/components/WipeLocalDataSection";
import { DEV_BRIDGE_AVAILABLE } from "../src/dev/bridgeAvailable";
import { useDevBridge } from "../src/dev/DevBridgeProvider";
import { getAppDb } from "../src/data/db";
import { getStorageSummary } from "../src/data/downloader";
import {
  isDirectLegistarEnabled,
  setDirectLegistarEnabled,
} from "../src/data/legisSync";
import { openRoute } from "../src/reader/nav";
import {
  minTouchTargetStyle,
  TEXT_SCALE_STEPS,
  useScaledStyles,
  useTheme,
  type CoverSizePref,
  type DefaultRecordViewPref,
  type LayoutModePref,
  type PalettePref,
  type ThemeMode,
} from "../src/theme/ThemeContext";
import { useLayout } from "../src/theme/useLayout";

const MODES: { mode: ThemeMode; label: string; hint: string }[] = [
  { mode: "system", label: "Match device", hint: "Follows the device's Light or Dark setting." },
  { mode: "light", label: "Light", hint: "Always light." },
  { mode: "dark", label: "Dark", hint: "Always dark." },
];

const PALETTES: { value: PalettePref; label: string; hint: string }[] = [
  { value: "default", label: "Standard palette", hint: "Uses the default editorial color palette." },
  {
    value: "colorblind",
    label: "Colorblind-safe",
    hint: "Uses high-contrast blue, amber, and plum colors that avoid red and green ambiguity.",
  },
];

const LAYOUT_MODES: { value: LayoutModePref; label: string; hint: string }[] = [
  { value: "auto", label: "Auto", hint: "Adapts columns and split view to screen width." },
  { value: "single", label: "Single column", hint: "Always uses a single-column layout." },
  { value: "split", label: "Split view", hint: "Uses two-pane layouts on tablet and wide screens." },
];

const COVER_SIZES: { value: CoverSizePref; label: string; hint: string }[] = [
  { value: "standard", label: "Standard", hint: "Standard document cover thumbnails." },
  { value: "large", label: "Large", hint: "Larger cover thumbnails in Library and Search." },
];

const RECORD_VIEWS: { value: DefaultRecordViewPref; label: string; hint: string }[] = [
  { value: "document", label: "Document", hint: "Opens records on the PDF or file viewer." },
  { value: "text", label: "Text", hint: "Opens records in selectable OCR Text mode." },
];

export function textScaleLabel(scale: number): string {
  return `${Math.round(scale * 100)} percent`;
}

export default function SettingsScreen() {
  const styles = useScaledStyles(baseStyles);
  const {
    colors,
    radii,
    fontFamilies,
    activeButtonStyle,
    mode,
    setMode,
    palette,
    setPalette,
    textScale,
    setTextScale,
    layoutMode,
    setLayoutMode,
    coverSize,
    setCoverSize,
    defaultRecordView,
    setDefaultRecordView,
  } = useTheme();
  const layout = useLayout();
  const { enabled: bridgeEnabled, status: bridgeStatus, url: bridgeUrl, setEnabled: setBridgeEnabled } =
    useDevBridge();
  const [feedsOpen, setFeedsOpen] = useState(false);
  const [showSetup, setShowSetup] = useState(false);
  const [storageSummary, setStorageSummary] = useState<{ count: number; bytes: number } | null>(null);
  const [directLegistarEnabled, setDirectLegistarEnabledState] = useState(false);

  useEffect(() => {
    let active = true;
    void getAppDb()
      .then(async (db) => {
        const [storage, directEnabled] = await Promise.all([
          getStorageSummary(db).catch(() => null),
          isDirectLegistarEnabled(db).catch(() => false),
        ]);
        if (!active) return;
        if (storage) setStorageSummary({ count: storage.count, bytes: storage.totalBytes });
        setDirectLegistarEnabledState(directEnabled);
      })
      .catch(() => {
        // Ignore when DB is unavailable in isolated tests
      });
    return () => {
      active = false;
    };
  }, []);

  const toggleDirectLegistar = () => {
    const next = !directLegistarEnabled;
    setDirectLegistarEnabledState(next);
    void getAppDb()
      .then((db) => setDirectLegistarEnabled(db, next))
      .catch(() => {
        // Ignore when DB is unavailable in isolated tests
      });
  };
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

      <Text style={[styles.note, { color: colors["ink-soft"], fontFamily: fontFamilies.body }]}>
        Colorblind-safe palette
      </Text>
      <View style={styles.row} accessibilityRole="radiogroup" accessibilityLabel="Colorblind-safe palette">
        {PALETTES.map((opt) => {
          const selected = palette === opt.value;
          return (
            <Pressable
              key={opt.value}
              accessibilityRole="radio"
              accessibilityLabel={opt.label}
              accessibilityHint={opt.hint}
              accessibilityState={{ selected, checked: selected }}
              onPress={() => setPalette(opt.value)}
              style={chip(selected)}
            >
              <Text
                style={[
                  styles.chipText,
                  { color: colors.ink, fontFamily: fontFamilies.display },
                  selected ? activeButtonStyle.text : null,
                ]}
              >
                {opt.label}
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
          accessibilityHint="Decreases app text size by one step."
          accessibilityState={{ disabled: !canSmaller }}
          disabled={!canSmaller}
          onPress={() => setTextScale(TEXT_SCALE_STEPS[step - 1])}
          style={[chip(false), { opacity: canSmaller ? 1 : 0.5 }]}
        >
          <Text style={[styles.chipText, { color: colors.ink, fontFamily: fontFamilies.display }]}>A−</Text>
        </Pressable>
        <Text
          accessibilityLiveRegion="polite"
          accessibilityLabel={`Text size ${textScaleLabel(textScale)}`}
          style={[styles.scaleValue, { color: colors.ink, fontFamily: fontFamilies.display }]}
        >
          {Math.round(textScale * 100)}%
        </Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Larger text, now ${textScaleLabel(textScale)}`}
          accessibilityHint="Increases app text size by one step."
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
        Layout & display
      </Text>
      <Text style={[styles.note, { color: colors["ink-soft"], fontFamily: fontFamilies.body }]}>
        Layout mode on tablets and wide windows
      </Text>
      <View style={styles.row} accessibilityRole="radiogroup" accessibilityLabel="Layout mode">
        {LAYOUT_MODES.map((opt) => {
          const selected = layoutMode === opt.value;
          return (
            <Pressable
              key={opt.value}
              accessibilityRole="radio"
              accessibilityLabel={opt.label}
              accessibilityHint={opt.hint}
              accessibilityState={{ selected, checked: selected }}
              onPress={() => setLayoutMode(opt.value)}
              style={chip(selected)}
            >
              <Text
                style={[
                  styles.chipText,
                  { color: colors.ink, fontFamily: fontFamilies.display },
                  selected ? activeButtonStyle.text : null,
                ]}
              >
                {opt.label}
              </Text>
            </Pressable>
          );
        })}
      </View>

      <Text style={[styles.note, { color: colors["ink-soft"], fontFamily: fontFamilies.body }]}>
        Cover image size
      </Text>
      <View style={styles.row} accessibilityRole="radiogroup" accessibilityLabel="Cover image size">
        {COVER_SIZES.map((opt) => {
          const selected = coverSize === opt.value;
          return (
            <Pressable
              key={opt.value}
              accessibilityRole="radio"
              accessibilityLabel={opt.label}
              accessibilityHint={opt.hint}
              accessibilityState={{ selected, checked: selected }}
              onPress={() => setCoverSize(opt.value)}
              style={chip(selected)}
            >
              <Text
                style={[
                  styles.chipText,
                  { color: colors.ink, fontFamily: fontFamilies.display },
                  selected ? activeButtonStyle.text : null,
                ]}
              >
                {opt.label}
              </Text>
            </Pressable>
          );
        })}
      </View>

      <Text accessibilityRole="header" style={[styles.heading, { color: colors.ink, fontFamily: fontFamilies.display }]}>
        Reading & storage defaults
      </Text>
      <Text style={[styles.note, { color: colors["ink-soft"], fontFamily: fontFamilies.body }]}>
        Default record view
      </Text>
      <View style={styles.row} accessibilityRole="radiogroup" accessibilityLabel="Default record view">
        {RECORD_VIEWS.map((opt) => {
          const selected = defaultRecordView === opt.value;
          return (
            <Pressable
              key={opt.value}
              accessibilityRole="radio"
              accessibilityLabel={opt.label}
              accessibilityHint={opt.hint}
              accessibilityState={{ selected, checked: selected }}
              onPress={() => setDefaultRecordView(opt.value)}
              style={chip(selected)}
            >
              <Text
                style={[
                  styles.chipText,
                  { color: colors.ink, fontFamily: fontFamilies.display },
                  selected ? activeButtonStyle.text : null,
                ]}
              >
                {opt.label}
              </Text>
            </Pressable>
          );
        })}
      </View>
      {storageSummary ? (
        <Text style={[styles.note, { color: colors["ink-soft"], fontFamily: fontFamilies.body }]}>
          {`Offline storage: ${storageSummary.count} saved ${storageSummary.count === 1 ? "file" : "files"} · ${(storageSummary.bytes / (1024 * 1024)).toFixed(1)} MB`}
        </Text>
      ) : null}

      <Text accessibilityRole="header" style={[styles.heading, { color: colors.ink, fontFamily: fontFamilies.display }]}>
        Check the app
      </Text>
      <View style={styles.row}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Run the self-test"
          accessibilityHint="Checks the feeds, the catalog, storage and a sample download."
          onPress={() => openRoute("/self-test")}
          style={chip(false)}
        >
          <Text style={[styles.chipText, { color: colors.ink, fontFamily: fontFamilies.display }]}>Run the self-test</Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Report a problem"
          accessibilityHint="Write a report and send it from your own email app."
          onPress={() => openRoute("/report")}
          style={chip(false)}
        >
          <Text style={[styles.chipText, { color: colors.ink, fontFamily: fontFamilies.display }]}>Report a problem</Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Setup and interests"
          accessibilityHint="Choose your place, watched topics, and update channels."
          onPress={() => setShowSetup(true)}
          style={chip(false)}
        >
          <Text style={[styles.chipText, { color: colors.ink, fontFamily: fontFamilies.display }]}>
            Setup & interests
          </Text>
        </Pressable>
      </View>
      <OnboardingModal mode="settings" visible={showSetup} onClose={() => setShowSetup(false)} />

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
            accessibilityLabel="Privacy and data"
            accessibilityHint="Shows what the app collects, sends, and keeps on this device."
            onPress={() => openRoute("/privacy")}
            style={chip(false)}
          >
            <Text style={[styles.chipText, { color: colors.ink, fontFamily: fontFamilies.display }]}>
              Privacy & data
            </Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Feeds and exports"
            accessibilityHint="Opens RSS feeds and local dossier export options."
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

      <Text accessibilityRole="header" style={[styles.heading, { color: colors.ink, fontFamily: fontFamilies.display }]}>
        Direct Legistar fallback
      </Text>
      <Text style={[styles.note, { color: colors["ink-soft"], fontFamily: fontFamilies.body }]}>
        Off by default. When enabled, lets the app fetch public meeting schedules directly from webapi.legistar.com using your connection if Glass Government's proxy is held.
      </Text>
      <View style={styles.row}>
        <Pressable
          focusable
          accessibilityRole="switch"
          accessibilityLabel="Direct Legistar fallback"
          accessibilityHint="Off by default. Lets the app fetch public meeting schedules directly from webapi.legistar.com if Glass Government's proxy is held."
          accessibilityState={{ checked: directLegistarEnabled }}
          onPress={toggleDirectLegistar}
          style={chip(directLegistarEnabled)}
        >
          <Text
            style={[
              styles.chipText,
              { color: colors.ink, fontFamily: fontFamilies.display },
              directLegistarEnabled ? activeButtonStyle.text : null,
            ]}
          >
            {directLegistarEnabled ? "Direct Legistar fallback: On" : "Direct Legistar fallback: Off"}
          </Text>
        </Pressable>
      </View>

      {DEV_BRIDGE_AVAILABLE ? (
        <>
          <Text accessibilityRole="header" style={[styles.heading, { color: colors.ink, fontFamily: fontFamilies.display }]}>
            Developer testing
          </Text>
          <Text style={[styles.note, { color: colors["ink-soft"], fontFamily: fontFamilies.body }]}>
            {`Connects only to ${bridgeUrl} on this device so an automated test runner can inspect state and run checks. Off by default.`}
          </Text>
          <View style={styles.row}>
            <Pressable
              focusable
              accessibilityRole="switch"
              accessibilityLabel="Developer bridge"
              accessibilityHint="Connects only to localhost for automated testing. Off by default."
              accessibilityState={{ checked: bridgeEnabled }}
              onPress={() => setBridgeEnabled(!bridgeEnabled)}
              style={chip(bridgeEnabled)}
            >
              <Text
                style={[
                  styles.chipText,
                  { color: colors.ink, fontFamily: fontFamilies.display },
                  bridgeEnabled ? activeButtonStyle.text : null,
                ]}
              >
                {bridgeEnabled ? "Developer bridge: On" : "Developer bridge: Off"}
              </Text>
            </Pressable>
            {bridgeEnabled ? (
              <Text
                accessibilityLiveRegion="polite"
                style={[styles.note, { color: colors["ink-soft"], fontFamily: fontFamilies.body }]}
              >
                {bridgeStatus === "connected"
                  ? "Connected to localhost"
                  : bridgeStatus === "error"
                    ? "Waiting for local bridge (retrying)"
                    : "Connecting to localhost…"}
              </Text>
            ) : null}
          </View>
        </>
      ) : null}

      <WipeLocalDataSection />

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
