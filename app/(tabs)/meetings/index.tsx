import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from "react-native";
import {
  FeedsAndExportsSheet,
  type ExportActionItem,
} from "../../../src/components/FeedsAndExportsSheet";
import { latestRead, sourceReadMillis } from "../../../src/data/asOf";
import { FreshnessLine } from "../../../src/components/FreshnessLine";
import { GapBanner } from "../../../src/components/GapBanner";
import { LegistarCatalogSheet } from "../../../src/components/LegistarCatalogSheet";
import { LocalityFallbackCard } from "../../../src/components/LocalityFallbackCard";
import {
  isoDateParts,
  MeetingsCalendar,
} from "../../../src/components/MeetingsCalendar";
import { MessageLine } from "../../../src/components/MessageLine";
import { renderNavIcon } from "../../../src/components/TabletNavRail";
import { ZipFinderModal } from "../../../src/components/ZipFinderModal";
import { meetingsToCsv, shareExportText } from "../../../src/data/dataExport";
import { getAppDb } from "../../../src/data/db";
import { listStarredBodies, toggleStarredBody } from "../../../src/data/dossiers";
import { shareMeetingsIcs } from "../../../src/data/icsExport";
import { fetchLegistarCatalog } from "../../../src/data/legistarCatalog";
import {
  extractUpcomingMeetings,
  fetchLiveJurisdictions,
  fetchLiveUpcomingLean,
  fetchLiveUpcomingRegistration,
  fetchUpstreamIcsMeetings,
  listMeetings,
  syncStaticLegistar,
  upsertLiveMeetings,
} from "../../../src/data/legisSync";
import {
  loadSelectedJurisdiction,
  saveSelectedJurisdiction,
} from "../../../src/data/prefs";
import { getStoredJurisdictionsFeed } from "../../../src/data/zipResolver";
import { FALLBACK_FOIA_TEMPLATES } from "../../../src/data/foiaRequests";
import { openRoute, useFocusEffectSafe } from "../../../src/reader/nav";
import { searchAll } from "../../../src/search/fts";
import {
  notifyWatchedSearchMatches,
  refreshSavedSearchCounts,
} from "../../../src/data/savedSearches";
import { minTouchTargetStyle, useTheme, useScaledStyles } from "../../../src/theme/ThemeContext";
import { useLayout } from "../../../src/theme/useLayout";
import type {
  JurisdictionMeta,
  JurisdictionSlug,
  LegistarCatalogEntry,
  SourceMode,
  StaticMeetingEvent,
} from "../../../src/types/contracts";

type MeetingsFilter = "all" | "starred" | "open_reg";
type MeetingsViewMode = "list" | "calendar";
const STALE_REFRESH_MS = 60_000;
/** A saved schedule last checked longer ago than this is called a stale copy, not a recent one. */
const RECENT_COPY_MS = 48 * 60 * 60 * 1000;
/** Controls taller than this share of the window scroll with the meetings, so large text leaves room to read. */
const MAX_FIXED_CONTROLS = 0.4;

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
  const { colors, status, radii, fontFamilies, activeButtonStyle, starColor } = useTheme();
  const layout = useLayout();
  const [jurisdiction, setJurisdiction] = useState<JurisdictionSlug>("madison");
  const [jurisdictions, setJurisdictions] = useState<JurisdictionMeta[]>([
    {
      slug: "madison",
      name: "City of Madison",
      short_name: "Madison",
      primary_body_id: 1,
      primary_body_name: "Common Council",
      web_host: "madison.legistar.com",
      api_base: "https://webapi.legistar.com/v1/madison",
      watch_url: "https://www.cityofmadison.com/watchmeetings",
      attend_url: null,
      written_inbox: null,
      zip_codes: [],
    },
    {
      slug: "dane",
      name: "Dane County",
      short_name: "Dane County",
      primary_body_id: 138,
      primary_body_name: "County Board",
      web_host: "dane.legistar.com",
      api_base: "https://webapi.legistar.com/v1/dane",
      watch_url: "https://www.cityofmadison.com/WatchDaneCountyBoard",
      attend_url: null,
      written_inbox: null,
      zip_codes: [],
    },
  ]);
  const [catalogEntries, setCatalogEntries] = useState<LegistarCatalogEntry[]>([]);
  const [catalogVisible, setCatalogVisible] = useState(false);
  const [catalogLoading, setCatalogLoading] = useState(false);
  const [feedsVisible, setFeedsVisible] = useState(false);
  const { height: windowHeight } = useWindowDimensions();
  const [controlsScroll, setControlsScroll] = useState(false);
  const [viewMode, setViewMode] = useState<MeetingsViewMode>(() =>
    !layout.isCompact ? "calendar" : "list",
  );
  const userPickedViewRef = useRef(false);
  useEffect(() => {
    if (!userPickedViewRef.current && !layout.isCompact) {
      setViewMode("calendar");
    }
  }, [layout.isCompact]);
  const [selectedDate, setSelectedDate] = useState<string | null>(() =>
    isoDateParts(new Date()).iso,
  );
  // Until you pick a day, the calendar opens on the next meeting, whichever source
  // the schedule came from. Stored rows can include past meetings, which are hidden.
  const userPickedDateRef = useRef(false);
  const [filter, setFilter] = useState<MeetingsFilter>("all");
  const [events, setEvents] = useState<StaticMeetingEvent[]>([]);
  const [starredBodies, setStarredBodies] = useState<Set<string>>(new Set());
  const [liveRegMap, setLiveRegMap] = useState<Map<string, string>>(new Map());
  const [freshnessTime, setFreshnessTime] = useState<string | null>(null);
  const [freshnessMode, setFreshnessMode] = useState<SourceMode>("offline-export");
  const [liveGap, setLiveGap] = useState<string | null>(null);
  const [liveGapClosed, setLiveGapClosed] = useState(false);
  const [loading, setLoading] = useState<boolean>(true);
  const [refreshing, setRefreshing] = useState<boolean>(false);
  const [zipVisible, setZipVisible] = useState<boolean>(false);
  useEffect(() => {
    if (userPickedDateRef.current) return;
    const today = isoDateParts(new Date()).iso;
    const next = events
      .map((e) => (e.date ?? "").slice(0, 10))
      .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d) && d >= today)
      .sort()[0];
    if (next) setSelectedDate(next);
  }, [events]);
  const reqSeqRef = useRef(0);
  const lastRefreshByJurRef = useRef<Map<string, number>>(new Map());
  const firstFocusRef = useRef(true);
  const initializedRef = useRef(false);

  const loadLocal = useCallback(async (jur: JurisdictionSlug, seq?: number) => {
    const db = await getAppDb();
    const [rows, starred, feed] = await Promise.all([
      listMeetings(db, { jurisdiction: jur }),
      listStarredBodies(db, jur),
      getStoredJurisdictionsFeed(db),
    ]);
    if (seq !== undefined && seq !== reqSeqRef.current) return [];
    const list = Array.isArray(rows) ? rows : [];
    setEvents(list);
    setStarredBodies(normalizeStarredSet(starred));
    if (Array.isArray(feed.jurisdictions) && feed.jurisdictions.length > 0) {
      setJurisdictions(feed.jurisdictions);
    }
    setFreshnessTime(latestRead(list));
    return list;
  }, []);

  const refreshAll = useCallback(
    async (jur: JurisdictionSlug) => {
      const seq = ++reqSeqRef.current;
      setRefreshing(true);
      setLiveGap(null);
      try {
        const db = await getAppDb();

        // Non-blocking background sync for optional bulk feed + live jurisdiction list
        let liveShownMs: number | null = null;
        void syncStaticLegistar(db)
          .then(async () => {
            // Show the new schedule now, not on the next visit.
            const rows = await listMeetings(db, { jurisdiction: jur });
            if (seq !== reqSeqRef.current || rows.length === 0) return;
            setEvents(rows);
            const read = latestRead(rows);
            if (liveShownMs === null) {
              setFreshnessTime(read);
            } else if (sourceReadMillis(read) > liveShownMs) {
              // The lookup answered first, with an older copy than this schedule.
              liveShownMs = null;
              setFreshnessTime(read);
              setFreshnessMode("cached");
            }
          })
          .then(() =>
            refreshSavedSearchCounts(
              db,
              async (q, sc) => (await searchAll(db, { query: q, scope: sc, limit: 200 })).length,
            ),
          )
          .then((updated) => notifyWatchedSearchMatches(db, updated))
          .catch(() => {});
        void fetchLiveJurisdictions(db)
          .then((jRes) => {
            if (seq === reqSeqRef.current && jRes.data?.jurisdictions?.length) {
              setJurisdictions(jRes.data.jurisdictions);
            }
          })
          .catch(() => {});

        let showedAny = false;
        const fastIcsPromise = fetchUpstreamIcsMeetings(db, jur)
          .then((icsRows) => {
            if (seq !== reqSeqRef.current || icsRows.length === 0) return icsRows;
            showedAny = true;
            setEvents((prev) => (prev.length > 0 ? prev : icsRows));
            setFreshnessMode((prev) => (prev === "offline-export" ? "cached" : prev));
            setLoading(false);
            return icsRows;
          })
          .catch(() => [] as StaticMeetingEvent[]);

        const livePromise = fetchLiveUpcomingLean(db, jur).catch((err) => ({
          data: null,
          mode: "stale" as const,
          retrievedAt: null,
          error: err instanceof Error ? err.message : "Network error",
        }));
        const [icsRows, liveRaw] = await Promise.all([fastIcsPromise, livePromise]);

        if (seq !== reqSeqRef.current) return;

        const parsed = parseLiveUpcoming(liveRaw);
        const liveEvents = liveRaw.data ? extractUpcomingMeetings(jur, liveRaw.data) : [];

        // The lookup can answer from an old copy, or list meetings without the ids the
        // app needs. Then the saved schedule is what is on screen, so date it by that.
        const savedRead = sourceReadMillis(
          latestRead(await listMeetings(db, { jurisdiction: jur }).catch(() => [])),
        );
        if (seq !== reqSeqRef.current) return;
        const liveReadMs = sourceReadMillis(parsed.retrievedAt);
        const answeredLive = parsed.mode === "live" || parsed.mode === "cached";
        const liveUnusable =
          (liveReadMs > 0 && liveReadMs < savedRead) ||
          (liveEvents.length === 0 && !answeredLive);

        if (liveEvents.length > 0 && !liveUnusable) {
          await upsertLiveMeetings(db, jur, liveRaw.data).catch(() => {});
          if (seq !== reqSeqRef.current) return;
          const dbRows = await listMeetings(db, { jurisdiction: jur }).catch(() => []);
          if (seq !== reqSeqRef.current) return;
          const merged = dbRows.length >= liveEvents.length ? dbRows : liveEvents;
          setEvents(merged);
          showedAny = true;
        } else {
          const dbRows = await listMeetings(db, { jurisdiction: jur }).catch(() => []);
          if (seq !== reqSeqRef.current) return;
          if (dbRows.length > 0) {
            setEvents(dbRows);
            if (liveUnusable) setFreshnessTime(latestRead(dbRows));
            showedAny = true;
          } else if (icsRows.length > 0) {
            setEvents(icsRows);
            showedAny = true;
          }
        }

        if (parsed.failed || liveRaw.data === null || liveUnusable) {
          setLiveRegMap(new Map());
          setFreshnessMode(showedAny ? "cached" : "stale");
          const detail = parsed.error || liveRaw.error;
          if (icsRows.length > 0) {
            setLiveGap(
              detail
                ? `Showing calendar schedule. ${detail}`
                : "Showing calendar schedule; live Legistar updates could not be refreshed.",
            );
          } else {
            setLiveGap(
              detail ||
                "Live registration status could not be refreshed; showing cached schedule.",
            );
          }
        } else {
          // A lean answer carries no registration; keep what we had and fill it in below.
          if (parsed.regMap.size > 0) setLiveRegMap(parsed.regMap);
          if (parsed.retrievedAt) {
            liveShownMs = liveReadMs;
            setFreshnessTime(parsed.retrievedAt);
          }
          // "fallback" means the lookup used another official site; its date says how old it is.
          setFreshnessMode(parsed.mode === "fallback" ? "cached" : (parsed.mode ?? "live"));
          if (parsed.mode === "stale" && parsed.error) {
            setLiveGap(parsed.error);
          }
          lastRefreshByJurRef.current.set(jur, Date.now());
          if (parsed.regMap.size === 0) {
            void fetchLiveUpcomingRegistration(db, jur)
              .then((regRes) => {
                if (seq !== reqSeqRef.current || !regRes.data?.registration) return;
                const next = new Map<string, string>();
                for (const [id, reg] of Object.entries(regRes.data.registration)) {
                  if (reg && typeof reg.state === "string") next.set(id, reg.state);
                }
                setLiveRegMap(next);
              })
              .catch(() => {});
          }
        }
      } catch {
        if (seq !== reqSeqRef.current) return;
        setFreshnessMode("stale");
        setLiveGap("Live registration status could not be refreshed; showing cached schedule.");
      } finally {
        if (seq === reqSeqRef.current) {
          setRefreshing(false);
          setLoading(false);
        }
      }
    },
    [],
  );

  useEffect(() => {
    let active = true;
    void (async () => {
      const db = await getAppDb();
      const savedJur = await loadSelectedJurisdiction(db).catch(() => "madison");
      if (!active) return;
      initializedRef.current = true;
      setJurisdiction(savedJur);
      setLoading(true);
      await loadLocal(savedJur);
      if (active) {
        await refreshAll(savedJur);
      }
    })();
    return () => {
      active = false;
    };
  }, [loadLocal, refreshAll]);

  const selectJurisdiction = useCallback(
    (nextJur: JurisdictionSlug) => {
      setJurisdiction(nextJur);
      setLoading(true);
      void (async () => {
        const db = await getAppDb();
        await saveSelectedJurisdiction(db, nextJur).catch(() => {});
        await loadLocal(nextJur);
        await refreshAll(nextJur);
      })();
    },
    [loadLocal, refreshAll],
  );

  useFocusEffectSafe(
    useCallback(() => {
      if (firstFocusRef.current) {
        firstFocusRef.current = false;
        return;
      }
      if (!initializedRef.current) return;
      void (async () => {
        const list = await loadLocal(jurisdiction);
        const lastMs = lastRefreshByJurRef.current.get(jurisdiction) ?? 0;
        if (list.length === 0 || Date.now() - lastMs >= STALE_REFRESH_MS) {
          await refreshAll(jurisdiction);
        }
      })();
    }, [jurisdiction, loadLocal, refreshAll]),
  );

  const openLegistarCatalog = useCallback(() => {
    setCatalogVisible(true);
    setCatalogLoading(true);
    void (async () => {
      try {
        const db = await getAppDb();
        const entries = await fetchLegistarCatalog(db);
        setCatalogEntries(entries);
      } finally {
        setCatalogLoading(false);
      }
    })();
  }, []);

  const handleToggleStar = async (bodyName: string) => {
    const db = await getAppDb();
    await toggleStarredBody(db, jurisdiction, bodyName);
    const updated = await listStarredBodies(db, jurisdiction);
    setStarredBodies(normalizeStarredSet(updated));
  };

  const filteredEvents = useMemo(() => {
    const now = new Date();
    const todayIso = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
    return events.filter((ev) => {
      const evDate = (ev.date ?? "").slice(0, 10);
      if (evDate && /^\d{4}-\d{2}-\d{2}$/.test(evDate) && evDate < todayIso) {
        return false;
      }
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

  const calendarDayEvents = useMemo(() => {
    if (!selectedDate) return filteredEvents;
    const prefix = selectedDate.slice(0, 10);
    return filteredEvents.filter((ev) => (ev.date ?? "").slice(0, 10) === prefix);
  }, [filteredEvents, selectedDate]);

  const exportActions = useMemo<ExportActionItem[]>(
    () => [
      {
        id: "ics-visible",
        label: `Export visible meetings (.ics, ${filteredEvents.length})`,
        accessibilityLabel: `Export ${filteredEvents.length} visible meetings as ICS calendar`,
        onPress: async () => {
          await shareMeetingsIcs(
            filteredEvents,
            `gg-meetings-${jurisdiction}.ics`,
            `Glass Government (${jurisdiction})`,
          );
        },
      },
      {
        id: "csv-visible",
        label: `Export visible meetings (.csv, ${filteredEvents.length})`,
        accessibilityLabel: `Export ${filteredEvents.length} visible meetings as CSV`,
        onPress: async () => {
          await shareExportText(
            `gg-meetings-${jurisdiction}.csv`,
            meetingsToCsv(filteredEvents),
            "text/csv",
            "Export meetings (.csv)",
          );
        },
      },
      {
        id: "json-visible",
        label: `Export visible meetings (.json, ${filteredEvents.length})`,
        accessibilityLabel: `Export ${filteredEvents.length} visible meetings as JSON`,
        onPress: async () => {
          await shareExportText(
            `gg-meetings-${jurisdiction}.json`,
            JSON.stringify(filteredEvents, null, 2),
            "application/json",
            "Export meetings (.json)",
          );
        },
      },
    ],
    [filteredEvents, jurisdiction],
  );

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
            focusable
            accessibilityRole="button"
            accessibilityLabel={
              isStarred ? `Unstar ${item.body}` : `Star ${item.body}`
            }
            accessibilityState={{ selected: isStarred }}
            onPress={() => {
              void handleToggleStar(item.body);
            }}
            style={(state) => {
              const { hovered, focused } = state as { hovered?: boolean; focused?: boolean };
              return [
                styles.starBtn,
                minTouchTargetStyle,
                {
                  backgroundColor: hovered ? colors.surface : colors["surface-sunk"],
                  borderColor: focused ? colors.ink : isStarred ? starColor : colors.rule,
                  borderRadius: radii.radiusPill,
                },
              ];
            }}
          >
            {renderNavIcon(
              isStarred ? "star" : "star-outline",
              isStarred ? starColor : colors["ink-soft"],
              20,
            )}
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

  const controls = (
      <View
        onLayout={(e) => {
          const tall = e.nativeEvent.layout.height > windowHeight * MAX_FIXED_CONTROLS;
          setControlsScroll((was) => (was === tall ? was : tall));
        }}
        style={[
          styles.controlsBox,
          {
            borderBottomColor: colors.rule,
            maxWidth: layout.contentMaxWidth,
            width: "100%",
            alignSelf: "center",
          },
        ]}
      >
        <View style={styles.jurRow}>
          {jurisdictions.map((item) => {
            const active = jurisdiction === item.slug;
            return (
              <Pressable
                key={item.slug}
                accessibilityRole="button"
                accessibilityLabel={item.name}
                accessibilityState={{ selected: active }}
                onPress={() => selectJurisdiction(item.slug)}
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
                  {item.name}
                </Text>
              </Pressable>
            );
          })}

          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Browse Legistar catalog"
            onPress={openLegistarCatalog}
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
              Catalog
            </Text>
          </Pressable>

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

          <View
            accessibilityRole="tablist"
            accessibilityLabel="Meetings layout view"
            style={styles.viewTabs}
          >
            {(
              [
                { key: "list" as const, label: "List" },
                { key: "calendar" as const, label: "Calendar" },
              ] as const
            ).map((tab) => {
              const active = viewMode === tab.key;
              return (
                <Pressable
                  key={tab.key}
                  accessibilityRole="tab"
                  accessibilityLabel={`${tab.label} view`}
                  accessibilityState={{ selected: active }}
                  onPress={() => {
                    userPickedViewRef.current = true;
                    setViewMode(tab.key);
                    if (tab.key === "calendar" && filteredEvents.length > 0) {
                      const prefix = selectedDate?.slice(0, 10) ?? "";
                      const hasOnSelected = filteredEvents.some(
                        (e) => (e.date ?? "").slice(0, 10) === prefix,
                      );
                      if (!hasOnSelected) {
                        const firstDated = filteredEvents.find((e) =>
                          /^\d{4}-\d{2}-\d{2}/.test(e.date ?? ""),
                        );
                        if (firstDated) setSelectedDate(firstDated.date.slice(0, 10));
                      }
                    }
                  }}
                  style={[
                    styles.filterChip,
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
                      styles.filterText,
                      active ? activeButtonStyle.text : { color: colors.ink },
                      { fontFamily: fontFamilies.display },
                    ]}
                  >
                    {tab.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </View>

        <View style={styles.metaBar}>
          <FreshnessLine
            timestamp={freshnessTime}
            mode={
              freshnessMode === "cached" &&
              Date.now() - sourceReadMillis(freshnessTime) > RECENT_COPY_MS
                ? "stale"
                : freshnessMode
            }
          />
          <View style={styles.metaActions}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Feeds / Export"
              onPress={() => setFeedsVisible(true)}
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
                  { color: colors.link, fontFamily: fontFamilies.display },
                ]}
              >
                Feeds / Export
              </Text>
            </Pressable>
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
        </View>

        {/* The line above always says how old the schedule is, so this can be closed. */}
        {liveGap && !liveGapClosed ? (
          events.length > 0 ? (
            <MessageLine
              message={liveGap}
              tone="quiet"
              closeLabel="Hide live status notice"
              onClose={() => setLiveGapClosed(true)}
            />
          ) : (
            <GapBanner kind="unavailable" subject="Live status" reason={liveGap} />
          )
        ) : null}
      </View>
  );

  return (
    <View style={[styles.screen, { backgroundColor: colors["page-bg"] }]}>
      {controlsScroll ? null : controls}

      {loading && events.length === 0 ? (
        <ScrollView contentContainerStyle={{ flexGrow: 1 }}>
          {controlsScroll ? controls : null}
          <View style={styles.center}>
            <ActivityIndicator color={colors.ink} />
          </View>
        </ScrollView>
      ) : viewMode === "calendar" ? (
        <ScrollView>
          {controlsScroll ? controls : null}
          <View
            style={[
              styles.calendarWrap,
              {
                maxWidth: layout.contentMaxWidth,
                width: "100%",
                alignSelf: "center",
                flexDirection: !layout.isCompact ? "row" : "column",
                alignItems: !layout.isCompact ? "flex-start" : "stretch",
              },
            ]}
          >
            <View style={!layout.isCompact ? styles.calendarPaneWide : undefined}>
              <MeetingsCalendar
                events={filteredEvents}
                selectedDate={selectedDate}
                onSelectDate={(iso) => {
                  userPickedDateRef.current = true;
                  setSelectedDate(iso);
                }}
              />
            </View>
            <View style={[styles.calendarDayList, !layout.isCompact ? styles.calendarListWide : undefined]}>
              <Text
                accessibilityRole="header"
                style={[styles.calendarDayHead, { color: colors.ink, fontFamily: fontFamilies.display }]}
              >
                {selectedDate ? `Meetings on ${selectedDate}` : "Selected day"} ({calendarDayEvents.length})
              </Text>
              {calendarDayEvents.length === 0 ? (
                <GapBanner
                  kind="none_listed"
                  subject="Selected date"
                  reason="No meetings match this date and filter."
                />
              ) : (
                calendarDayEvents.map((ev) => (
                  <View key={`${ev.jurisdiction}-${ev.event_id}`}>
                    {renderEvent({ item: ev })}
                  </View>
                ))
              )}
            </View>
          </View>
        </ScrollView>
      ) : (
        <FlatList
          ListHeaderComponent={controlsScroll ? <View style={styles.listControls}>{controls}</View> : undefined}
          data={filteredEvents}
          keyExtractor={(item) => `${item.jurisdiction}-${item.event_id}`}
          renderItem={renderEvent}
          initialNumToRender={12}
          maxToRenderPerBatch={10}
          windowSize={7}
          refreshing={refreshing}
          onRefresh={() => {
            void refreshAll(jurisdiction);
          }}
          contentContainerStyle={[
            styles.listContent,
            {
              maxWidth: layout.contentMaxWidth,
              width: "100%",
              alignSelf: "center",
            },
          ]}
          ListEmptyComponent={
            <View style={{ gap: 12 }}>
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
              {events.length === 0 ? (
                (() => {
                  const tpl =
                    FALLBACK_FOIA_TEMPLATES.find((t) => t.jurisdiction === jurisdiction) ??
                    FALLBACK_FOIA_TEMPLATES[0];
                  const portal =
                    catalogEntries.find((e) => e.slug === jurisdiction)?.portalUrl ??
                    tpl.portal_url;
                  return (
                    <LocalityFallbackCard
                      jurisdiction={jurisdiction}
                      template={tpl}
                      portalUrl={portal}
                      onDraftRequest={() =>
                        openRoute(`/request/new?jurisdiction=${encodeURIComponent(jurisdiction)}`)
                      }
                    />
                  );
                })()
              ) : null}
            </View>
          }
        />
      )}

      <LegistarCatalogSheet
        visible={catalogVisible}
        entries={catalogEntries}
        activeSlug={jurisdiction}
        loading={catalogLoading}
        onClose={() => setCatalogVisible(false)}
        onSelectJurisdiction={(slug) => selectJurisdiction(slug)}
      />

      <FeedsAndExportsSheet
        visible={feedsVisible}
        onClose={() => setFeedsVisible(false)}
        jurisdiction={jurisdiction}
        exportActions={exportActions}
      />

      <ZipFinderModal
        visible={zipVisible}
        onClose={() => setZipVisible(false)}
        onSelectJurisdiction={(slug) => selectJurisdiction(slug)}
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
    // Sized by its name, so large text wraps to a new row, not inside a word.
    flexGrow: 1,
    maxWidth: "100%",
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
    flexWrap: "wrap",
    gap: 8,
  },
  metaActions: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
  },
  viewTabs: {
    flexDirection: "row",
    gap: 6,
  },
  calendarWrap: {
    padding: 14,
    gap: 14,
  },
  calendarPaneWide: {
    width: 390,
  },
  calendarListWide: {
    flex: 1,
    minWidth: 0,
  },
  calendarDayList: {
    gap: 10,
  },
  calendarDayHead: {
    fontSize: 16,
    fontWeight: "700",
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
  freshnessNote: {
    fontSize: 13,
    lineHeight: 18,
  },
  listControls: {
    // Cancels the list padding: the controls bring their own.
    marginHorizontal: -14,
    marginTop: -14,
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
