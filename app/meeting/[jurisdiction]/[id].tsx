import React, { useCallback, useEffect, useState } from "react";
import {
  ActivityIndicator,
  Linking,
  Modal,
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { CommentPrepTimer } from "../../../src/components/CommentPrepTimer";
import { FeedsAndExportsSheet } from "../../../src/components/FeedsAndExportsSheet";
import { FreshnessLine } from "../../../src/components/FreshnessLine";
import { GapBanner } from "../../../src/components/GapBanner";
import { isAllowedExternalUrl } from "../../../src/data/allowlist";
import { jurisdictionName } from "../../../src/data/jurisdictionName";
import { getAppDb } from "../../../src/data/db";
import { loadMeetingNote, saveMeetingNote } from "../../../src/data/meetingNotes";
import { openRoute } from "../../../src/reader/nav";
import {
  addToDossier,
  createDossier,
  listDossiers,
} from "../../../src/data/dossiers";
import { shareMeetingsIcs } from "../../../src/data/icsExport";
import {
  fetchItemVotes,
  fetchLiveMeeting,
  getStaticMeetingItems,
  listMeetings,
} from "../../../src/data/legisSync";
import {
  addMeetingToCalendar,
  cancelMeetingReminder,
  scheduleMeetingReminder,
} from "../../../src/reminders/localReminders";
import { minTouchTargetStyle, useTheme, useScaledStyles } from "../../../src/theme/ThemeContext";
import type {
  Dossier,
  LiveMeetingDetail,
  RollCallVoteRow,
  SourceMode,
  StaticMeetingEvent,
  StaticMeetingItem,
} from "../../../src/types/contracts";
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

function navigateToMatter(jur: string, matterId: number | string) {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { router } = require("expo-router") as {
      router?: { push: (path: string) => void };
    };
    router?.push(`/matter/${encodeURIComponent(jur)}/${encodeURIComponent(String(matterId))}`);
  } catch {
    // No-op outside router runtime
  }
}

async function openExternal(url: string): Promise<void> {
  if (!isAllowedExternalUrl(url)) return;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const WebBrowser = require("expo-web-browser") as typeof import("expo-web-browser");
    if (typeof WebBrowser?.openBrowserAsync === "function") {
      await WebBrowser.openBrowserAsync(url);
      return;
    }
  } catch {
    // Fallback
  }
  await Linking.openURL(url);
}

function withMeetingQuery(url: string, eventId: string): string {
  if (!url) return url;
  if (url.includes("meeting=")) return url;
  const sep = url.includes("?") ? "&" : "?";
  return `${url}${sep}meeting=${encodeURIComponent(eventId)}`;
}

function extractItemNumber(agendaNumber?: string | null): string | null {
  if (!agendaNumber) return null;
  const m = agendaNumber.trim().match(/^(\d+)/);
  return m ? m[1] : null;
}

export function normalizeVotes(raw: unknown): RollCallVoteRow[] {
  const unwrapped =
    raw && typeof raw === "object" && "data" in (raw as Record<string, unknown>) && "mode" in (raw as Record<string, unknown>)
      ? (raw as Record<string, unknown>).data
      : raw;
  if (Array.isArray(unwrapped)) return unwrapped as RollCallVoteRow[];
  if (unwrapped && typeof unwrapped === "object") {
    const obj = unwrapped as Record<string, unknown>;
    if (Array.isArray(obj.votes)) return obj.votes as RollCallVoteRow[];
  }
  return [];
}

export default function MeetingDetailScreen() {
  const styles = useScaledStyles(baseStyles);
  const { jurisdiction, id } = readParams();
  const { colors, status, radii, fontFamilies, activeButtonStyle, textScale } = useTheme();

  const [loading, setLoading] = useState(true);
  const [staticEvent, setStaticEvent] = useState<StaticMeetingEvent | null>(null);
  const [staticItems, setStaticItems] = useState<StaticMeetingItem[]>([]);
  const [liveDetail, setLiveDetail] = useState<LiveMeetingDetail | null>(null);
  const [liveUnavailableReason, setLiveUnavailableReason] = useState<string | null>(null);

  const [reminderSet, setReminderSet] = useState(false);
  const [actionMessage, setActionMessage] = useState<string | null>(null);

  const [expandedItemId, setExpandedItemId] = useState<string | null>(null);
  const [votesByItem, setVotesByItem] = useState<Record<string, RollCallVoteRow[]>>({});
  const [votesLoadingId, setVotesLoadingId] = useState<string | null>(null);
  const [votesErrorByItem, setVotesErrorByItem] = useState<Record<string, string>>({});

  const [dossierModalOpen, setDossierModalOpen] = useState(false);
  const [feedsModalOpen, setFeedsModalOpen] = useState(false);
  const [dossiers, setDossiers] = useState<Dossier[]>([]);
  const [newDossierName, setNewDossierName] = useState("");
  const [commentNote, setCommentNote] = useState("");
  const [noteSavedMsg, setNoteSavedMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!id) return;
    let active = true;
    void getAppDb()
      .then((db) => loadMeetingNote(db, jurisdiction, id))
      .then((txt) => {
        if (active) setCommentNote(txt);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [jurisdiction, id]);

  const loadMeeting = useCallback(async () => {
    if (!id) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const db = await getAppDb();
      const [events, items, reminderRow] = await Promise.all([
        listMeetings(db, { jurisdiction }),
        getStaticMeetingItems(db, jurisdiction, id),
        db.getFirstAsync<{ id: string }>(
          "SELECT id FROM scheduled_reminders WHERE jurisdiction = ? AND event_id = ?",
          [jurisdiction, id],
        ),
      ]);
      const found = Array.isArray(events)
        ? events.find((e) => String(e.event_id) === String(id)) ?? null
        : null;
      setStaticEvent(found);
      setStaticItems(Array.isArray(items) ? items : []);
      setReminderSet(Boolean(reminderRow));

      try {
        const liveRes = await fetchLiveMeeting(db, jurisdiction, id);
        if (liveRes.data) {
          setLiveDetail({
            ...liveRes.data,
            source_mode: liveRes.data.source_mode ?? liveRes.mode,
            retrieved_at: liveRes.data.retrieved_at ?? liveRes.retrievedAt,
          });
          setLiveUnavailableReason(null);
        } else {
          setLiveDetail(null);
          setLiveUnavailableReason(
            liveRes.error ||
              "Live Legistar meeting details could not be reached; displaying offline schedule export.",
          );
        }
      } catch {
        setLiveUnavailableReason(
          "Live Legistar meeting details could not be reached; displaying offline schedule export.",
        );
      }
    } finally {
      setLoading(false);
    }
  }, [jurisdiction, id]);

  useEffect(() => {
    void loadMeeting();
  }, [loadMeeting]);

  const bodyName = liveDetail?.body_name || staticEvent?.body || "Public Meeting";
  const dateText = liveDetail?.date || staticEvent?.date || "";
  const timeText = liveDetail?.time || staticEvent?.time || "";
  const officialUrl = liveDetail?.official_url || staticEvent?.source_url || null;
  const watchUrl = liveDetail?.watch_url || null;
  const registration = liveDetail?.registration ?? null;
  const jurLabel = jurisdictionName(jurisdiction);

  const sourceMode: SourceMode =
    liveDetail?.source_mode ?? (liveDetail ? "live" : "offline-export");
  const timestamp = liveDetail?.retrieved_at ?? staticEvent?.as_of ?? null;

  const agendaItems = liveDetail?.items ?? null;
  const fallbackStaticItems = staticItems;

  const handleToggleVotes = async (itemId: string) => {
    if (expandedItemId === itemId) {
      setExpandedItemId(null);
      return;
    }
    setExpandedItemId(itemId);
    if (votesByItem[itemId]) return;

    setVotesLoadingId(itemId);
    try {
      const db = await getAppDb();
      const res = await fetchItemVotes(db, jurisdiction, itemId);
      if (res.data === null) {
        setVotesErrorByItem((prev) => ({
          ...prev,
          [itemId]: res.error || "Roll-call member breakdown is unavailable right now.",
        }));
      } else {
        setVotesByItem((prev) => ({ ...prev, [itemId]: normalizeVotes(res.data) }));
        setVotesErrorByItem(({ [itemId]: _cleared, ...rest }) => rest);
      }
    } catch {
      setVotesErrorByItem((prev) => ({
        ...prev,
        [itemId]: "Roll-call member breakdown is unavailable right now.",
      }));
    } finally {
      setVotesLoadingId(null);
    }
  };

  const handleAddToCalendar = async () => {
    try {
      const eventObj: StaticMeetingEvent = staticEvent ?? {
        jurisdiction,
        event_id: id,
        body: bodyName,
        date: dateText,
        time: timeText || "",
        agenda_status: liveDetail?.agenda_status || "",
        minutes_status: liveDetail?.minutes_status || "",
        agenda_url: liveDetail?.agenda_url || "",
        minutes_url: liveDetail?.minutes_url || "",
        source_url: officialUrl || "",
        as_of: timestamp || "",
        scheduled_only: false,
      };
      const regUrl = registration?.form_url
        ? withMeetingQuery(registration.form_url, id)
        : undefined;
      const res = await addMeetingToCalendar(eventObj, jurLabel, regUrl);
      setActionMessage(
        {
          saved: "Added meeting to your calendar.",
          opened: "Opened your calendar app. The meeting is added once you save it there.",
          canceled: "Not added to your calendar.",
          "permission-denied": "Calendar permission denied. Enable Calendar access in system settings.",
          "invalid-date": "This meeting has no date and time the calendar can use.",
        }[res],
      );
    } catch {
      setActionMessage("No calendar app could be opened.");
    }
  };

  const handleToggleReminder = async () => {
    try {
      const db = await getAppDb();
      if (reminderSet) {
        await cancelMeetingReminder(db, jurisdiction, id);
        setReminderSet(false);
        setActionMessage("Meeting reminder cancelled.");
      } else {
        const res = await scheduleMeetingReminder(db, {
          jurisdiction,
          eventId: id,
          body: bodyName,
          date: dateText,
          time: timeText || "",
        });
        if (res.scheduled) {
          setReminderSet(true);
          setActionMessage("Local meeting reminder scheduled.");
        } else if (res.reason === "past-meeting") {
          setActionMessage("Reminder not scheduled because this meeting is in the past.");
        } else if (res.reason === "permission-denied") {
          setActionMessage("Notification permission denied. Enable notifications in settings.");
        } else if (res.reason === "invalid-date") {
          setActionMessage("Cannot schedule reminder: meeting date or time is invalid.");
        } else {
          setActionMessage("Could not schedule notification reminder.");
        }
      }
    } catch {
      setActionMessage("Could not update notification reminder.");
    }
  };

  const openDossierModal = async () => {
    const db = await getAppDb();
    const list = await listDossiers(db);
    setDossiers(Array.isArray(list) ? list : []);
    setDossierModalOpen(true);
  };

  const saveMeetingToDossier = async (dossierId: string, dossierName: string) => {
    const db = await getAppDb();
    await addToDossier(db, {
      dossierId,
      kind: "meeting",
      targetKey: id,
      jurisdiction,
      titleSnapshot: `${bodyName} (${dateText})`,
    });
    setDossierModalOpen(false);
    setActionMessage(`Saved meeting to "${dossierName}".`);
  };

  if (loading && !staticEvent && !liveDetail) {
    return (
      <View style={[styles.center, { backgroundColor: colors["page-bg"] }]}>
        <ActivityIndicator color={colors.ink} />
      </View>
    );
  }

  const madisonRegUrl =
    registration?.form_url && jurisdiction === "madison"
      ? withMeetingQuery(registration.form_url, id)
      : registration?.form_url ?? null;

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
          <Text
            style={[
              styles.eyebrow,
              { color: colors["ink-soft"], fontFamily: fontFamilies.display },
            ]}
          >
            {jurLabel}
          </Text>
          <Text
            style={[
              styles.title,
              { color: colors.ink, fontFamily: fontFamilies.body },
            ]}
          >
            {bodyName}
          </Text>
          <Text
            style={[
              styles.metaLine,
              { color: colors["ink-soft"], fontFamily: fontFamilies.display },
            ]}
          >
            {[dateText, timeText, liveDetail?.location].filter(Boolean).join(" • ")}
          </Text>
          <FreshnessLine timestamp={timestamp} mode={sourceMode} />

          {liveUnavailableReason ? (
            <GapBanner
              kind="unavailable"
              subject="Live meeting feed"
              reason={liveUnavailableReason}
            />
          ) : null}

          <View style={styles.actionGrid}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Export .ics calendar file"
              onPress={() => {
                const ev: StaticMeetingEvent = {
                  jurisdiction,
                  event_id: id,
                  body: bodyName,
                  date: dateText,
                  time: timeText || "",
                  agenda_status: liveDetail?.agenda_status || staticEvent?.agenda_status || "",
                  minutes_status: liveDetail?.minutes_status || staticEvent?.minutes_status || "",
                  agenda_url: liveDetail?.agenda_url || staticEvent?.agenda_url || "",
                  minutes_url: liveDetail?.minutes_url || staticEvent?.minutes_url || "",
                  source_url: officialUrl || "",
                  as_of: timestamp || "",
                  scheduled_only: false,
                };
                void shareMeetingsIcs([ev], `meeting-${jurisdiction}-${id}.ics`, bodyName);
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
                Export .ics
              </Text>
            </Pressable>

            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Feeds / Export for this meeting"
              onPress={() => setFeedsModalOpen(true)}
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
                Feeds / Export
              </Text>
            </Pressable>

            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Add to Calendar"
              onPress={() => {
                void handleAddToCalendar();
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
                Add to Calendar
              </Text>
            </Pressable>

            <Pressable
              accessibilityRole="button"
              accessibilityLabel={
                reminderSet ? "Reminder set. Cancel it" : "Remind me about this meeting"
              }
              accessibilityState={{ selected: reminderSet }}
              onPress={() => {
                void handleToggleReminder();
              }}
              style={[
                styles.actionBtn,
                minTouchTargetStyle,
                reminderSet
                  ? activeButtonStyle.container
                  : {
                      borderColor: colors.rule,
                      backgroundColor: colors["surface-sunk"],
                    },
                { borderRadius: radii.radius },
              ]}
            >
              <Text
                style={[
                  styles.actionBtnText,
                  reminderSet ? activeButtonStyle.text : { color: colors.ink },
                  { fontFamily: fontFamilies.display },
                ]}
              >
                {reminderSet ? "Reminder set" : "Remind me"}
              </Text>
            </Pressable>

            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Save to Dossier"
              onPress={() => {
                void openDossierModal();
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
                Save to Dossier
              </Text>
            </Pressable>

            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Draft records request for this meeting"
              onPress={() => {
                openRoute(
                  `/request/new?jurisdiction=${encodeURIComponent(jurisdiction)}&topic=${encodeURIComponent(liveDetail?.body_name || staticEvent?.body || "Public Meeting")}&source=${encodeURIComponent(`meeting:${jurisdiction}:${id}`)}`,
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

            {officialUrl && isAllowedExternalUrl(officialUrl) ? (
              <Pressable
                accessibilityRole="link"
                accessibilityLabel="Official Legistar page for this meeting"
                onPress={() => {
                  void openExternal(officialUrl);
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

        {/* Take Part Box */}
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
            Take part
          </Text>

          {!registration || registration.state === "unavailable" ? (
            <GapBanner
              kind="unavailable"
              subject="Public comment registration"
              reason="Live registration status is unavailable for this meeting."
            />
          ) : (
            <View style={styles.takePartBody}>
              <View
                style={[
                  styles.regStatusPill,
                  {
                    backgroundColor:
                      registration.state === "open"
                        ? status["ok-bg"]
                        : colors["surface-sunk"],
                    borderColor:
                      registration.state === "open"
                        ? status["ok-border"]
                        : colors.rule,
                    borderRadius: radii.radiusPill,
                  },
                ]}
              >
                <Text
                  style={[
                    styles.regStatusText,
                    {
                      color:
                        registration.state === "open"
                          ? status["ok-ink"]
                          : colors["ink-soft"],
                      fontFamily: fontFamilies.display,
                    },
                  ]}
                >
                  Registration: {registration.state}
                </Text>
              </View>

              {jurisdiction === "madison" ? (
                <Text
                  style={[
                    styles.takePartText,
                    { color: colors["ink-soft"], fontFamily: fontFamilies.body },
                  ]}
                >
                  The official City of Madison registration form pre-selects this meeting (?meeting={id}), but does not pre-fill the agenda item. Enter N as the agenda item number on the form.
                </Text>
              ) : jurisdiction === "dane" ? (
                <Text
                  style={[
                    styles.takePartText,
                    { color: colors["ink-soft"], fontFamily: fontFamilies.body },
                  ]}
                >
                  Dane County meetings accept hybrid Zoom participation and written public comments.
                </Text>
              ) : null}

              {madisonRegUrl && isAllowedExternalUrl(madisonRegUrl) ? (
                <Pressable
                  accessibilityRole="link"
                  accessibilityLabel={jurisdiction === "dane" ? "Hybrid Zoom / Registration" : "Register to speak / comment"}
                  onPress={() => {
                    void openExternal(madisonRegUrl);
                  }}
                  style={[
                    styles.primaryBtn,
                    minTouchTargetStyle,
                    activeButtonStyle.container,
                    { borderRadius: radii.radius },
                  ]}
                >
                  <Text
                    style={[
                      styles.primaryBtnText,
                      activeButtonStyle.text,
                      { fontFamily: fontFamilies.display },
                    ]}
                  >
                    {jurisdiction === "dane"
                      ? "Hybrid Zoom / Registration"
                      : "Register to speak / comment"}
                  </Text>
                </Pressable>
              ) : null}

              {registration.comment_inbox ? (
                <Text
                  selectable
                  style={[
                    styles.inboxText,
                    { color: colors.ink, fontFamily: fontFamilies.mono },
                  ]}
                >
                  Written comments: {registration.comment_inbox}
                </Text>
              ) : null}

              {watchUrl && isAllowedExternalUrl(watchUrl) ? (
                <Pressable
                  accessibilityRole="link"
                  accessibilityLabel="Watch meeting / Zoom link"
                  onPress={() => {
                    void openExternal(watchUrl);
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
                    Watch meeting / Zoom link
                  </Text>
                </Pressable>
              ) : null}
            </View>
          )}
        </View>

        {/* Local Public Comment Scratchpad */}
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
            accessibilityRole="header"
            style={[styles.sectionHeading, { color: colors.ink, fontFamily: fontFamilies.display }]}
          >
            Comment notes (local only)
          </Text>
          <TextInput
            value={commentNote}
            onChangeText={(txt) => {
              setCommentNote(txt);
              setNoteSavedMsg(null);
            }}
            multiline
            placeholder="Draft speaking points or questions for this meeting (stored only on this device)…"
            placeholderTextColor={colors["ink-soft"]}
            accessibilityLabel="Local public comment notes"
            style={[
              styles.dossierInput,
              {
                minHeight: 88,
                textAlignVertical: "top",
                color: colors.ink,
                borderColor: colors.rule,
                backgroundColor: colors["surface-sunk"],
                borderRadius: radii.radius,
                fontFamily: fontFamilies.body,
              },
            ]}
          />
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Save notes"
              onPress={() => {
                void getAppDb()
                  .then((db) => saveMeetingNote(db, jurisdiction, id, commentNote))
                  .then(() => setNoteSavedMsg("Saved on this device."))
                  .catch(() => {});
              }}
              style={[
                styles.actionBtn,
                minTouchTargetStyle,
                activeButtonStyle.container,
                { borderRadius: radii.radius },
              ]}
            >
              <Text style={[styles.actionBtnText, activeButtonStyle.text, { fontFamily: fontFamilies.display }]}>
                Save notes
              </Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Copy notes"
              onPress={() => {
                void Share.share({ message: commentNote }).catch(() => {});
              }}
              style={[
                styles.actionBtn,
                minTouchTargetStyle,
                {
                  borderColor: colors.rule,
                  backgroundColor: colors.surface,
                  borderRadius: radii.radius,
                },
              ]}
            >
              <Text style={[styles.actionBtnText, { color: colors.ink, fontFamily: fontFamilies.display }]}>
                Copy notes
              </Text>
            </Pressable>
            {noteSavedMsg ? (
              <StatusText style={{ color: status["ok-ink"], fontFamily: fontFamilies.display, fontSize: 13 * textScale }}>
                {noteSavedMsg}
              </StatusText>
            ) : null}
          </View>
          <CommentPrepTimer />
        </View>

        {/* Full Ordered Agenda */}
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
            Agenda Items
          </Text>

          {liveDetail && agendaItems === null ? (
            <GapBanner
              kind="unavailable"
              subject="Agenda items"
              reason={liveDetail.items_gap || "Agenda items could not be retrieved from Legistar."}
            />
          ) : null}

          {agendaItems && agendaItems.length === 0 ? (
            <GapBanner
              kind="none_listed"
              subject="Agenda items"
              reason="No agenda items are listed for this meeting."
            />
          ) : null}

          {agendaItems && agendaItems.length > 0
            ? agendaItems.map((item, idx) => {
                const itemIdStr = String(item.id);
                const itemNum = extractItemNumber(item.agenda_number);
                const isRollCall = Boolean(item.roll_call_flag);
                const tallyLabel = item.tally
                  ? isRollCall
                    ? `${item.tally} Roll Call`
                    : `${item.tally} Vote`
                  : isRollCall
                    ? "Roll Call"
                    : item.action_taken
                      ? "Voice Vote"
                      : null;
                const votesExpanded = expandedItemId === itemIdStr;
                const votes = votesByItem[itemIdStr] ?? [];
                const voteErr = votesErrorByItem[itemIdStr];

                return (
                  <View
                    key={`${itemIdStr}-${idx}`}
                    style={[
                      styles.agendaItem,
                      { borderTopColor: colors.rule },
                    ]}
                  >
                    <View style={styles.agendaMetaRow}>
                      {item.agenda_number ? (
                        <Text
                          style={[
                            styles.agendaNum,
                            { color: colors.ink, fontFamily: fontFamilies.mono },
                          ]}
                        >
                          {item.agenda_number}
                        </Text>
                      ) : null}
                      {item.matter_file && item.matter_id ? (
                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel={`Open legislative matter ${item.matter_file}`}
                          onPress={() => navigateToMatter(jurisdiction, item.matter_id!)}
                          style={[
                            styles.matterBtn,
                            minTouchTargetStyle,
                            {
                              borderColor: colors.rule,
                              backgroundColor: colors["surface-sunk"],
                              borderRadius: radii.radiusPill,
                            },
                          ]}
                        >
                          <Text
                            style={[
                              styles.matterBtnText,
                              { color: colors.link, fontFamily: fontFamilies.mono },
                            ]}
                          >
                            {item.matter_file}
                          </Text>
                        </Pressable>
                      ) : item.matter_file ? (
                        <Text
                          style={[
                            styles.matterPlain,
                            { color: colors["ink-soft"], fontFamily: fontFamilies.mono },
                          ]}
                        >
                          {item.matter_file}
                        </Text>
                      ) : null}
                    </View>

                    <Text
                      style={[
                        styles.itemTitle,
                        { color: colors.ink, fontFamily: fontFamilies.body },
                      ]}
                    >
                      {item.title}
                    </Text>

                    {item.action_taken ? (
                      <Text
                        style={[
                          styles.actionTaken,
                          { color: colors["ink-soft"], fontFamily: fontFamilies.display },
                        ]}
                      >
                        Action: {item.action_taken}
                      </Text>
                    ) : null}

                    {jurisdiction === "madison" && itemNum ? (
                      <Text
                        style={[
                          styles.enterHint,
                          { color: colors["ink-soft"], fontFamily: fontFamilies.display },
                        ]}
                      >
                        Enter {itemNum} as the agenda item number.
                      </Text>
                    ) : null}

                    {tallyLabel ? (
                      <View style={styles.tallyWrap}>
                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel={
                            isRollCall
                              ? `Toggle roll call votes: ${tallyLabel}`
                              : tallyLabel
                          }
                          accessibilityState={{ expanded: votesExpanded }}
                          disabled={!isRollCall}
                          onPress={() => {
                            if (isRollCall) {
                              void handleToggleVotes(itemIdStr);
                            }
                          }}
                          style={[
                            styles.tallyChip,
                            minTouchTargetStyle,
                            {
                              borderColor: colors.rule,
                              backgroundColor: colors["surface-sunk"],
                              borderRadius: radii.radiusPill,
                            },
                          ]}
                        >
                          <Text
                            style={[
                              styles.tallyText,
                              {
                                color: isRollCall ? colors.link : colors["ink-soft"],
                                fontFamily: fontFamilies.display,
                              },
                            ]}
                          >
                            {tallyLabel}
                          </Text>
                        </Pressable>
                      </View>
                    ) : null}

                    {votesExpanded ? (
                      <View
                        style={[
                          styles.votesBox,
                          {
                            borderColor: colors.rule,
                            backgroundColor: colors["surface-sunk"],
                            borderRadius: radii.radius,
                          },
                        ]}
                      >
                        {votesLoadingId === itemIdStr ? (
                          <ActivityIndicator color={colors.ink} />
                        ) : voteErr ? (
                          <GapBanner kind="unavailable" subject="Member votes" reason={voteErr} />
                        ) : votes.length === 0 ? (
                          <GapBanner
                            kind="none_listed"
                            subject="Member votes"
                            reason="No individual member votes were returned for this item."
                          />
                        ) : (
                          votes.map((v, vIdx) => (
                            <View key={`${v.person_name}-${vIdx}`} style={styles.voteRow}>
                              <Text
                                style={[
                                  styles.votePerson,
                                  { color: colors.ink, fontFamily: fontFamilies.display },
                                ]}
                              >
                                {v.person_name}
                              </Text>
                              <Text
                                style={[
                                  styles.voteValue,
                                  { color: colors["ink-soft"], fontFamily: fontFamilies.display },
                                ]}
                              >
                                {v.value_name}
                              </Text>
                            </View>
                          ))
                        )}
                      </View>
                    ) : null}
                  </View>
                );
              })
            : null}

          {/* Offline static fallback items when liveDetail has no items */}
          {!agendaItems && fallbackStaticItems.length > 0
            ? fallbackStaticItems.map((it) => (
                <View
                  key={it.item_id}
                  style={[styles.agendaItem, { borderTopColor: colors.rule }]}
                >
                  <Text
                    style={[
                      styles.matterPlain,
                      { color: colors["ink-soft"], fontFamily: fontFamilies.mono },
                    ]}
                  >
                    {[it.sequence ? `#${it.sequence}` : null, it.matter_file, it.matter_type]
                      .filter(Boolean)
                      .join(" • ")}
                  </Text>
                  <Text
                    style={[
                      styles.itemTitle,
                      { color: colors.ink, fontFamily: fontFamilies.body },
                    ]}
                  >
                    {it.title}
                  </Text>
                  {it.action_taken ? (
                    <Text
                      style={[
                        styles.actionTaken,
                        { color: colors["ink-soft"], fontFamily: fontFamilies.display },
                      ]}
                    >
                      Action: {it.action_taken}
                    </Text>
                  ) : null}
                </View>
              ))
            : null}

          {!agendaItems && fallbackStaticItems.length === 0 && !liveDetail ? (
            <GapBanner
              kind="none_listed"
              subject="Agenda items"
              reason="No agenda items are listed in the offline export for this meeting."
            />
          ) : null}
        </View>
      </ScrollView>

      <FeedsAndExportsSheet
        visible={feedsModalOpen}
        onClose={() => setFeedsModalOpen(false)}
        jurisdiction={jurisdiction}
        bodyName={bodyName}
        exportActions={[
          {
            id: "meeting-ics",
            label: "Export this meeting (.ics)",
            accessibilityLabel: "Export this meeting as an ICS calendar file",
            onPress: async () => {
              const ev: StaticMeetingEvent = {
                jurisdiction,
                event_id: id,
                body: bodyName,
                date: dateText,
                time: timeText || "",
                agenda_status: liveDetail?.agenda_status || staticEvent?.agenda_status || "",
                minutes_status: liveDetail?.minutes_status || staticEvent?.minutes_status || "",
                agenda_url: liveDetail?.agenda_url || staticEvent?.agenda_url || "",
                minutes_url: liveDetail?.minutes_url || staticEvent?.minutes_url || "",
                source_url: officialUrl || "",
                as_of: timestamp || "",
                scheduled_only: false,
              };
              await shareMeetingsIcs([ev], `meeting-${jurisdiction}-${id}.ics`, bodyName);
            },
          },
        ]}
      />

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
              Save meeting to Dossier
            </Text>

            {dossiers.map((d) => (
              <Pressable
                key={d.id}
                accessibilityRole="button"
                accessibilityLabel={`Save to dossier ${d.name}`}
                onPress={() => {
                  void saveMeetingToDossier(d.id, d.name);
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
                  await saveMeetingToDossier(created.id, created.name);
                }}
                style={[
                  styles.primaryBtn,
                  minTouchTargetStyle,
                  activeButtonStyle.container,
                  { borderRadius: radii.radius },
                ]}
              >
                <Text
                  style={[
                    styles.primaryBtnText,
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
  eyebrow: {
    fontSize: 12,
    fontWeight: "700",
    textTransform: "uppercase",
    letterSpacing: 0.6,
  },
  title: {
    fontSize: 20,
    fontWeight: "700",
    lineHeight: 27,
  },
  metaLine: {
    fontSize: 14,
  },
  actionGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
  },
  actionBtn: {
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 10,
    justifyContent: "center",
    alignItems: "center",
  },
  actionBtnText: {
    fontSize: 13,
    fontWeight: "700",
  },
  primaryBtn: {
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 10,
    justifyContent: "center",
    alignItems: "center",
  },
  primaryBtnText: {
    fontSize: 14,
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
  takePartBody: {
    gap: 10,
  },
  regStatusPill: {
    alignSelf: "flex-start",
    borderWidth: 1,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  regStatusText: {
    fontSize: 12,
    fontWeight: "700",
    textTransform: "capitalize",
  },
  takePartText: {
    fontSize: 14,
    lineHeight: 20,
  },
  inboxText: {
    fontSize: 13,
  },
  agendaItem: {
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: 12,
    gap: 6,
  },
  agendaMetaRow: {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    gap: 8,
  },
  agendaNum: {
    fontSize: 13,
    fontWeight: "700",
  },
  matterBtn: {
    borderWidth: 1,
    paddingHorizontal: 10,
    paddingVertical: 4,
    justifyContent: "center",
  },
  matterBtnText: {
    fontSize: 12,
    fontWeight: "700",
    textDecorationLine: "underline",
  },
  matterPlain: {
    fontSize: 12,
  },
  itemTitle: {
    fontSize: 15,
    fontWeight: "600",
    lineHeight: 22,
  },
  actionTaken: {
    fontSize: 13,
  },
  enterHint: {
    fontSize: 12,
    fontStyle: "italic",
  },
  tallyWrap: {
    flexDirection: "row",
  },
  tallyChip: {
    borderWidth: 1,
    paddingHorizontal: 10,
    paddingVertical: 6,
    justifyContent: "center",
  },
  tallyText: {
    fontSize: 12,
    fontWeight: "700",
  },
  votesBox: {
    borderWidth: 1,
    padding: 10,
    gap: 6,
  },
  voteRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    gap: 8,
  },
  votePerson: {
    fontSize: 13,
    fontWeight: "600",
  },
  voteValue: {
    fontSize: 13,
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
