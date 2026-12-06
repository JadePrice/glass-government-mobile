import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { FreshnessLine } from "../../../src/components/FreshnessLine";
import { GapBanner } from "../../../src/components/GapBanner";
import { ZipFinderModal } from "../../../src/components/ZipFinderModal";
import { getAppDb } from "../../../src/data/db";
import { listStarredBodies, toggleStarredBody } from "../../../src/data/dossiers";
import {
  fetchLiveUpcoming,
  listMeetings,
  syncStaticLegistar,
} from "../../../src/data/legisSync";
import { minTouchTargetStyle, useTheme, useScaledStyles } from "../../../src/theme/ThemeContext";
import type {
  JurisdictionSlug,
  SourceMode,
  StaticMeetingEvent,
} from "../../../src/types/contracts";

type MeetingsFilter = "all" | "starred" | "open_reg";

function navigateTo(pathname: string) {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { router } = require("expo-router") as {
      router?: { push: (path: string) => void };
    };
    router?.push(pathname);
  } catch {
    // No-op outside router runtime
  }
}

function normalizeStarredSet(raw: unknown): Set<string> {
  const out = new Set<string>();
  if (!Array.isArray(raw)) return out;
  for (const row of raw) {
    if (typeof row === "string") {
      out.add(row.toLowerCase());
    } else if (row && typeof row === "object") {
      const obj = row as Record<string, unknown>;
      const name = obj.body_name ?? obj.bodyName ?? obj.body;
      if (typeof name === "string" && name.trim()) {
        out.add(name.trim().toLowerCase());
      }
    }
  }
  return out;
}

export function parseLiveUpcoming(raw: unknown): {
  regMap: Map<string, string>;
  retrievedAt: string | null;
  mode: SourceMode | null;
  failed: boolean;
  error: string | null;
} {
  const regMap = new Map<string, string>();
  if (!raw || typeof raw !== "object") {
    return { regMap, retrievedAt: null, mode: null, failed: true, error: null };
  }
  const envelope = raw as Record<string, unknown>;
  const isEnvelope = "data" in envelope && "mode" in envelope;
  const payload = isEnvelope ? envelope.data : raw;
  const envelopeMode =
    typeof envelope.mode === "string" ? (envelope.mode as SourceMode) : null;
  const envelopeRetrievedAt =
    typeof envelope.retrievedAt === "string" ? envelope.retrievedAt : null;
  const envelopeError =
    typeof envelope.error === "string" ? envelope.error : null;

  if (!payload || typeof payload !== "object") {
    return {
      regMap,
      retrievedAt: envelopeRetrievedAt,
      mode: envelopeMode,
      failed: isEnvelope && envelope.data === null,
      error: envelopeError,
    };
  }

  const obj = payload as Record<string, unknown>;
  const sourceObj =
    obj.source && typeof obj.source === "object"
      ? (obj.source as Record<string, unknown>)
      : null;

  const list = Array.isArray(payload)
    ? payload
    : [
        ...(Array.isArray(obj.meetings) ? obj.meetings : []),
        ...(Array.isArray(obj.events) ? obj.events : []),
        ...(Array.isArray(obj.scheduled) ? obj.scheduled : []),
      ];

  for (const item of list) {
    if (!item || typeof item !== "object") continue;
    const rec = item as Record<string, unknown>;
    const id = String(rec.id ?? rec.event_id ?? "");
    const reg = rec.registration as Record<string, unknown> | undefined;
    const state =
      typeof reg?.state === "string"
        ? reg.state
        : typeof rec.registration_state === "string"
          ? rec.registration_state
          : null;
    if (id && state) {
      regMap.set(id, state);
    }
  }

  const retrievedAt =
    typeof sourceObj?.retrieved_at === "string"
      ? sourceObj.retrieved_at
      : typeof obj.retrieved_at === "string"
        ? obj.retrieved_at
        : envelopeRetrievedAt;
  const mode =
    typeof sourceObj?.mode === "string"
      ? (sourceObj.mode as SourceMode)
      : typeof obj.source_mode === "string"
        ? (obj.source_mode as SourceMode)
        : envelopeMode;

  return {
    regMap,
    retrievedAt,
    mode,
    failed: false,
    error: envelopeError,
  };
}

export default function MeetingsScreen() {
  const styles = useScaledStyles(baseStyles);
  const { colors, status, radii, fontFamilies, activeButtonStyle } = useTheme();
  const [jurisdiction, setJurisdiction] = useState<JurisdictionSlug>("madison");
  const [filter, setFilter] = useState<MeetingsFilter>("all");
  const [events, setEvents] = useState<StaticMeetingEvent[]>([]);
  const [starredBodies, setStarredBodies] = useState<Set<string>>(new Set());
  const [liveRegMap, setLiveRegMap] = useState<Map<string, string>>(new Map());
  const [freshnessTime, setFreshnessTime] = useState<string | null>(null);
  const [freshnessMode, setFreshnessMode] = useState<SourceMode>("offline-export");
  const [liveGap, setLiveGap] = useState<string | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [refreshing, setRefreshing] = useState<boolean>(false);
  const [zipVisible, setZipVisible] = useState<boolean>(false);

  const loadLocal = useCallback(async (jur: JurisdictionSlug) => {
    const db = await getAppDb();
    const [rows, starred] = await Promise.all([
      listMeetings(db, { jurisdiction: jur }),
      listStarredBodies(db, jur),
    ]);
    const list = Array.isArray(rows) ? rows : [];
    setEvents(list);
    setStarredBodies(normalizeStarredSet(starred));
    if (list[0]?.as_of) {
      setFreshnessTime(list[0].as_of);
    }
  }, []);

  const refreshAll = useCallback(
    async (jur: JurisdictionSlug) => {
      setRefreshing(true);
      setLiveGap(null);
      try {
        const db = await getAppDb();
        await syncStaticLegistar(db).catch(() => {});
        await loadLocal(jur);

        try {
          const liveRaw = await fetchLiveUpcoming(db, jur);
          const parsed = parseLiveUpcoming(liveRaw);
          if (parsed.failed || liveRaw.data === null) {
            setLiveRegMap(new Map());
            setFreshnessMode("stale");
            setLiveGap(
              parsed.error ||
                liveRaw.error ||
                "Live registration status could not be refreshed; showing cached offline schedule.",
            );
          } else {
            setLiveRegMap(parsed.regMap);
            if (parsed.retrievedAt) setFreshnessTime(parsed.retrievedAt);
            setFreshnessMode(parsed.mode ?? "live");
            if (parsed.mode === "stale" && parsed.error) {
              setLiveGap(parsed.error);
            }
          }
        } catch {
          setFreshnessMode("stale");
          setLiveGap(
            "Live registration status could not be refreshed; showing cached offline schedule.",
          );
        }
      } finally {
        setRefreshing(false);
        setLoading(false);
      }
    },
    [loadLocal],
  );

  useEffect(() => {
    setLoading(true);
    void loadLocal(jurisdiction).then(() => refreshAll(jurisdiction));
  }, [jurisdiction, loadLocal, refreshAll]);

  const handleToggleStar = async (bodyName: string) => {
    const db = await getAppDb();
    await toggleStarredBody(db, jurisdiction, bodyName);
    const updated = await listStarredBodies(db, jurisdiction);
    setStarredBodies(normalizeStarredSet(updated));
  };

  const filteredEvents = useMemo(() => {
    return events.filter((ev) => {
      if (filter === "starred") {
        return starredBodies.has(ev.body.trim().toLowerCase());
      }
      if (filter === "open_reg") {
        const reg = liveRegMap.get(String(ev.event_id));
        return reg === "open";
      }
      return true;
    });
  }, [events, filter, starredBodies, liveRegMap]);

  const renderEvent = ({ item }: { item: StaticMeetingEvent }) => {
    const isStarred = starredBodies.has(item.body.trim().toLowerCase());
    const regState = liveRegMap.get(String(item.event_id));

    return (
      <View
        style={[
          styles.rowCard,
          {
            backgroundColor: colors.surface,
            borderColor: colors.rule,
            borderRadius: radii.radius,
          },
        ]}
      >
        <View style={styles.rowTop}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Open meeting ${item.body} on ${item.date}`}
            onPress={() => navigateTo(`/meeting/${jurisdiction}/${item.event_id}`)}
            style={[styles.rowMainPress, minTouchTargetStyle]}
          >
            <Text
              style={[
                styles.bodyTitle,
                { color: colors.ink, fontFamily: fontFamilies.body },
              ]}
            >
              {item.body}
            </Text>
            <Text
              style={[
                styles.dateLine,
                { color: colors["ink-soft"], fontFamily: fontFamilies.display },
              ]}
            >
              {item.date} {item.time ? `• ${item.time}` : ""}
            </Text>
          </Pressable>

          <Pressable
            accessibilityRole="button"
            accessibilityLabel={
              isStarred ? `Unstar ${item.body}` : `Star ${item.body}`
            }
            accessibilityState={{ selected: isStarred }}
            onPress={() => {
              void handleToggleStar(item.body);
            }}
            style={[
              styles.starBtn,
              minTouchTargetStyle,
              isStarred
                ? activeButtonStyle.container
                : {
                    backgroundColor: colors["surface-sunk"],
                    borderColor: colors.rule,
                  },
              { borderRadius: radii.radiusPill },
            ]}
          >
            <Text
              style={[
                styles.starBtnText,
                isStarred ? activeButtonStyle.text : { color: colors.ink },
                { fontFamily: fontFamilies.display },
              ]}
            >
              {isStarred ? "Starred" : "Star"}
            </Text>
          </Pressable>
        </View>

        <View style={styles.badgeRow}>
          {item.agenda_status ? (
            <View
              style={[
                styles.pill,
                {
                  borderColor: colors.rule,
                  backgroundColor: colors["surface-sunk"],
                  borderRadius: radii.radiusPill,
                },
              ]}
            >
              <Text
                style={[
                  styles.pillText,
                  { color: colors["ink-soft"], fontFamily: fontFamilies.display },
                ]}
              >
                Agenda: {item.agenda_status}
              </Text>
            </View>
          ) : null}

          {regState === "open" ? (
            <View
              style={[
                styles.pill,
                {
                  borderColor: status["ok-border"],
                  backgroundColor: status["ok-bg"],
                  borderRadius: radii.radiusPill,
                },
              ]}
            >
              <Text
                style={[
                  styles.pillText,
                  { color: status["ok-ink"], fontFamily: fontFamilies.display },
                ]}
              >
                Registration open
              </Text>
            </View>
          ) : null}

          {item.scheduled_only ? (
            <View
              style={[
                styles.pill,
                {
                  borderColor: colors.rule,
                  backgroundColor: colors["surface-sunk"],
                  borderRadius: radii.radiusPill,
                },
              ]}
            >
              <Text
                style={[
                  styles.pillText,
                  { color: colors["ink-soft"], fontFamily: fontFamilies.display },
                ]}
              >
                Scheduled
              </Text>
            </View>
          ) : null}
        </View>
      </View>
    );
  };

  return (
    <View style={[styles.screen, { backgroundColor: colors["page-bg"] }]}>
      <View style={[styles.controlsBox, { borderBottomColor: colors.rule }]}>
        <View style={styles.jurRow}>
          {(
            [
              { slug: "madison" as const, label: "City of Madison" },
              { slug: "dane" as const, label: "Dane County" },
            ] as const
          ).map((item) => {
            const active = jurisdiction === item.slug;
            return (
              <Pressable
                key={item.slug}
                accessibilityRole="button"
                accessibilityLabel={item.label}
                accessibilityState={{ selected: active }}
                onPress={() => setJurisdiction(item.slug)}
                style={[
                  styles.jurBtn,
                  minTouchTargetStyle,
                  active
                    ? activeButtonStyle.container
                    : {
                        backgroundColor: colors.surface,
                        borderColor: colors.rule,
                      },
                  { borderRadius: radii.radius },
                ]}
              >
                <Text
                  style={[
                    styles.jurText,
                    active ? activeButtonStyle.text : { color: colors.ink },
                    { fontFamily: fontFamilies.display },
                  ]}
                >
                  {item.label}
                </Text>
              </Pressable>
            );
          })}

          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Open ZIP Finder"
            onPress={() => setZipVisible(true)}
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
            <Text
              style={[
                styles.zipText,
                { color: colors.link, fontFamily: fontFamilies.display },
              ]}
            >
              ZIP Finder
            </Text>
          </Pressable>
        </View>

        <View style={styles.filterRow}>
          {(
            [
              { key: "all" as const, label: "All" },
              { key: "starred" as const, label: "Starred Bodies" },
              { key: "open_reg" as const, label: "Open for Registration" },
            ] as const
          ).map((chip) => {
            const active = filter === chip.key;
            return (
              <Pressable
                key={chip.key}
                accessibilityRole="button"
                accessibilityLabel={`Filter: ${chip.label}`}
                accessibilityState={{ selected: active }}
                onPress={() => setFilter(chip.key)}
                style={[
                  styles.filterChip,
                  minTouchTargetStyle,
                  active
                    ? activeButtonStyle.container
                    : {
                        backgroundColor: colors.surface,
                        borderColor: colors.rule,
                      },
                  { borderRadius: radii.radiusPill },
                ]}
              >
                <Text
                  style={[
                    styles.filterText,
                    active ? activeButtonStyle.text : { color: colors.ink },
                    { fontFamily: fontFamilies.display },
                  ]}
                >
                  {chip.label}
                </Text>
              </Pressable>
            );
          })}
        </View>

        <View style={styles.metaBar}>
          <FreshnessLine timestamp={freshnessTime} mode={freshnessMode} />
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Refresh meetings"
            onPress={() => {
              void refreshAll(jurisdiction);
            }}
            style={[
              styles.refreshBtn,
              minTouchTargetStyle,
              {
                borderColor: colors.rule,
                backgroundColor: colors.surface,
                borderRadius: radii.radius,
              },
            ]}
          >
            <Text
              style={[
                styles.refreshText,
                { color: colors.ink, fontFamily: fontFamilies.display },
              ]}
            >
              Refresh
            </Text>
          </Pressable>
        </View>

        {liveGap ? (
          <GapBanner kind="unavailable" subject="Live status" reason={liveGap} />
        ) : null}
      </View>

      {loading && events.length === 0 ? (
        <View style={styles.center}>
          <ActivityIndicator color={colors.ink} />
        </View>
      ) : (
        <FlatList
          data={filteredEvents}
          keyExtractor={(item) => `${item.jurisdiction}-${item.event_id}`}
          renderItem={renderEvent}
          refreshing={refreshing}
          onRefresh={() => {
            void refreshAll(jurisdiction);
          }}
          contentContainerStyle={styles.listContent}
          ListEmptyComponent={
            <GapBanner
              kind="none_listed"
              subject="Meetings"
              reason={
                filter === "starred"
                  ? "No upcoming or recent meetings match your starred bodies."
                  : filter === "open_reg"
                    ? "No meetings currently list open registration."
                    : "No meetings are listed in the current schedule window."
              }
            />
          }
        />
      )}

      <ZipFinderModal
        visible={zipVisible}
        onClose={() => setZipVisible(false)}
        onSelectJurisdiction={(slug) => setJurisdiction(slug)}
      />
    </View>
  );
}

const baseStyles = StyleSheet.create({
  screen: {
    flex: 1,
  },
  controlsBox: {
    paddingHorizontal: 14,
    paddingTop: 10,
    paddingBottom: 8,
    borderBottomWidth: 1,
    gap: 8,
  },
  jurRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
  },
  jurBtn: {
    flex: 1,
    borderWidth: 1,
    paddingHorizontal: 10,
    paddingVertical: 10,
    alignItems: "center",
    justifyContent: "center",
  },
  jurText: {
    fontSize: 14,
    fontWeight: "700",
  },
  zipBtn: {
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 10,
    alignItems: "center",
    justifyContent: "center",
  },
  zipText: {
    fontSize: 13,
    fontWeight: "700",
  },
  filterRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
  },
  filterChip: {
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 8,
    justifyContent: "center",
    alignItems: "center",
  },
  filterText: {
    fontSize: 12,
    fontWeight: "700",
  },
  metaBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  refreshBtn: {
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 8,
    justifyContent: "center",
    alignItems: "center",
  },
  refreshText: {
    fontSize: 12,
    fontWeight: "700",
  },
  listContent: {
    padding: 14,
    gap: 10,
  },
  rowCard: {
    borderWidth: 1,
    padding: 14,
    gap: 8,
  },
  rowTop: {
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
    gap: 10,
  },
  rowMainPress: {
    flex: 1,
    justifyContent: "center",
    gap: 4,
  },
  bodyTitle: {
    fontSize: 16,
    fontWeight: "700",
    lineHeight: 22,
  },
  dateLine: {
    fontSize: 13,
  },
  starBtn: {
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 8,
    justifyContent: "center",
    alignItems: "center",
  },
  starBtnText: {
    fontSize: 12,
    fontWeight: "700",
  },
  badgeRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 6,
  },
  pill: {
    borderWidth: 1,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  pillText: {
    fontSize: 12,
    fontWeight: "600",
  },
  center: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
  },
});
