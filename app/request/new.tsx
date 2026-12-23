import React, { useEffect, useMemo, useState } from "react";
import {
  Linking,
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { getAppDb } from "../../src/data/db";
import {
  addBusinessDaysIso,
  buildMailtoUrl,
  buildRequestDraft,
  createFoiaRequest,
  FALLBACK_FOIA_TEMPLATES,
  fetchFoiaTemplates,
  FOIA_SCENARIO_TEMPLATES,
  WI_OPEN_RECORDS_BEST_PRACTICE,
  type FoiaAgencyTemplate,
} from "../../src/data/foiaRequests";
import { openRoute } from "../../src/reader/nav";
import { minTouchTargetStyle, useScaledStyles, useTheme } from "../../src/theme/ThemeContext";
import { useLayout } from "../../src/theme/useLayout";

const RECORD_TYPE_CHOICES = [
  "Emails & correspondence",
  "Contracts & invoices",
  "Policies & memos",
  "ALPR / BWC logs",
] as const;

function readQueryParams(): {
  jurisdiction?: string;
  topic?: string;
  source?: string;
} {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const router = require("expo-router") as {
      useLocalSearchParams?: () => Record<string, string | string[] | undefined>;
    };
    const p = router?.useLocalSearchParams?.() ?? {};
    const str = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
    return {
      jurisdiction: str(p.jurisdiction),
      topic: str(p.topic),
      source: str(p.source),
    };
  } catch {
    return {};
  }
}

async function scheduleFollowUpNotification(
  agencyName: string,
  subject: string,
  fireAtIso: string,
): Promise<string | null> {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const Notifications = require("expo-notifications") as {
      requestPermissionsAsync?: () => Promise<{ status: string }>;
      scheduleNotificationAsync?: (input: unknown) => Promise<string>;
    };
    if (typeof Notifications?.scheduleNotificationAsync !== "function") return null;
    if (typeof Notifications.requestPermissionsAsync === "function") {
      const perm = await Notifications.requestPermissionsAsync();
      if (perm.status !== "granted") return null;
    }
    const triggerDate = new Date(fireAtIso);
    if (!Number.isFinite(triggerDate.getTime())) return null;
    return await Notifications.scheduleNotificationAsync({
      content: {
        title: "Open Records Follow-Up",
        body: `Time to follow up with ${agencyName}: ${subject}`,
      },
      trigger: triggerDate,
    });
  } catch {
    return null;
  }
}

export default function NewFoiaRequestScreen() {
  const params = readQueryParams();
  const styles = useScaledStyles(baseStyles);
  const { colors, status, radii, fontFamilies, activeButtonStyle } = useTheme();
  const layout = useLayout();

  const [templates, setTemplates] = useState<FoiaAgencyTemplate[]>([...FALLBACK_FOIA_TEMPLATES]);
  const [selectedSlug, setSelectedSlug] = useState<string>(() => {
    const jur = (params.jurisdiction ?? "madison").toLowerCase();
    const match = FALLBACK_FOIA_TEMPLATES.find((t) => t.jurisdiction === jur);
    return match?.agency_slug ?? FALLBACK_FOIA_TEMPLATES[0].agency_slug;
  });
  const [topic, setTopic] = useState(params.topic ?? "");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [selectedTypes, setSelectedTypes] = useState<string[]>(["Emails & correspondence", "Contracts & invoices"]);

  const selectedTemplate = useMemo(
    () => templates.find((t) => t.agency_slug === selectedSlug) ?? templates[0],
    [templates, selectedSlug],
  );

  const generated = useMemo(
    () =>
      buildRequestDraft({
        template: selectedTemplate,
        topic,
        dateFrom: dateFrom.trim() || undefined,
        dateTo: dateTo.trim() || undefined,
        recordTypes: selectedTypes,
      }),
    [selectedTemplate, topic, dateFrom, dateTo, selectedTypes],
  );

  const [subject, setSubject] = useState(generated.subject);
  const [body, setBody] = useState(generated.body);
  const [editedManually, setEditedManually] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    void fetchFoiaTemplates().then((list) => {
      if (active && list.length > 0) setTemplates(list);
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!editedManually) {
      setSubject(generated.subject);
      setBody(generated.body);
    }
  }, [generated, editedManually]);

  const toggleType = (label: string) => {
    setSelectedTypes((prev) =>
      prev.includes(label) ? prev.filter((x) => x !== label) : [...prev, label],
    );
  };

  const saveDraft = async (nextStatus: "draft" | "sent") => {
    const db = await getAppDb();
    const followUpAt =
      nextStatus === "sent"
        ? addBusinessDaysIso(new Date(), selectedTemplate.response_business_days)
        : null;
    const notifId = followUpAt
      ? await scheduleFollowUpNotification(selectedTemplate.agency_name, subject, followUpAt)
      : null;
    await createFoiaRequest(db, {
      jurisdiction: selectedTemplate.jurisdiction,
      agency_name: selectedTemplate.agency_name,
      custodian_email: selectedTemplate.custodian_email ?? "",
      subject,
      body,
      source_context: params.source ?? "",
      status: nextStatus,
      follow_up_at: followUpAt,
      notification_id: notifId,
    });
    setFeedback(
      nextStatus === "sent"
        ? `Saved to Saved -> Records Requests${notifId ? " with a follow-up reminder in 10 business days." : "."}`
        : "Saved draft to Saved -> Records Requests.",
    );
  };

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: colors["page-bg"] }}
      contentContainerStyle={[
        styles.container,
        { maxWidth: layout.proseMaxWidth, width: "100%", alignSelf: "center" },
      ]}
    >
      <Text accessibilityRole="header" style={[styles.heading, { color: colors.ink, fontFamily: fontFamilies.display }]}>
        Draft Open Records Request
      </Text>
      <Text style={[styles.note, { color: colors["ink-soft"], fontFamily: fontFamilies.body }]}>
        Zero-account, local-first FOIA Friend builder. Sends through your own email app or share sheet; nothing is stored on any server.
      </Text>

      <Text style={[styles.label, { color: colors.ink, fontFamily: fontFamilies.display }]}>
        Quick Templates (FOIA Friend)
      </Text>
      <View style={styles.chips}>
        {FOIA_SCENARIO_TEMPLATES.map((tpl) => {
          const active = topic === tpl.topic;
          return (
            <Pressable
              key={tpl.id}
              accessibilityRole="button"
              accessibilityLabel={`Use ${tpl.label} template`}
              onPress={() => {
                setTopic(tpl.topic);
                setSelectedTypes(tpl.recordTypes);
                setEditedManually(false);
              }}
              style={[
                styles.chip,
                minTouchTargetStyle,
                active ? activeButtonStyle.container : { backgroundColor: colors.surface, borderColor: colors.rule },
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
                {tpl.label}
              </Text>
            </Pressable>
          );
        })}
      </View>

      <View
        style={{
          backgroundColor: colors.surface,
          borderColor: colors.rule,
          borderWidth: 1,
          borderRadius: radii.radius,
          padding: 12,
          marginTop: 10,
        }}
      >
        <Text style={{ color: colors.ink, fontFamily: fontFamilies.display, fontSize: 13, fontWeight: "700" }}>
          Wisconsin Best Practice (not sent to agency)
        </Text>
        <Text style={{ color: colors["ink-soft"], fontFamily: fontFamilies.body, fontSize: 13, marginTop: 4 }}>
          {WI_OPEN_RECORDS_BEST_PRACTICE}
        </Text>
      </View>

      <Text style={[styles.label, { color: colors.ink, fontFamily: fontFamilies.display }]}>
        Agency / Records Custodian
      </Text>
      <View style={styles.chips}>
        {templates.map((t) => {
          const active = t.agency_slug === selectedTemplate.agency_slug;
          return (
            <Pressable
              key={t.agency_slug}
              accessibilityRole="radio"
              accessibilityState={{ selected: active, checked: active }}
              onPress={() => setSelectedSlug(t.agency_slug)}
              style={[
                styles.chip,
                minTouchTargetStyle,
                active ? activeButtonStyle.container : { backgroundColor: colors.surface, borderColor: colors.rule },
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
                {t.agency_name}
              </Text>
            </Pressable>
          );
        })}
      </View>

      <Text style={[styles.label, { color: colors.ink, fontFamily: fontFamilies.display }]}>
        Topic or Agenda Item
      </Text>
      <TextInput
        value={topic}
        onChangeText={setTopic}
        placeholder="e.g. Flock ALPR contract or Item 28492"
        placeholderTextColor={colors["ink-soft"]}
        accessibilityLabel="Request topic"
        style={[
          styles.input,
          minTouchTargetStyle,
          { color: colors.ink, borderColor: colors.rule, backgroundColor: colors.surface, borderRadius: radii.radius, fontFamily: fontFamilies.body },
        ]}
      />

      <Text style={[styles.label, { color: colors.ink, fontFamily: fontFamilies.display }]}>
        Record Types
      </Text>
      <View style={styles.chips}>
        {RECORD_TYPE_CHOICES.map((rt) => {
          const active = selectedTypes.includes(rt);
          return (
            <Pressable
              key={rt}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: active }}
              onPress={() => toggleType(rt)}
              style={[
                styles.chip,
                minTouchTargetStyle,
                active ? activeButtonStyle.container : { backgroundColor: colors.surface, borderColor: colors.rule },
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
                {rt}
              </Text>
            </Pressable>
          );
        })}
      </View>

      <View style={styles.dateRow}>
        <View style={{ flex: 1, gap: 4 }}>
          <Text style={[styles.label, { color: colors.ink, fontFamily: fontFamilies.display }]}>From date</Text>
          <TextInput
            value={dateFrom}
            onChangeText={setDateFrom}
            placeholder="YYYY-MM-DD"
            placeholderTextColor={colors["ink-soft"]}
            accessibilityLabel="From date"
            style={[
              styles.input,
              minTouchTargetStyle,
              { color: colors.ink, borderColor: colors.rule, backgroundColor: colors.surface, borderRadius: radii.radius, fontFamily: fontFamilies.mono },
            ]}
          />
        </View>
        <View style={{ flex: 1, gap: 4 }}>
          <Text style={[styles.label, { color: colors.ink, fontFamily: fontFamilies.display }]}>To date</Text>
          <TextInput
            value={dateTo}
            onChangeText={setDateTo}
            placeholder="YYYY-MM-DD"
            placeholderTextColor={colors["ink-soft"]}
            accessibilityLabel="To date"
            style={[
              styles.input,
              minTouchTargetStyle,
              { color: colors.ink, borderColor: colors.rule, backgroundColor: colors.surface, borderRadius: radii.radius, fontFamily: fontFamilies.mono },
            ]}
          />
        </View>
      </View>

      <Text style={[styles.label, { color: colors.ink, fontFamily: fontFamilies.display }]}>
        Subject
      </Text>
      <TextInput
        value={subject}
        onChangeText={(v) => {
          setEditedManually(true);
          setSubject(v);
        }}
        accessibilityLabel="Request subject"
        style={[
          styles.input,
          minTouchTargetStyle,
          { color: colors.ink, borderColor: colors.rule, backgroundColor: colors.surface, borderRadius: radii.radius, fontFamily: fontFamilies.body },
        ]}
      />

      <Text style={[styles.label, { color: colors.ink, fontFamily: fontFamilies.display }]}>
        Request Letter
      </Text>
      <TextInput
        value={body}
        onChangeText={(v) => {
          setEditedManually(true);
          setBody(v);
        }}
        multiline
        accessibilityLabel="Request letter body"
        style={[
          styles.bodyInput,
          { color: colors.ink, borderColor: colors.rule, backgroundColor: colors.surface, borderRadius: radii.radius, fontFamily: fontFamilies.body },
        ]}
      />

      {feedback ? (
        <Text accessibilityLiveRegion="polite" style={[styles.note, { color: status["ok-ink"], fontFamily: fontFamilies.display }]}>
          {feedback}
        </Text>
      ) : null}

      <View style={styles.actions}>
        {!selectedTemplate.custodian_email?.trim() && selectedTemplate.portal_url?.trim() ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Open the agency's request form"
            onPress={() => {
              void Linking.openURL(selectedTemplate.portal_url!.trim()).catch(() => {});
              void saveDraft("draft").then(() =>
                setFeedback(
                  "This agency takes requests through its own form. Use Share / Copy to paste your letter there. Saved as a draft.",
                ),
              );
            }}
            style={[styles.btn, minTouchTargetStyle, activeButtonStyle.container, { borderRadius: radii.radius }]}
          >
            <Text style={[styles.btnText, activeButtonStyle.text, { fontFamily: fontFamilies.display }]}>
              Open Request Form
            </Text>
          </Pressable>
        ) : (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Send via Email"
            onPress={() => {
              const url = buildMailtoUrl(selectedTemplate.custodian_email ?? "", subject, body);
              void Linking.openURL(url).catch(() => {});
              void saveDraft("sent");
            }}
            style={[styles.btn, minTouchTargetStyle, activeButtonStyle.container, { borderRadius: radii.radius }]}
          >
            <Text style={[styles.btnText, activeButtonStyle.text, { fontFamily: fontFamilies.display }]}>
              Send via Mail & Track
            </Text>
          </Pressable>
        )}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Share or copy request"
          onPress={() => {
            void Share.share({ message: `${subject}\n\n${body}`, title: subject });
          }}
          style={[styles.btn, minTouchTargetStyle, { borderColor: colors.rule, backgroundColor: colors.surface, borderRadius: radii.radius }]}
        >
          <Text style={[styles.btnText, { color: colors.ink, fontFamily: fontFamilies.display }]}>
            Share / Copy
          </Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Save draft"
          onPress={() => void saveDraft("draft")}
          style={[styles.btn, minTouchTargetStyle, { borderColor: colors.rule, backgroundColor: colors.surface, borderRadius: radii.radius }]}
        >
          <Text style={[styles.btnText, { color: colors.ink, fontFamily: fontFamilies.display }]}>
            Save Draft
          </Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="View saved requests"
          onPress={() => openRoute("/dossiers")}
          style={[styles.btn, minTouchTargetStyle, { borderColor: colors.rule, backgroundColor: colors.surface, borderRadius: radii.radius }]}
        >
          <Text style={[styles.btnText, { color: colors.link, fontFamily: fontFamilies.display }]}>
            Open Saved
          </Text>
        </Pressable>
      </View>
    </ScrollView>
  );
}

const baseStyles = StyleSheet.create({
  container: { padding: 16, gap: 10 },
  heading: { fontSize: 22, fontWeight: "700" },
  note: { fontSize: 14, lineHeight: 20 },
  label: { fontSize: 14, fontWeight: "700", marginTop: 4 },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  chip: { borderWidth: 1, paddingHorizontal: 12, justifyContent: "center", alignItems: "center" },
  chipText: { fontSize: 13, fontWeight: "600" },
  dateRow: { flexDirection: "row", gap: 10 },
  input: { borderWidth: 1, paddingHorizontal: 12, paddingVertical: 8, fontSize: 15 },
  bodyInput: { borderWidth: 1, padding: 12, minHeight: 200, textAlignVertical: "top", fontSize: 15, lineHeight: 22 },
  actions: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 6 },
  btn: { borderWidth: 1, paddingHorizontal: 14, justifyContent: "center", alignItems: "center" },
  btnText: { fontSize: 15, fontWeight: "700" },
});
