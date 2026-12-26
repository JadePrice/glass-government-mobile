import React, { useEffect, useMemo, useRef, useState } from "react";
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
  markFoiaRequestSent,
  retargetLetter,
  updateFoiaRequestText,
  WI_OPEN_RECORDS_BEST_PRACTICE,
  type FoiaAgencyTemplate,
} from "../../src/data/foiaRequests";
import { openRoute } from "../../src/reader/nav";
import { cancelFoiaFollowUp, scheduleFoiaFollowUp } from "../../src/reminders/foiaFollowUp";
import { minTouchTargetStyle, useScaledStyles, useTheme } from "../../src/theme/ThemeContext";
import { useLayout } from "../../src/theme/useLayout";
import { StatusText } from "../../src/components/StatusText";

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

export default function NewFoiaRequestScreen() {
  const params = readQueryParams();
  const styles = useScaledStyles(baseStyles);
  const { colors, status, radii, fontFamilies, activeButtonStyle, textScale } = useTheme();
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
  /** The saved copy of this letter, so saving or sending again updates it instead of adding another. */
  const savedRef = useRef<{ id: string; notificationId: string | null } | null>(null);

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

  const selectAgency = (next: FoiaAgencyTemplate) => {
    if (editedManually && next.agency_slug !== selectedTemplate.agency_slug) {
      const moved = retargetLetter(body, selectedTemplate, next);
      setBody(moved.body);
      setFeedback(
        moved.ok
          ? `Your edited letter is now addressed to ${next.agency_name}. Read it through before you send it.`
          : `Your edited letter does not name ${next.agency_name}. Check who it is addressed to before you send it.`,
      );
    }
    setSelectedSlug(next.agency_slug);
  };

  const saveRequest = async (nextStatus: "draft" | "sent"): Promise<boolean> => {
    try {
      const db = await getAppDb();
      const text = {
        jurisdiction: selectedTemplate.jurisdiction,
        agency_name: selectedTemplate.agency_name,
        custodian_email: selectedTemplate.custodian_email ?? "",
        subject,
        body,
      };
      let saved = savedRef.current;
      if (!saved || !(await updateFoiaRequestText(db, saved.id, text))) {
        const row = await createFoiaRequest(db, { ...text, source_context: params.source ?? "" });
        saved = { id: row.id, notificationId: null };
        savedRef.current = saved;
      }
      if (nextStatus === "draft") {
        setFeedback("Saved draft to Saved -> Records Requests.");
        return true;
      }
      const days = selectedTemplate.response_business_days || 10;
      const followUpAt = addBusinessDaysIso(new Date(), days);
      await cancelFoiaFollowUp(saved.notificationId);
      saved.notificationId = await scheduleFoiaFollowUp(selectedTemplate.agency_name, subject, followUpAt);
      await markFoiaRequestSent(db, saved.id, followUpAt, saved.notificationId);
      setFeedback(
        `Saved to Saved -> Records Requests${saved.notificationId ? ` with a follow-up reminder in ${days} business days.` : "."}`,
      );
      return true;
    } catch {
      setFeedback("This request could not be saved on your device. Use Share / Copy to keep your letter.");
      return false;
    }
  };

  const sendByEmail = async () => {
    try {
      await Linking.openURL(buildMailtoUrl(selectedTemplate.custodian_email ?? "", subject, body));
    } catch {
      if (await saveRequest("draft")) {
        setFeedback("No email app could be opened. Your letter is saved as a draft. Use Share / Copy to send it another way.");
      }
      return;
    }
    await saveRequest("sent");
  };

  return (
    <ScrollView
      // Keep the buttons reachable while the keyboard is open.
      automaticallyAdjustKeyboardInsets
      keyboardDismissMode="on-drag"
      keyboardShouldPersistTaps="handled"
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
        <Text style={{ color: colors.ink, fontFamily: fontFamilies.display, fontSize: 13 * textScale, fontWeight: "700" }}>
          Wisconsin Best Practice (not sent to agency)
        </Text>
        <Text style={{ color: colors["ink-soft"], fontFamily: fontFamilies.body, fontSize: 13 * textScale, marginTop: 4 }}>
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
              onPress={() => selectAgency(t)}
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

      {editedManually ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Discard my edits and rebuild"
          onPress={() => setEditedManually(false)}
          style={[styles.btn, minTouchTargetStyle, { borderColor: colors.rule, backgroundColor: colors.surface, borderRadius: radii.radius }]}
        >
          <Text style={[styles.btnText, { color: colors.ink, fontFamily: fontFamilies.display }]}>
            Discard my edits and rebuild
          </Text>
        </Pressable>
      ) : null}

      {feedback ? (
        <StatusText style={[styles.note, { color: status["ok-ink"], fontFamily: fontFamilies.display }]}>
          {feedback}
        </StatusText>
      ) : null}

      <View style={styles.actions}>
        {!selectedTemplate.custodian_email?.trim() && selectedTemplate.portal_url?.trim() ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Open Request Form for this agency"
            onPress={() => {
              void (async () => {
                const url = selectedTemplate.portal_url!.trim();
                const opened = await Linking.openURL(url).then(() => true, () => false);
                if (!(await saveRequest("draft"))) return;
                setFeedback(
                  opened
                    ? "This agency takes requests through its own form. Use Share / Copy to paste your letter there. Saved as a draft."
                    : `The form did not open. You can type its address into your browser: ${url}. Saved as a draft.`,
                );
              })();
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
            accessibilityLabel="Send via Mail & Track"
            onPress={() => void sendByEmail()}
            style={[styles.btn, minTouchTargetStyle, activeButtonStyle.container, { borderRadius: radii.radius }]}
          >
            <Text style={[styles.btnText, activeButtonStyle.text, { fontFamily: fontFamilies.display }]}>
              Send via Mail & Track
            </Text>
          </Pressable>
        )}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Share / Copy"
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
          onPress={() => void saveRequest("draft")}
          style={[styles.btn, minTouchTargetStyle, { borderColor: colors.rule, backgroundColor: colors.surface, borderRadius: radii.radius }]}
        >
          <Text style={[styles.btnText, { color: colors.ink, fontFamily: fontFamilies.display }]}>
            Save Draft
          </Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Open Saved requests"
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
