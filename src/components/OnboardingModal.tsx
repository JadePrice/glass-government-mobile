import React, { useEffect, useState } from "react";
import { Linking, Modal, Pressable, ScrollView, Share, StyleSheet, Text, TextInput, View } from "react-native";
import { getAppDb } from "../data/db";
import { agendasAtomUrl } from "../data/feeds";
import {
  completeOnboarding,
  loadSetupChoices,
  ONBOARDING_PLACE_OPTIONS,
  ONBOARDING_TOPICS,
  skipOnboarding,
  updateSetupChoices,
  type SetupChoices,
  type UserScope,
} from "../data/onboarding";
import { resolveZip } from "../data/zipResolver";
import { minTouchTargetStyle, useScaledStyles, useTheme } from "../theme/ThemeContext";
import { useLayout } from "../theme/useLayout";
import { useSheetTopInset } from "../theme/useSheetTopInset";
import { StatusText } from "./StatusText";

export interface OnboardingModalProps {
  visible: boolean;
  onClose: () => void;
  /** "welcome" is the first run. "settings" opens on the saved choices, to change them. */
  mode?: "welcome" | "settings";
}

const ICS_FEED_URL = "https://glassgovernment.org/feeds/madison-dane-meetings.ics";
const EMAIL_UPDATES_URL =
  "mailto:info@glassgovernment.org?subject=Glass%20Government%20Updates";

export function OnboardingModal({ visible, onClose, mode = "welcome" }: OnboardingModalProps) {
  const editing = mode === "settings";
  const styles = useScaledStyles(baseStyles);
  const { colors, status, radii, fontFamilies, activeButtonStyle, reduceMotion, textScale } = useTheme();
  const topInset = useSheetTopInset("fullScreen");
  const layout = useLayout();

  const [scope, setScope] = useState<UserScope>("madison-dane");
  const [zipInput, setZipInput] = useState("");
  const [selectedTopics, setSelectedTopics] = useState<string[]>(["alpr", "pfas"]);
  const [notifyEnabled, setNotifyEnabled] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState<SetupChoices | null>(null);

  // Each time Settings opens this, start from what is saved now.
  useEffect(() => {
    if (!editing || !visible) return;
    let active = true;
    setSaved(null);
    setNotice(null);
    void getAppDb()
      .then((db) => loadSetupChoices(db))
      .then((choices) => {
        if (!active) return;
        setSaved(choices);
        setScope(choices.scope);
        setSelectedTopics(choices.topicIds);
        setNotifyEnabled(choices.notifyWatched);
        setZipInput(choices.zip);
      })
      .catch(() => {
        if (active) setNotice("Your saved choices could not be read. Close this and try again.");
      });
    return () => {
      active = false;
    };
  }, [editing, visible]);

  const handleZipLookup = async () => {
    setNotice(null);
    const clean = zipInput.trim();
    try {
      const res = resolveZip(clean);
      if (!res.valid) {
        setNotice("Enter a 5-digit U.S. ZIP code (offline lookup; no GPS used).");
        return;
      }
      if (res.found) {
        setScope("madison-dane");
        setNotice(res.message);
      } else {
        setScope("us-other");
        setNotice(`ZIP ${res.zip} is outside Dane County — set place to Elsewhere in the U.S.`);
      }
    } catch {
      setNotice("Could not resolve ZIP offline.");
    }
  };

  const toggleTopic = (id: string) => {
    setSelectedTopics((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
  };

  const handleToggleNotifications = async () => {
    if (notifyEnabled) {
      setNotifyEnabled(false);
      return;
    }
    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const Notifications = require("expo-notifications") as {
        requestPermissionsAsync?: () => Promise<{ status: string }>;
      };
      if (typeof Notifications?.requestPermissionsAsync === "function") {
        const res = await Notifications.requestPermissionsAsync();
        if (res.status !== "granted") {
          setNotice("Notification permission was not granted; you can enable it later in Settings.");
          return;
        }
      }
      setNotifyEnabled(true);
      setNotice("On-device notifications enabled for watched topics and reminders.");
    } catch {
      setNotifyEnabled(true);
    }
  };

  const handleShareFeed = async (label: string, url: string) => {
    setNotice(null);
    try {
      await Share.share({ message: url, title: label });
    } catch {
      setNotice(`${label}: ${url}`);
    }
  };

  const handleEmailUpdates = async () => {
    setNotice(null);
    try {
      await Linking.openURL(EMAIL_UPDATES_URL);
    } catch {
      setNotice("Email info@glassgovernment.org to subscribe to updates.");
    }
  };

  const handleSave = async () => {
    setSaving(true);
    setNotice(null);
    try {
      const db = await getAppDb();
      const zip = zipInput.trim();
      if (editing) {
        if (!saved) return;
        await updateSetupChoices(db, saved, {
          scope,
          topicIds: selectedTopics,
          notifyWatched: notifyEnabled,
          zip,
        });
      } else {
        await completeOnboarding(db, { scope, topicIds: selectedTopics, notifyWatched: notifyEnabled, zip });
      }
      onClose();
    } catch {
      setNotice("Your choices could not be saved. Try again.");
    } finally {
      setSaving(false);
    }
  };

  /** Skip on the first run, Cancel in Settings. Neither changes any choice. */
  const handleDismiss = async () => {
    if (!editing) {
      try {
        await skipOnboarding(await getAppDb());
      } catch {
        // Never trap someone here: it will ask again next time.
      }
    }
    onClose();
  };

  return (
    <Modal visible={visible} animationType={reduceMotion ? "none" : "slide"} onRequestClose={() => void handleDismiss()}>
      <View style={[styles.root, { backgroundColor: colors["page-bg"], paddingTop: topInset }]}>
        <ScrollView
          contentContainerStyle={[
            styles.scrollContent,
            { maxWidth: layout.proseMaxWidth, width: "100%", alignSelf: "center" },
          ]}
        >
          <View style={styles.headerRow}>
            <Text
              accessibilityRole="header"
              style={[styles.title, { color: colors.ink, fontFamily: fontFamilies.display }]}
            >
              {editing ? "Setup & interests" : "Welcome to Glass Government"}
            </Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={editing ? "Cancel changes" : "Skip setup"}
              disabled={saving}
              onPress={() => void handleDismiss()}
              style={[
                styles.headerSkipBtn,
                minTouchTargetStyle,
                { backgroundColor: colors.surface, borderColor: colors.rule, borderRadius: radii.radius },
              ]}
            >
              <Text style={[styles.headerSkipText, { color: colors.ink, fontFamily: fontFamilies.display }]}>
                {editing ? "Cancel" : "Skip"}
              </Text>
            </Pressable>
          </View>
          {editing ? null : (
            <Text style={[styles.subtitle, { color: colors["ink-soft"], fontFamily: fontFamilies.body }]}>
              National public records archive &amp; open-records builder, with live local meeting tracking starting in Madison &amp; Dane County, WI. Zero accounts, zero tracking.
            </Text>
          )}

          <Text style={[styles.sectionHeading, { color: colors.ink, fontFamily: fontFamilies.display }]}>
            1. Where are you watching?
          </Text>
          <View style={styles.zipRow}>
            <TextInput
              value={zipInput}
              onChangeText={setZipInput}
              placeholder="Optional 5-digit ZIP (offline, no GPS)"
              placeholderTextColor={colors["ink-soft"]}
              keyboardType="number-pad"
              maxLength={5}
              returnKeyType="search"
              onSubmitEditing={() => void handleZipLookup()}
              accessibilityLabel="5-digit ZIP code"
              style={[
                styles.zipInput,
                minTouchTargetStyle,
                {
                  backgroundColor: colors.surface,
                  borderColor: colors.rule,
                  color: colors.ink,
                  borderRadius: radii.radius,
                  fontFamily: fontFamilies.body,
                },
              ]}
            />
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Match ZIP code"
              onPress={() => void handleZipLookup()}
              style={[
                styles.zipBtn,
                minTouchTargetStyle,
                {
                  backgroundColor: colors.surface,
                  borderColor: colors.rule,
                  borderRadius: radii.radius,
                },
              ]}
            >
              <Text style={[styles.chipText, { color: colors.link, fontFamily: fontFamilies.display }]}>
                Match ZIP
              </Text>
            </Pressable>
          </View>
          <View style={styles.list}>
            {ONBOARDING_PLACE_OPTIONS.map((opt) => {
              const active = scope === opt.id;
              return (
                <Pressable
                  key={opt.id}
                  accessibilityRole="radio"
                  accessibilityState={{ selected: active, checked: active }}
                  onPress={() => setScope(opt.id)}
                  style={[
                    styles.optionCard,
                    minTouchTargetStyle,
                    active
                      ? activeButtonStyle.container
                      : { backgroundColor: colors.surface, borderColor: colors.rule },
                    { borderRadius: radii.radius },
                  ]}
                >
                  <Text
                    style={[
                      styles.optionTitle,
                      active ? activeButtonStyle.text : { color: colors.ink },
                      { fontFamily: fontFamilies.display },
                    ]}
                  >
                    {opt.label}
                  </Text>
                  <Text
                    style={[
                      styles.optionDetail,
                      active ? activeButtonStyle.text : { color: colors["ink-soft"] },
                      { fontFamily: fontFamilies.body },
                    ]}
                  >
                    {opt.detail}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          <Text style={[styles.sectionHeading, { color: colors.ink, fontFamily: fontFamilies.display }]}>
            2. What are you interested in?
          </Text>
          <Text style={[styles.helper, { color: colors["ink-soft"], fontFamily: fontFamilies.body }]}>
            Selected topics become local Watched Searches so new records and agendas stand out.
          </Text>
          <View style={styles.chips}>
            {ONBOARDING_TOPICS.map((topic) => {
              const active = selectedTopics.includes(topic.id);
              return (
                <Pressable
                  key={topic.id}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: active }}
                  onPress={() => toggleTopic(topic.id)}
                  style={[
                    styles.chip,
                    minTouchTargetStyle,
                    active
                      ? activeButtonStyle.container
                      : { backgroundColor: colors.surface, borderColor: colors.rule },
                    { borderRadius: radii.radiusPill },
                  ]}
                >
                  <Text
                    style={[
                      styles.chipText,
                      active ? activeButtonStyle.text : { color: colors.ink },
                      { fontFamily: fontFamilies.display },
                    ]}
                  >
                    {topic.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          <Text style={[styles.sectionHeading, { color: colors.ink, fontFamily: fontFamilies.display }]}>
            3. Optional update channels
          </Text>
          <View style={styles.chips}>
            <Pressable
              accessibilityRole="switch"
              accessibilityState={{ checked: notifyEnabled }}
              onPress={() => void handleToggleNotifications()}
              style={[
                styles.chip,
                minTouchTargetStyle,
                notifyEnabled
                  ? activeButtonStyle.container
                  : { backgroundColor: colors.surface, borderColor: colors.rule },
                { borderRadius: radii.radiusPill },
              ]}
            >
              <Text
                style={[
                  styles.chipText,
                  notifyEnabled ? activeButtonStyle.text : { color: colors.ink },
                  { fontFamily: fontFamilies.display },
                ]}
              >
                Phone Notifications: {notifyEnabled ? "On" : "Off"}
              </Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              onPress={() => void handleShareFeed("Meetings Calendar (.ics)", ICS_FEED_URL)}
              style={[
                styles.chip,
                minTouchTargetStyle,
                { backgroundColor: colors.surface, borderColor: colors.rule, borderRadius: radii.radiusPill },
              ]}
            >
              <Text style={[styles.chipText, { color: colors.link, fontFamily: fontFamilies.display }]}>
                Calendar (.ics)
              </Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              onPress={() => void handleShareFeed("RSS / Atom Feed", agendasAtomUrl("madison"))}
              style={[
                styles.chip,
                minTouchTargetStyle,
                { backgroundColor: colors.surface, borderColor: colors.rule, borderRadius: radii.radiusPill },
              ]}
            >
              <Text style={[styles.chipText, { color: colors.link, fontFamily: fontFamilies.display }]}>
                RSS / Atom
              </Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              onPress={() => void handleEmailUpdates()}
              style={[
                styles.chip,
                minTouchTargetStyle,
                { backgroundColor: colors.surface, borderColor: colors.rule, borderRadius: radii.radiusPill },
              ]}
            >
              <Text style={[styles.chipText, { color: colors.link, fontFamily: fontFamilies.display }]}>
                Email Updates
              </Text>
            </Pressable>
          </View>

          {notice ? (
            <View
              style={[
                styles.noticeBox,
                {
                  backgroundColor: status["ok-bg"],
                  borderColor: status["ok-border"],
                  borderRadius: radii.radius,
                },
              ]}
            >
              <StatusText style={{ color: status["ok-ink"], fontFamily: fontFamilies.body, fontSize: 13 * textScale }}>
                {notice}
              </StatusText>
            </View>
          ) : null}

          <View style={styles.footerRow}>
            <Pressable
              accessibilityRole="button"
              disabled={saving || (editing && !saved)}
              onPress={() => void handleSave()}
              style={[
                styles.primaryBtn,
                minTouchTargetStyle,
                activeButtonStyle.container,
                { borderRadius: radii.radius },
              ]}
            >
              <Text style={[styles.primaryBtnText, activeButtonStyle.text, { fontFamily: fontFamilies.display }]}>
                {saving ? "Saving..." : editing ? "Save changes" : "Start using app"}
              </Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              disabled={saving}
              onPress={() => void handleDismiss()}
              style={[
                styles.secondaryBtn,
                minTouchTargetStyle,
                { backgroundColor: colors.surface, borderColor: colors.rule, borderRadius: radii.radius },
              ]}
            >
              <Text style={[styles.secondaryBtnText, { color: colors.ink, fontFamily: fontFamilies.display }]}>
                {editing ? "Cancel" : "Skip for now"}
              </Text>
            </Pressable>
          </View>
        </ScrollView>
      </View>
    </Modal>
  );
}

const baseStyles = StyleSheet.create({
  root: { flex: 1 },
  scrollContent: { padding: 20, paddingBottom: 40 },
  headerRow: { flexDirection: "row", alignItems: "flex-start", justifyContent: "space-between", gap: 12, marginBottom: 8 },
  title: { flex: 1, fontSize: 24, fontWeight: "700" },
  headerSkipBtn: { alignItems: "center", justifyContent: "center", borderWidth: 1, paddingHorizontal: 12, paddingVertical: 8 },
  headerSkipText: { fontSize: 14, fontWeight: "600" },
  subtitle: { fontSize: 14, lineHeight: 20, marginBottom: 16 },
  sectionHeading: { fontSize: 16, fontWeight: "700", marginTop: 14, marginBottom: 8 },
  helper: { fontSize: 13, lineHeight: 18, marginBottom: 8 },
  list: { gap: 8 },
  zipRow: { flexDirection: "row", gap: 8, marginBottom: 10, alignItems: "center" },
  zipInput: { flex: 1, borderWidth: 1, paddingHorizontal: 12, paddingVertical: 8, fontSize: 14 },
  zipBtn: { borderWidth: 1, paddingHorizontal: 14, paddingVertical: 8, justifyContent: "center" },
  optionCard: { borderWidth: 1, paddingHorizontal: 14, paddingVertical: 12 },
  optionTitle: { fontSize: 14, fontWeight: "700" },
  optionDetail: { fontSize: 13, marginTop: 2 },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  chip: { borderWidth: 1, paddingHorizontal: 12, paddingVertical: 8, justifyContent: "center" },
  chipText: { fontSize: 13, fontWeight: "600" },
  noticeBox: { borderWidth: 1, padding: 10, marginTop: 12 },
  footerRow: { flexDirection: "row", gap: 10, marginTop: 22 },
  primaryBtn: { flex: 1, alignItems: "center", justifyContent: "center", paddingHorizontal: 16, paddingVertical: 12 },
  primaryBtnText: { fontSize: 15, fontWeight: "700" },
  secondaryBtn: { alignItems: "center", justifyContent: "center", borderWidth: 1, paddingHorizontal: 16, paddingVertical: 12 },
  secondaryBtnText: { fontSize: 14, fontWeight: "600" },
});
