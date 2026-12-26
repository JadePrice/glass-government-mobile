import React, { useCallback, useEffect, useState } from "react";
import {
  ActivityIndicator,
  Linking,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { FreshnessLine } from "../../../src/components/FreshnessLine";
import { GapBanner } from "../../../src/components/GapBanner";
import { isAllowedExternalUrl } from "../../../src/data/allowlist";
import { jurisdictionName } from "../../../src/data/jurisdictionName";
import { getAppDb } from "../../../src/data/db";
import { openRoute } from "../../../src/reader/nav";
import {
  addToDossier,
  createDossier,
  listDossiers,
} from "../../../src/data/dossiers";
import { fetchLiveMatter } from "../../../src/data/legisSync";
import { minTouchTargetStyle, useTheme, useScaledStyles } from "../../../src/theme/ThemeContext";
import type { Dossier, LiveMatterDetail } from "../../../src/types/contracts";
import { StatusText } from "../../../src/components/StatusText";

function readParams(): { jurisdiction: string; id: string } {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const router = require("expo-router") as {
      useLocalSearchParams?: () => Record<string, string | string[] | undefined>;
    };
    const raw = router?.useLocalSearchParams?.() ?? {};
    const jur = Array.isArray(raw.jurisdiction)
      ? raw.jurisdiction[0]
      : raw.jurisdiction;
    const id = Array.isArray(raw.id) ? raw.id[0] : raw.id;
    return {
      jurisdiction: jur || "madison",
      id: id || "",
    };
  } catch {
    return { jurisdiction: "madison", id: "" };
  }
}

async function openInSystemBrowser(url: string): Promise<void> {
  if (!isAllowedExternalUrl(url)) return;
  await Linking.openURL(url);
}

export default function MatterDetailScreen() {
  const styles = useScaledStyles(baseStyles);
  const { jurisdiction, id } = readParams();
  const { colors, status, radii, fontFamilies, activeButtonStyle } = useTheme();

  const [loading, setLoading] = useState(true);
  const [matter, setMatter] = useState<LiveMatterDetail | null>(null);
  const [errorReason, setErrorReason] = useState<string | null>(null);
  const [actionMessage, setActionMessage] = useState<string | null>(null);

  const [dossierModalOpen, setDossierModalOpen] = useState(false);
  const [dossiers, setDossiers] = useState<Dossier[]>([]);
  const [newDossierName, setNewDossierName] = useState("");

  const loadMatter = useCallback(async () => {
    if (!id) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setErrorReason(null);
    try {
      const db = await getAppDb();
      const res = await fetchLiveMatter(db, jurisdiction, id);
      if (res.data) {
        setMatter({
          ...res.data,
          source_mode: res.data.source_mode ?? res.mode,
          retrieved_at: res.data.retrieved_at ?? res.retrievedAt,
        });
      } else {
        setMatter(null);
        setErrorReason(res.error || "Matter record could not be loaded.");
      }
    } catch {
      setErrorReason(
        "Unable to fetch legislative matter from legis.glassgovernment.org.",
      );
    } finally {
      setLoading(false);
    }
  }, [jurisdiction, id]);

  useEffect(() => {
    void loadMatter();
  }, [loadMatter]);

  const openDossierModal = async () => {
    const db = await getAppDb();
    const list = await listDossiers(db);
    setDossiers(Array.isArray(list) ? list : []);
    setDossierModalOpen(true);
  };

  const saveMatterToDossier = async (dossierId: string, dossierName: string) => {
    const db = await getAppDb();
    await addToDossier(db, {
      dossierId,
      kind: "matter",
      targetKey: id,
      jurisdiction,
      titleSnapshot: matter?.file
        ? `${matter.file}: ${matter.title}`
        : matter?.title || `Matter ${id}`,
    });
    setDossierModalOpen(false);
    setActionMessage(`Saved matter to "${dossierName}".`);
  };

  if (loading) {
    return (
      <View style={[styles.center, { backgroundColor: colors["page-bg"] }]}>
        <ActivityIndicator color={colors.ink} />
      </View>
    );
  }

  if (!matter) {
    return (
      <View style={[styles.screen, { backgroundColor: colors["page-bg"] }]}>
        <View style={styles.content}>
          <GapBanner
            kind="unavailable"
            subject="Legislative matter"
            reason={errorReason}
          />
        </View>
      </View>
    );
  }

  return (
    <View style={[styles.screen, { backgroundColor: colors["page-bg"] }]}>
      <ScrollView
        contentContainerStyle={styles.content}
        // Keep the buttons reachable while the keyboard is open.
        automaticallyAdjustKeyboardInsets
        keyboardDismissMode="on-drag"
        keyboardShouldPersistTaps="handled"
      >
        <View
          style={[
            styles.card,
            {
              backgroundColor: colors.surface,
              borderColor: colors.rule,
              borderRadius: radii.radius,
            },
          ]}
        >
          <View style={styles.topRow}>
            <Text
              style={[
                styles.eyebrow,
                { color: colors["ink-soft"], fontFamily: fontFamilies.mono },
              ]}
            >
              {[
                jurisdictionName(jurisdiction),
                matter.file,
                matter.type_name,
              ]
                .filter(Boolean)
                .join(" • ")}
            </Text>
          </View>

          <Text
            style={[
              styles.title,
              { color: colors.ink, fontFamily: fontFamilies.body },
            ]}
          >
            {matter.title}
          </Text>

          <View style={styles.metaStack}>
            {matter.status_name ? (
              <Text
                style={[
                  styles.metaText,
                  { color: colors.ink, fontFamily: fontFamilies.display },
                ]}
              >
                Status: {matter.status_name}
              </Text>
            ) : null}
            {matter.body_name ? (
              <Text
                style={[
                  styles.metaText,
                  { color: colors["ink-soft"], fontFamily: fontFamilies.display },
                ]}
              >
                Body: {matter.body_name}
              </Text>
            ) : null}
            {matter.intro_date ? (
              <Text
                style={[
                  styles.metaText,
                  { color: colors["ink-soft"], fontFamily: fontFamilies.display },
                ]}
              >
                Introduced: {matter.intro_date}
              </Text>
            ) : null}
            {matter.passed_date ? (
              <Text
                style={[
                  styles.metaText,
                  { color: colors["ink-soft"], fontFamily: fontFamilies.display },
                ]}
              >
                Passed: {matter.passed_date}
              </Text>
            ) : null}
          </View>

          <FreshnessLine
            timestamp={matter.retrieved_at}
            mode={matter.source_mode ?? "live"}
          />

          {matter.restricted_view ? (
            <View
              style={[
                styles.restrictedBox,
                {
                  backgroundColor: status["warn-bg"],
                  borderColor: status["warn-border"],
                  borderRadius: radii.radius,
                },
              ]}
            >
              <Text
                style={[
                  styles.restrictedText,
                  { color: status["warn-ink"], fontFamily: fontFamilies.body },
                ]}
              >
                Full text or attachments for this matter are restricted to the official Legistar web page (MatterRestrictViewViaWeb).
              </Text>
            </View>
          ) : null}

          <View style={styles.actionsRow}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Save to Dossier"
              onPress={() => {
                void openDossierModal();
              }}
              style={[
                styles.actionBtn,
                minTouchTargetStyle,
                activeButtonStyle.container,
                { borderRadius: radii.radius },
              ]}
            >
              <Text
                style={[
                  styles.actionBtnText,
                  activeButtonStyle.text,
                  { fontFamily: fontFamilies.display },
                ]}
              >
                Save to Dossier
              </Text>
            </Pressable>

            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Draft records request for this matter"
              onPress={() => {
                openRoute(
                  `/request/new?jurisdiction=${encodeURIComponent(jurisdiction)}&topic=${encodeURIComponent(matter.file || matter.title || "Legistar Matter")}&source=${encodeURIComponent(`matter:${jurisdiction}:${id}`)}`,
                );
              }}
              style={[
                styles.actionBtn,
                minTouchTargetStyle,
                {
                  borderColor: colors.rule,
                  backgroundColor: colors["surface-sunk"],
                  borderRadius: radii.radius,
                },
              ]}
            >
              <Text
                style={[
                  styles.actionBtnText,
                  { color: colors.ink, fontFamily: fontFamilies.display },
                ]}
              >
                Draft records request
              </Text>
            </Pressable>

            {matter.official_url && isAllowedExternalUrl(matter.official_url) ? (
              <Pressable
                accessibilityRole="link"
                accessibilityLabel="Official Legistar page for this matter"
                onPress={() => {
                  void openInSystemBrowser(matter.official_url!);
                }}
                style={[
                  styles.actionBtn,
                  minTouchTargetStyle,
                  {
                    borderColor: colors.rule,
                    backgroundColor: colors["surface-sunk"],
                    borderRadius: radii.radius,
                  },
                ]}
              >
                <Text
                  style={[
                    styles.actionBtnText,
                    { color: colors.link, fontFamily: fontFamilies.display },
                  ]}
                >
                  Official Legistar page
                </Text>
              </Pressable>
            ) : null}
          </View>

          {actionMessage ? (
            <StatusText
              style={[
                styles.feedback,
                { color: status["ok-ink"], fontFamily: fontFamilies.display },
              ]}
            >
              {actionMessage}
            </StatusText>
          ) : null}
        </View>

        {/* Sponsors */}
        <View
          style={[
            styles.card,
            {
              backgroundColor: colors.surface,
              borderColor: colors.rule,
              borderRadius: radii.radius,
            },
          ]}
        >
          <Text
            style={[
              styles.sectionHeading,
              { color: colors.ink, fontFamily: fontFamilies.display },
            ]}
          >
            Sponsors
          </Text>
          {matter.sponsors === null ? (
            <GapBanner
              kind="unavailable"
              subject="Sponsors"
              reason="Sponsor list is unavailable from the official source."
            />
          ) : matter.sponsors.length === 0 ? (
            <GapBanner
              kind="none_listed"
              subject="Sponsors"
              reason="No sponsors are listed on this legislative matter."
            />
          ) : (
            matter.sponsors.map((sp, idx) => (
              <Text
                key={`${sp.name}-${idx}`}
                style={[
                  styles.sponsorItem,
                  { color: colors.ink, fontFamily: fontFamilies.body },
                ]}
              >
                • {sp.name}
              </Text>
            ))
          )}
        </View>

        {/* Legislative History */}
        <View
          style={[
            styles.card,
            {
              backgroundColor: colors.surface,
              borderColor: colors.rule,
              borderRadius: radii.radius,
            },
          ]}
        >
          <Text
            style={[
              styles.sectionHeading,
              { color: colors.ink, fontFamily: fontFamilies.display },
            ]}
          >
            Legislative History
          </Text>
          {matter.history === null ? (
            <GapBanner
              kind="unavailable"
              subject="History"
              reason="Legislative history is unavailable from the official source."
            />
          ) : matter.history.length === 0 ? (
            <GapBanner
              kind="none_listed"
              subject="History"
              reason="No legislative history actions are listed."
            />
          ) : (
            matter.history.map((h, idx) => (
              <View
                key={`hist-${idx}`}
                style={[styles.historyRow, { borderTopColor: colors.rule }]}
              >
                <Text
                  style={[
                    styles.historyDate,
                    { color: colors["ink-soft"], fontFamily: fontFamilies.mono },
                  ]}
                >
                  {[h.action_date, h.action_body_name].filter(Boolean).join(" • ")}
                </Text>
                <Text
                  style={[
                    styles.historyAction,
                    { color: colors.ink, fontFamily: fontFamilies.body },
                  ]}
                >
                  {h.action_name || "Action recorded"}
                </Text>
                {h.tally || h.roll_call_flag ? (
                  <Text
                    style={[
                      styles.historyTally,
                      { color: colors["ink-soft"], fontFamily: fontFamilies.display },
                    ]}
                  >
                    {h.roll_call_flag
                      ? `Roll Call${h.tally ? `: ${h.tally}` : ""}`
                      : `Vote: ${h.tally}`}
                  </Text>
                ) : null}
              </View>
            ))
          )}
        </View>

        {/* Official Attachments */}
        <View
          style={[
            styles.card,
            {
              backgroundColor: colors.surface,
              borderColor: colors.rule,
              borderRadius: radii.radius,
            },
          ]}
        >
          <Text
            style={[
              styles.sectionHeading,
              { color: colors.ink, fontFamily: fontFamilies.display },
            ]}
          >
            Official Attachments
          </Text>
          <Text
            style={[
              styles.attachNote,
              { color: colors["ink-soft"], fontFamily: fontFamilies.display },
            ]}
          >
            Official Legistar attachments open directly in your system browser and are never rehosted.
          </Text>

          {matter.attachments === null ? (
            <GapBanner
              kind="unavailable"
              subject="Attachments"
              reason="Attachment list is unavailable from the official source."
            />
          ) : matter.attachments.length === 0 ? (
            <GapBanner
              kind="none_listed"
              subject="Attachments"
              reason="No attachments are listed on this matter."
            />
          ) : (
            matter.attachments.map((att, idx) => {
              const allowed = isAllowedExternalUrl(att.hyperlink);
              return (
                <Pressable
                  key={`att-${idx}`}
                  accessibilityRole="link"
                  accessibilityLabel={`Open official attachment ${att.name} in system browser`}
                  disabled={!allowed}
                  onPress={() => {
                    void openInSystemBrowser(att.hyperlink);
                  }}
                  style={[
                    styles.attachmentBtn,
                    minTouchTargetStyle,
                    {
                      borderColor: colors.rule,
                      backgroundColor: colors["surface-sunk"],
                      borderRadius: radii.radius,
                      opacity: allowed ? 1 : 0.55,
                    },
                  ]}
                >
                  <Text
                    style={[
                      styles.attachmentName,
                      {
                        color: allowed ? colors.link : colors["ink-soft"],
                        fontFamily: fontFamilies.display,
                      },
                    ]}
                  >
                    {att.name}
                  </Text>
                  <Text
                    style={[
                      styles.attachmentSub,
                      { color: colors["ink-soft"], fontFamily: fontFamilies.display },
                    ]}
                  >
                    {allowed
                      ? "Opens official legistar1.com attachment in browser"
                      : "Blocked by URL allowlist"}
                  </Text>
                </Pressable>
              );
            })
          )}
        </View>
      </ScrollView>

      <Modal
        visible={dossierModalOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setDossierModalOpen(false)}
      >
        <View style={styles.modalBackdrop}>
          <View
            style={[
              styles.modalCard,
              {
                backgroundColor: colors.surface,
                borderColor: colors.rule,
                borderRadius: radii.radius,
              },
            ]}
          >
            <Text
              style={[
                styles.sectionHeading,
                { color: colors.ink, fontFamily: fontFamilies.display },
              ]}
            >
              Save matter to Dossier
            </Text>

            {dossiers.map((d) => (
              <Pressable
                key={d.id}
                accessibilityRole="button"
                accessibilityLabel={`Save to dossier ${d.name}`}
                onPress={() => {
                  void saveMatterToDossier(d.id, d.name);
                }}
                style={[
                  styles.dossierOption,
                  minTouchTargetStyle,
                  {
                    borderColor: colors.rule,
                    backgroundColor: colors["surface-sunk"],
                    borderRadius: radii.radius,
                  },
                ]}
              >
                <Text
                  style={[
                    styles.actionBtnText,
                    { color: colors.ink, fontFamily: fontFamilies.display },
                  ]}
                >
                  {d.name}
                </Text>
              </Pressable>
            ))}

            <View style={styles.newDossierRow}>
              <TextInput
                value={newDossierName}
                onChangeText={setNewDossierName}
                placeholder="Or create new dossier"
                placeholderTextColor={colors["ink-soft"]}
                accessibilityLabel="New dossier name"
                style={[
                  styles.dossierInput,
                  minTouchTargetStyle,
                  {
                    color: colors.ink,
                    borderColor: colors.rule,
                    backgroundColor: colors["surface-sunk"],
                    borderRadius: radii.radius,
                    fontFamily: fontFamilies.display,
                  },
                ]}
              />
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Create & Save"
                onPress={async () => {
                  const name = newDossierName.trim();
                  if (!name) return;
                  const db = await getAppDb();
                  const created = await createDossier(db, name);
                  setNewDossierName("");
                  await saveMatterToDossier(created.id, created.name);
                }}
                style={[
                  styles.actionBtn,
                  minTouchTargetStyle,
                  activeButtonStyle.container,
                  { borderRadius: radii.radius },
                ]}
              >
                <Text
                  style={[
                    styles.actionBtnText,
                    activeButtonStyle.text,
                    { fontFamily: fontFamilies.display },
                  ]}
                >
                  Create & Save
                </Text>
              </Pressable>
            </View>

            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Cancel save to dossier"
              onPress={() => setDossierModalOpen(false)}
              style={[
                styles.actionBtn,
                minTouchTargetStyle,
                {
                  borderColor: colors.rule,
                  backgroundColor: colors["surface-sunk"],
                  borderRadius: radii.radius,
                },
              ]}
            >
              <Text
                style={[
                  styles.actionBtnText,
                  { color: colors.ink, fontFamily: fontFamilies.display },
                ]}
              >
                Cancel
              </Text>
            </Pressable>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const baseStyles = StyleSheet.create({
  screen: {
    flex: 1,
  },
  center: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
  },
  content: {
    padding: 14,
    gap: 14,
  },
  card: {
    borderWidth: 1,
    padding: 14,
    gap: 10,
  },
  topRow: {
    flexDirection: "row",
  },
  eyebrow: {
    fontSize: 12,
    fontWeight: "700",
  },
  title: {
    fontSize: 20,
    fontWeight: "700",
    lineHeight: 27,
  },
  metaStack: {
    gap: 4,
  },
  metaText: {
    fontSize: 14,
  },
  restrictedBox: {
    borderWidth: 1,
    padding: 12,
  },
  restrictedText: {
    fontSize: 14,
    lineHeight: 20,
  },
  actionsRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
  },
  actionBtn: {
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 10,
    justifyContent: "center",
    alignItems: "center",
  },
  actionBtnText: {
    fontSize: 13,
    fontWeight: "700",
  },
  feedback: {
    fontSize: 13,
    fontWeight: "600",
  },
  sectionHeading: {
    fontSize: 16,
    fontWeight: "700",
  },
  sponsorItem: {
    fontSize: 15,
    lineHeight: 22,
  },
  historyRow: {
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: 10,
    gap: 3,
  },
  historyDate: {
    fontSize: 12,
  },
  historyAction: {
    fontSize: 14,
    fontWeight: "600",
  },
  historyTally: {
    fontSize: 12,
  },
  attachNote: {
    fontSize: 13,
    lineHeight: 18,
  },
  attachmentBtn: {
    borderWidth: 1,
    padding: 12,
    gap: 3,
  },
  attachmentName: {
    fontSize: 14,
    fontWeight: "700",
    textDecorationLine: "underline",
  },
  attachmentSub: {
    fontSize: 12,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: "rgba(0, 0, 0, 0.55)",
    justifyContent: "center",
    padding: 20,
  },
  modalCard: {
    borderWidth: 1,
    padding: 16,
    gap: 10,
  },
  dossierOption: {
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 10,
    justifyContent: "center",
  },
  newDossierRow: {
    flexDirection: "row",
    gap: 8,
    alignItems: "center",
  },
  dossierInput: {
    flex: 1,
    borderWidth: 1,
    paddingHorizontal: 10,
    paddingVertical: 8,
    fontSize: 14,
  },
});
