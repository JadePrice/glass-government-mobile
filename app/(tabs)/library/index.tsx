import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  Image,
  Keyboard,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { BrandMark } from "../../../src/components/BrandMark";
import {
  FeedsAndExportsSheet,
  type ExportActionItem,
} from "../../../src/components/FeedsAndExportsSheet";
import { GapBanner } from "../../../src/components/GapBanner";
import { HighlightedSnippet } from "../../../src/components/HighlightedSnippet";
import {
  buildSearchResults,
  clearRecentSearches,
  emptySuggestions,
  filterSuggestions,
  loadRecentSearches,
  matchCountLine,
  rememberSearch,
  RESULTS_PAGE,
  tieredLibrarySearch,
  topMatchSuggestions,
  type LibraryResult,
  type Suggestion,
  type SuggestionGroup,
} from "../../../src/data/librarySearch";
import { tierMessage, type NoticePart, type TierInfo } from "../../../src/search/tiers";
import { WebsiteLink } from "../../../src/components/WebsiteLink";
import {
  recordsToCsv,
  recordsToMarkdownCitations,
  shareExportText,
} from "../../../src/data/dataExport";
import {
  agencyOptions,
  buildCollectionSummaries,
  byCatalogOrder,
  LIBRARY_SORT_OPTIONS,
  orderGroupsNewestFirst,
  recordAgencies,
  sortRecordsFlat,
  type LibrarySort,
  shouldShowRecentlyAdded,
  summaryPreview,
  thumbnailUri,
  type CollectionSummary,
} from "../../../src/data/libraryView";
import { getAppDb } from "../../../src/data/db";
import {
  getStoredCollections,
  listRecords,
  syncReadingRoom,
} from "../../../src/data/roomSync";
import {
  listSavedSearches,
  notifyWatchedSearchMatches,
  refreshSavedSearchCounts,
  type SavedSearch,
} from "../../../src/data/savedSearches";
import { listFoiaRequests } from "../../../src/data/foiaRequests";
import { loadUserScope } from "../../../src/data/onboarding";
import { CivicBriefingCard } from "../../../src/components/CivicBriefingCard";
import { searchAll } from "../../../src/search/fts";
import { openRoute, useFocusEffectSafe } from "../../../src/reader/nav";
import { listPowerMaps } from "../../../src/data/powerMaps";
import type { PowerMap } from "../../../src/types/contracts";
import { listFavoriteSlugs, toggleFavorite } from "../../../src/data/favorites";
import { renderNavIcon } from "../../../src/components/TabletNavRail";
import { useHiddenNotice } from "../../../src/components/useHiddenNotice";
import { BRIEFING_NOTICE_KEY, briefingHasNews, briefingSnapshot } from "../../../src/data/hiddenNotices";
import { minTouchTargetStyle, useTheme, useScaledStyles } from "../../../src/theme/ThemeContext";
import { useLayout } from "../../../src/theme/useLayout";
import type { ReadingRoomCollectionMeta, SearchHit, StoredRecord } from "../../../src/types/contracts";
import { StatusText } from "../../../src/components/StatusText";

type OfflineFilter = "all" | "downloaded" | "favorites";

interface CollectionSectionItem {
  type: "header" | "record";
  key: string;
  group?: string;
  count?: number;
  /** A header's own count line, in place of "N records". */
  countLine?: string;
  /** A header's note under the title (search: the fallback tier's line). */
  notice?: NoticePart[];
  record?: StoredRecord;
  /** The search engine's hit for a result row: its excerpt and page. */
  hit?: SearchHit | null;
}

function navigateToPowerMap(slug: string) {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { router } = require("expo-router") as {
      router?: { push: (path: string) => void };
    };
    router?.push(`/power-map/${encodeURIComponent(slug)}`);
  } catch {
    // No-op outside router runtime
  }
}

function navigateToRecord(slug: string, page?: number | null) {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { router } = require("expo-router") as {
      router?: { push: (path: string) => void };
    };
    router?.push(`/record/${encodeURIComponent(slug)}${page ? `?page=${page}` : ""}`);
  } catch {
    // No-op outside router runtime
  }
}

export default function LibraryScreen() {
  const styles = useScaledStyles(baseStyles);
  const { colors, status, radii, fontFamilies, activeButtonStyle, starColor } = useTheme();
  const layout = useLayout();
  const [records, setRecords] = useState<StoredRecord[]>([]);
  const [favoriteSlugs, setFavoriteSlugs] = useState<Set<string>>(new Set());
  const [powerMaps, setPowerMaps] = useState<PowerMap[]>([]);
  const [upstreamCollections, setUpstreamCollections] = useState<ReadingRoomCollectionMeta[]>([]);
  const [offlineFilter, setOfflineFilter] = useState<OfflineFilter>("all");
  const [selectedAgency, setSelectedAgency] = useState<string>("ALL");
  const [sort, setSort] = useState<LibrarySort>("default");
  const [menuOpen, setMenuOpen] = useState(false);
  // Section headings grow a little on tablets (useLayout.displayFontBoost).
  const headingBoost = {
    fontSize: (StyleSheet.flatten(styles.recentHeading)?.fontSize ?? 14) * layout.displayFontBoost,
  };
  const [selectedCollection, setSelectedCollection] = useState<string | null>(null);
  const [showAllRecords, setShowAllRecords] = useState<boolean>(false);
  const [feedsVisible, setFeedsVisible] = useState<boolean>(false);
  const [query, setQuery] = useState("");
  const [selectedType, setSelectedType] = useState<string | null>(null);
  // Search (the website's finder): ranked hits, suggestions, recent searches.
  const [hits, setHits] = useState<SearchHit[]>([]);
  const [hitsFor, setHitsFor] = useState("");
  const [tierInfo, setTierInfo] = useState<TierInfo | null>(null);
  const [searchFocused, setSearchFocused] = useState(false);
  const [recentSearches, setRecentSearches] = useState<string[]>([]);
  // Records or results shown so far; "Show more" adds a page.
  const [shownCount, setShownCount] = useState(RESULTS_PAGE);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [syncError, setSyncError] = useState<string | null>(null);
  const briefingNotice = useHiddenNotice(BRIEFING_NOTICE_KEY);
  const [briefingData, setBriefingData] = useState<{
    placeLabel: string;
    upcomingMeetingsCount: number;
    nextMeeting: { title: string; date: string } | null;
    watchedAlerts: Array<{ query: string; new_count: number }>;
    pendingFoiaCount: number;
  }>({
    placeLabel: "Madison & Dane County",
    upcomingMeetingsCount: 0,
    nextMeeting: null,
    watchedAlerts: [],
    pendingFoiaCount: 0,
  });

  const loadLocal = useCallback(async () => {
    const db = await getAppDb();
    const now = new Date();
    const todayIso = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
    const [rows, cols, favs, maps, savedSearches, foiaRows, scope, upcomingRows] = await Promise.all([
      listRecords(db),
      getStoredCollections(db),
      listFavoriteSlugs(db).catch(() => new Set<string>()),
      listPowerMaps(db).catch(() => [] as PowerMap[]),
      listSavedSearches(db).catch(() => [] as SavedSearch[]),
      listFoiaRequests(db).catch(() => []),
      loadUserScope(db).catch(() => "madison-dane" as const),
      db
        .getAllAsync<{ body: string; date: string }>(
          "SELECT body, date FROM meetings WHERE date >= ? ORDER BY date ASC LIMIT 25",
          [todayIso],
        )
        .catch(() => [] as Array<{ body: string; date: string }>),
    ]);
    setRecords(Array.isArray(rows) ? rows : []);
    setFavoriteSlugs(favs);
    setPowerMaps(Array.isArray(maps) ? maps : []);
    setUpstreamCollections(Array.isArray(cols) ? cols : []);

    const upcoming = Array.isArray(upcomingRows) ? upcomingRows : [];
    const watchedAlerts = (Array.isArray(savedSearches) ? savedSearches : []).filter(
      (s) => s.new_count > 0,
    );
    const pendingFoiaCount = (Array.isArray(foiaRows) ? foiaRows : []).filter(
      (f) => f.status === "draft" || f.status === "sent",
    ).length;
    const placeLabel =
      scope === "us-other"
        ? "U.S. & State Records"
        : scope === "national"
          ? "National Archive"
          : "Madison & Dane County";
    setBriefingData({
      placeLabel,
      upcomingMeetingsCount: upcoming.length,
      nextMeeting: upcoming[0] ? { title: upcoming[0].body, date: upcoming[0].date } : null,
      watchedAlerts,
      pendingFoiaCount,
    });
  }, []);

  const handleSync = useCallback(async () => {
    setRefreshing(true);
    setSyncError(null);
    try {
      const db = await getAppDb();
      await syncReadingRoom(db);
      void refreshSavedSearchCounts(
        db,
        async (q, sc) => (await searchAll(db, { query: q, scope: sc, limit: 200 })).length,
      )
        .then((updated) => notifyWatchedSearchMatches(db, updated))
        .catch(() => {});
      await loadLocal();
    } catch {
      setSyncError("Could not reach Reading Room catalog; showing local offline records.");
      await loadLocal();
    } finally {
      setRefreshing(false);
      setLoading(false);
    }
  }, [loadLocal]);

  useEffect(() => {
    void loadLocal().then(() => handleSync());
  }, [loadLocal, handleSync]);

  // Tabs stay mounted, so re-read the local catalog whenever the tab comes back:
  // a save, a delete or "Wipe all local data" on another tab changes it. After a
  // wipe the catalog is empty, so fetch it again instead of listing stale rows.
  const firstFocus = useRef(true);
  useFocusEffectSafe(
    useCallback(() => {
      if (firstFocus.current) {
        firstFocus.current = false;
        return;
      }
      void (async () => {
        const db = await getAppDb();
        const [rows, favs] = await Promise.all([
          listRecords(db),
          listFavoriteSlugs(db).catch(() => new Set<string>()),
        ]);
        const list = Array.isArray(rows) ? rows : [];
        setRecords(list);
        setFavoriteSlugs(favs);
        if (list.length === 0) void handleSync();
      })();
    }, [handleSync]),
  );


  const recentlyAdded = useMemo(() => {
    return [...records]
      .filter((r) => Boolean(r.added))
      .sort((a, b) => b.added.localeCompare(a.added))
      .slice(0, 6);
  }, [records]);

  // Every filter but agency: the pool the agency choices are counted over, so
  // each agency offered shows at least one record (the website counts its
  // filter options the same way).
  const controlRecords = useMemo(() => {
    return records.filter((r) => {
      if (offlineFilter === "downloaded" && r.download_state !== "verified") {
        return false;
      }
      if (offlineFilter === "favorites" && !favoriteSlugs.has(r.slug)) {
        return false;
      }
      if (selectedCollection !== null) {
        const recGroup = r.group?.trim() || "General Collection";
        if (recGroup !== selectedCollection) return false;
      }
      if (selectedType !== null && !(r.browse?.type ?? []).includes(selectedType)) {
        return false;
      }
      return true;
    });
  }, [records, favoriteSlugs, offlineFilter, selectedCollection, selectedType]);

  const trimmedQuery = query.trim();
  const searching = trimmedQuery !== "";

  // Ranked full-text hits for the query (titles, summaries, citations, agencies,
  // collections and the text of saved pages), a moment after typing stops.
  useEffect(() => {
    if (!trimmedQuery) {
      setHits([]);
      setHitsFor("");
      return;
    }
    let cancelled = false;
    const timer = setTimeout(() => {
      void (async () => {
        try {
          const db = await getAppDb();
          const found = await tieredLibrarySearch(db, trimmedQuery);
          if (!cancelled) {
            setHits(found.hits);
            setTierInfo(found.info);
            setHitsFor(trimmedQuery);
          }
        } catch {
          if (!cancelled) {
            setHits([]);
            setTierInfo(null);
            setHitsFor(trimmedQuery);
          }
        }
      })();
    }, 200);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [trimmedQuery]);

  useEffect(() => {
    void getAppDb()
      .then((db) => loadRecentSearches(db))
      .then(setRecentSearches)
      .catch(() => undefined);
  }, []);

  const searchResults = useMemo<LibraryResult[]>(
    () => (searching ? buildSearchResults(controlRecords, hitsFor === trimmedQuery ? hits : [], trimmedQuery) : []),
    [searching, controlRecords, hits, hitsFor, trimmedQuery],
  );

  // Every filter but agency: the pool the agency choices are counted over. While
  // searching, that is the search's results.
  const poolRecords = useMemo(
    () => (searching ? searchResults.map((r) => r.record) : controlRecords),
    [searching, searchResults, controlRecords],
  );

  const agencies = useMemo(
    () => agencyOptions(poolRecords, selectedAgency),
    [poolRecords, selectedAgency],
  );

  const filteredRecords = useMemo(() => {
    if (selectedAgency === "ALL") return poolRecords;
    return poolRecords.filter((r) => recordAgencies(r).includes(selectedAgency));
  }, [poolRecords, selectedAgency]);

  const collectionSummaries = useMemo<CollectionSummary[]>(
    () => buildCollectionSummaries(records, upstreamCollections),
    [records, upstreamCollections],
  );

  const isHubMode =
    query.trim() === "" &&
    offlineFilter === "all" &&
    selectedAgency === "ALL" &&
    selectedCollection === null &&
    selectedType === null &&
    !showAllRecords;

  // A new search, filter or sort starts again at the first page, at the top of
  // the list (the count line and any notice sit there).
  const listRef = useRef<FlatList<CollectionSectionItem>>(null);
  useEffect(() => {
    setShownCount(RESULTS_PAGE);
    listRef.current?.scrollToOffset({ offset: 0, animated: false });
  }, [trimmedQuery, offlineFilter, selectedAgency, selectedCollection, selectedType, sort, showAllRecords]);

  const remember = useCallback(async (text: string) => {
    const db = await getAppDb();
    setRecentSearches(await rememberSearch(db, text));
  }, []);

  const suggestionGroups = useMemo<SuggestionGroup[]>(() => {
    if (!searchFocused) return [];
    if (!searching) return emptySuggestions(recentSearches, records);
    return [
      ...topMatchSuggestions(searchResults.map((r) => r.hit).filter((h): h is SearchHit => Boolean(h))),
      ...filterSuggestions(controlRecords, trimmedQuery),
    ];
  }, [searchFocused, searching, recentSearches, records, searchResults, controlRecords, trimmedQuery]);

  const chooseSuggestion = useCallback(
    (s: Suggestion) => {
      setSearchFocused(false);
      Keyboard.dismiss();
      if (s.kind === "record") {
        if (searching) void remember(trimmedQuery);
        navigateToRecord(s.value);
        return;
      }
      if (s.kind === "query") {
        setQuery(s.value);
        void remember(s.value);
        return;
      }
      // A filter value: apply it and clear the words, as the website does.
      setQuery("");
      if (s.filter === "agency") setSelectedAgency(s.value);
      if (s.filter === "collection") setSelectedCollection(s.value);
      if (s.filter === "type") setSelectedType(s.value);
    },
    [remember, searching, trimmedQuery],
  );

  const exportActions = useMemo<ExportActionItem[]>(() => {
    const targetRecords = isHubMode ? records : filteredRecords;
    const labelSuffix = selectedCollection ? ` (${selectedCollection})` : "";
    return [
      {
        id: "csv-library",
        label: `Export records CSV (${targetRecords.length})${labelSuffix}`,
        accessibilityLabel: `Export ${targetRecords.length} library records as CSV`,
        onPress: async () => {
          await shareExportText(
            "glass-government-records.csv",
            recordsToCsv(targetRecords),
            "text/csv",
            "Export Reading Room records (.csv)",
          );
        },
      },
      {
        id: "md-library",
        label: `Export citations Markdown (${targetRecords.length})${labelSuffix}`,
        accessibilityLabel: `Export ${targetRecords.length} record citations as Markdown`,
        onPress: async () => {
          await shareExportText(
            "glass-government-citations.md",
            recordsToMarkdownCitations(targetRecords),
            "text/markdown",
            "Export Reading Room citations (.md)",
          );
        },
      },
    ];
  }, [filteredRecords, isHubMode, records, selectedCollection]);

  // How many records the list holds in all, for "Show more": the results while
  // searching (narrowed by agency), else every record the filters leave.
  const listTotal = useMemo(() => {
    if (!searching) return filteredRecords.length;
    const allowed = new Set(filteredRecords.map((r) => r.slug));
    return searchResults.filter((r) => allowed.has(r.record.slug)).length;
  }, [searching, filteredRecords, searchResults]);

  const catalogRows = useMemo<CollectionSectionItem[]>(() => {
    if (searching) {
      // The website's results: ranked (or in the chosen sort), a page at a time.
      const allowed = new Set(filteredRecords.map((r) => r.slug));
      const results = searchResults.filter((r) => allowed.has(r.record.slug));
      const hitBySlug = new Map(results.map((r) => [r.record.slug, r.hit]));
      // No results: an empty list, so the empty message (with what to try) shows.
      if (results.length === 0 && hitsFor === trimmedQuery) return [];
      const ordered =
        sort === "default" ? results.map((r) => r.record) : sortRecordsFlat(results.map((r) => r.record), sort);
      return [
        {
          type: "header",
          key: `hdr-search-${sort}`,
          group: hitsFor === trimmedQuery ? `Results for "${trimmedQuery}"` : "Searching…",
          countLine: matchCountLine(results.length, records.length),
          notice: hitsFor === trimmedQuery ? tierMessage(tierInfo, trimmedQuery) : [],
        },
        ...ordered.slice(0, shownCount).map((rec) => ({
          type: "record" as const,
          key: `res-${rec.slug}`,
          record: rec,
          hit: hitBySlug.get(rec.slug) ?? null,
        })),
      ];
    }
    if (sort !== "default") {
      // Any other sort lists every match as one flat list, as the website does.
      const label = LIBRARY_SORT_OPTIONS.find((o) => o.key === sort)?.label ?? "";
      const items = sortRecordsFlat(filteredRecords, sort);
      return [
        { type: "header", key: `hdr-sort-${sort}`, group: `Sorted by ${label}`, count: items.length },
        ...items.slice(0, shownCount).map((rec) => ({ type: "record" as const, key: `rec-${rec.slug}`, record: rec })),
      ];
    }
    const byGroup = new Map<string, StoredRecord[]>();
    for (const rec of filteredRecords) {
      const groupName = rec.group?.trim() || "General Collection";
      const bucket = byGroup.get(groupName) ?? [];
      bucket.push(rec);
      byGroup.set(groupName, bucket);
    }

    const out: CollectionSectionItem[] = [];
    // The website's default: collections newest first, records in its list order.
    const groups = orderGroupsNewestFirst(filteredRecords, upstreamCollections);
    // A page at a time: stop adding records (and the headings after them) at shownCount.
    let left = shownCount;
    for (const group of groups) {
      if (left <= 0) break;
      const all = byGroup.get(group) ?? [];
      all.sort(byCatalogOrder);
      const items = all.slice(0, left);
      left -= items.length;
      out.push({
        type: "header",
        key: `hdr-${group}`,
        group,
        count: all.length,
      });
      for (const rec of items) {
        out.push({
          type: "record",
          key: `rec-${rec.slug}`,
          record: rec,
        });
      }
    }
    return out;
  }, [
    filteredRecords,
    hitsFor,
    records.length,
    tierInfo,
    searchResults,
    searching,
    shownCount,
    sort,
    trimmedQuery,
    upstreamCollections,
  ]);

  const renderCatalogItem = ({ item }: { item: CollectionSectionItem }) => {
    if (item.type === "header") {
      return (
        <View
          style={[
            styles.collectionHeader,
            {
              backgroundColor: colors["surface-sunk"],
              borderTopColor: colors.rule,
              borderBottomColor: colors.rule,
            },
          ]}
        >
          <View style={styles.headerTextCol}>
            <Text
              accessibilityRole="header"
              style={[
                styles.collectionTitle,
                { color: colors.ink, fontFamily: fontFamilies.display },
              ]}
            >
              {item.group}
            </Text>
            {item.notice && item.notice.length > 0 ? (
              <StatusText
                testID="library-search-notice"
                style={[styles.searchNote, { color: colors["ink-soft"], fontFamily: fontFamilies.body }]}
              >
                {item.notice.map((part) => (typeof part === "string" ? part : `"${part.text}"`)).join("")}
              </StatusText>
            ) : null}
            {(item.notice ?? []).map((part) =>
              typeof part === "string" ? null : (
                <Pressable
                  key={`fix-${part.q}`}
                  accessibilityRole="button"
                  accessibilityLabel={`Search for ${part.text}`}
                  onPress={() => {
                    setQuery(part.q);
                    void remember(part.q);
                  }}
                  style={[
                    styles.fixBtn,
                    minTouchTargetStyle,
                    { borderColor: colors.rule, backgroundColor: colors.surface, borderRadius: radii.radius },
                  ]}
                >
                  <Text style={[styles.syncText, { color: colors.ink, fontFamily: fontFamilies.display }]}>
                    {`Search for "${part.text}"`}
                  </Text>
                </Pressable>
              ),
            )}
          </View>
          <StatusText
            style={[
              styles.collectionCount,
              { color: colors["ink-soft"], fontFamily: fontFamilies.display },
            ]}
          >
            {item.countLine ?? `${item.count} ${item.count === 1 ? "record" : "records"}`}
          </StatusText>
        </View>
      );
    }

    const rec = item.record!;
    const isDownloaded = rec.download_state === "verified";
    const isFav = favoriteSlugs.has(rec.slug);
    const isTextOnly = rec.file === null;
    const thumb = thumbnailUri(rec.thumb_url);
    const hit = item.hit ?? null;
    const hitPage = hit?.page_n ?? null;

    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Open record ${rec.title}, ${rec.agency || "archive record"}${hitPage ? `, at page ${hitPage}` : ""}${isFav ? ", favorite" : ""}`}
        onPress={() => {
          if (hit) void remember(trimmedQuery);
          navigateToRecord(rec.slug, hitPage);
        }}
        style={[
          styles.catalogRow,
          minTouchTargetStyle,
          {
            backgroundColor: colors.surface,
            borderBottomColor: colors.rule,
          },
        ]}
      >
        <View style={styles.rowWithThumb}>
        {thumb ? (
          <Image
            source={{ uri: thumb }}
            accessibilityIgnoresInvertColors
            accessible={false}
            resizeMode="cover"
            style={[
              styles.thumb,
              {
                width: layout.thumbWidth,
                height: layout.thumbHeight,
                borderColor: colors.rule,
                backgroundColor: colors["surface-sunk"],
              },
            ]}
          />
        ) : (
          <View
            accessible={false}
            style={[
              styles.thumb,
              styles.thumbBlank,
              {
                width: layout.thumbWidth,
                height: layout.thumbHeight,
                borderColor: colors.rule,
                backgroundColor: colors["surface-sunk"],
              },
            ]}
          >
            <Text style={[styles.thumbBlankText, { color: colors["ink-soft"], fontFamily: fontFamilies.display }]}>
              {isTextOnly ? "TEXT" : "FILE"}
            </Text>
          </View>
        )}
        <View style={styles.rowText}>
        <View style={styles.catalogRowHeader}>
          <Text
            style={[
              styles.recordTitle,
              { color: colors.ink, fontFamily: fontFamilies.body },
            ]}
          >
            {rec.title}
          </Text>
        </View>

        <Text
          style={[
            styles.recordMeta,
            { color: colors["ink-soft"], fontFamily: fontFamilies.display },
          ]}
        >
          {[rec.agency, rec.date].filter(Boolean).join(" • ")}
        </Text>

        {hit && hit.snippet ? (
          <HighlightedSnippet
            snippet={hit.snippet.replace(/\s+/g, " ")}
            numberOfLines={3}
            style={[styles.recordSummary, { color: colors["ink-soft"], fontFamily: fontFamilies.body }]}
          />
        ) : summaryPreview(rec.summary) ? (
          <Text
            numberOfLines={2}
            style={[
              styles.recordSummary,
              { color: colors["ink-soft"], fontFamily: fontFamilies.body },
            ]}
          >
            {summaryPreview(rec.summary)}
          </Text>
        ) : null}
        {hitPage ? (
          <Text style={[styles.recordMeta, { color: colors.ink, fontFamily: fontFamilies.display }]}>
            Found on page {hitPage}
          </Text>
        ) : null}

        <View style={styles.rowBadges}>
          {rec.badge ? (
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
                {rec.badge}
              </Text>
            </View>
          ) : null}

          {isTextOnly ? (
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
                Text-only record
              </Text>
            </View>
          ) : null}

          <Pressable
            focusable
            accessibilityRole="button"
            accessibilityLabel={
              isFav ? `Remove ${rec.title} from Favorites` : `Add ${rec.title} to Favorites`
            }
            accessibilityState={{ selected: isFav }}
            onPress={() => {
              void getAppDb()
                .then((db) => toggleFavorite(db, rec.slug))
                .then((next) => {
                  setFavoriteSlugs((prev) => {
                    const copy = new Set(prev);
                    if (next) copy.add(rec.slug);
                    else copy.delete(rec.slug);
                    return copy;
                  });
                })
                .catch(() => {});
            }}
            style={(state) => {
              const { hovered, focused } = state as { hovered?: boolean; focused?: boolean };
              return [
                styles.pill,
                minTouchTargetStyle,
                {
                  justifyContent: "center",
                  alignItems: "center",
                  borderColor: focused ? colors.ink : isFav ? starColor : colors.rule,
                  backgroundColor: hovered ? colors["surface-sunk"] : colors.surface,
                  borderRadius: radii.radiusPill,
                },
              ];
            }}
          >
            {renderNavIcon(
              isFav ? "star" : "star-outline",
              isFav ? starColor : colors["ink-soft"],
              18,
            )}
          </Pressable>

          {isDownloaded ? (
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
                Verified offline
              </Text>
            </View>
          ) : null}
        </View>
        </View>
        </View>
      </Pressable>
    );
  };

  const renderCollectionCard = ({ item }: { item: CollectionSummary }) => (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Open collection ${item.title}, ${item.count} ${item.count === 1 ? "record" : "records"}`}
      onPress={() => {
        setSelectedCollection(item.group);
        setShowAllRecords(false);
      }}
      style={[
        styles.collectionCard,
        minTouchTargetStyle,
        {
          flex: layout.columns > 1 ? 1 : undefined,
          backgroundColor: colors.surface,
          borderColor: colors.rule,
          borderRadius: radii.radius,
        },
      ]}
    >
      <View style={styles.rowWithThumb}>
        {item.sampleThumbUrl ? (
          <Image
            source={{ uri: item.sampleThumbUrl }}
            accessibilityIgnoresInvertColors
            accessible={false}
            resizeMode="cover"
            style={[
              styles.thumb,
              {
                width: layout.thumbWidth,
                height: layout.thumbHeight,
                borderColor: colors.rule,
                backgroundColor: colors["surface-sunk"],
              },
            ]}
          />
        ) : null}
        <View style={styles.rowText}>
          <Text style={[styles.recordTitle, { color: colors.ink, fontFamily: fontFamilies.body }]}>
            {item.title}
          </Text>
          <Text style={[styles.recordMeta, { color: colors["ink-soft"], fontFamily: fontFamilies.display }]}>
            {item.count} {item.count === 1 ? "record" : "records"}
            {item.agencies.length > 0 ? ` • ${item.agencies[0]}` : ""}
          </Text>
          {item.blurb ? (
            <Text
              numberOfLines={2}
              style={[styles.recordSummary, { color: colors["ink-soft"], fontFamily: fontFamilies.body }]}
            >
              {item.blurb}
            </Text>
          ) : null}
        </View>
      </View>
    </Pressable>
  );

  return (
    <View style={[styles.screen, { backgroundColor: colors["page-bg"] }]}>
      <View
        style={[
          styles.controlsWrap,
          {
            borderBottomColor: colors.rule,
            maxWidth: layout.contentMaxWidth,
            width: "100%",
            alignSelf: "center",
          },
        ]}
      >
        <View style={styles.brandStrip}>
          {layout.isCompact ? <BrandMark height={24} /> : <View />}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`${menuOpen ? "Close menu" : "Menu"}: feeds, exports and sync`}
            accessibilityState={{ expanded: menuOpen }}
            onPress={() => setMenuOpen((v) => !v)}
            style={[
              styles.syncBtn,
              minTouchTargetStyle,
              {
                borderColor: colors.rule,
                backgroundColor: menuOpen ? colors["surface-sunk"] : colors.surface,
                borderRadius: radii.radius,
              },
            ]}
          >
            <Text style={[styles.syncText, { color: colors.ink, fontFamily: fontFamilies.display }]}>
              {menuOpen ? "Close menu" : "Menu"}
            </Text>
          </Pressable>
        </View>
        {menuOpen ? (
          <View style={styles.brandActions}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Feeds / Export"
              onPress={() => {
                setMenuOpen(false);
                setFeedsVisible(true);
              }}
              style={[
                styles.syncBtn,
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
                  styles.syncText,
                  { color: colors.ink, fontFamily: fontFamilies.display },
                ]}
              >
                Feeds / Export
              </Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Sync catalog"
              onPress={() => {
                setMenuOpen(false);
                void handleSync();
              }}
              style={[
                styles.syncBtn,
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
                  styles.syncText,
                  { color: colors.ink, fontFamily: fontFamilies.display },
                ]}
              >
                Sync catalog
              </Text>
            </Pressable>
          </View>
        ) : null}

        <TextInput
          value={query}
          onChangeText={setQuery}
          onFocus={() => setSearchFocused(true)}
          // Wait a moment so a tap on a suggestion lands before the list closes.
          onBlur={() => setTimeout(() => setSearchFocused(false), 150)}
          onSubmitEditing={() => {
            setSearchFocused(false);
            void remember(query);
          }}
          placeholder="Search the library"
          placeholderTextColor={colors["ink-soft"]}
          accessibilityLabel="Search the library by title, agency, summary or text"
          autoCorrect={false}
          autoCapitalize="none"
          clearButtonMode="while-editing"
          returnKeyType="search"
          style={[
            styles.searchInput,
            minTouchTargetStyle,
            {
              color: colors.ink,
              borderColor: colors.rule,
              backgroundColor: colors.surface,
              borderRadius: radii.radius,
              fontFamily: fontFamilies.body,
            },
          ]}
        />
        {suggestionGroups.length > 0 ? (
          <View
            testID="library-suggestions"
            style={[
              styles.suggestPanel,
              { backgroundColor: colors.surface, borderColor: colors.rule, borderRadius: radii.radius },
            ]}
          >
            {suggestionGroups.map((g) => (
              <View key={g.label} accessibilityRole="list">
                <View style={styles.suggestHeadRow}>
                  <Text
                    accessibilityRole="header"
                    style={[styles.suggestHead, { color: colors["ink-soft"], fontFamily: fontFamilies.display }]}
                  >
                    {g.label}
                  </Text>
                  {g.label === "Recent searches" ? (
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel="Clear recent searches"
                      onPress={() => {
                        void getAppDb().then(async (db) => {
                          await clearRecentSearches(db);
                          setRecentSearches([]);
                        });
                      }}
                      style={[styles.suggestClear, minTouchTargetStyle]}
                    >
                      <Text style={[styles.suggestNote, { color: colors.ink, fontFamily: fontFamilies.display }]}>
                        Clear
                      </Text>
                    </Pressable>
                  ) : null}
                </View>
                {g.items.map((s) => {
                  const what =
                    s.kind === "record"
                      ? "Open record"
                      : s.kind === "query"
                        ? "Search again for"
                        : s.filter === "agency"
                          ? "Show only agency"
                          : s.filter === "collection"
                            ? "Show only collection"
                            : "Show only record type";
                  return (
                    <Pressable
                      key={`${g.label}-${s.value}`}
                      accessibilityRole="button"
                      accessibilityLabel={`${what} ${s.label}${typeof s.count === "number" ? `, ${s.count} ${s.count === 1 ? "record" : "records"}` : ""}`}
                      onPress={() => chooseSuggestion(s)}
                      style={[styles.suggestRow, minTouchTargetStyle, { borderTopColor: colors.rule }]}
                    >
                      <Text
                        numberOfLines={2}
                        style={[styles.suggestText, { color: colors.ink, fontFamily: fontFamilies.body }]}
                      >
                        {s.label}
                        {typeof s.count === "number" ? (
                          <Text style={{ color: colors["ink-soft"] }}>{` (${s.count})`}</Text>
                        ) : null}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            ))}
          </View>
        ) : null}
        <View style={styles.topControlsRow}>
          <View style={styles.offlineChips}>
            {(
              [
                { key: "all" as const, label: "All" },
                { key: "downloaded" as const, label: "Downloaded" },
                { key: "favorites" as const, label: "Favorites" },
              ] as const
            ).map((chip) => {
              const active = offlineFilter === chip.key;
              return (
                <Pressable
                  key={chip.key}
                  accessibilityRole="button"
                  accessibilityLabel={`Filter records: ${chip.label}`}
                  accessibilityState={{ selected: active }}
                  onPress={() => setOfflineFilter(chip.key)}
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

          {!isHubMode ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="All collections"
              onPress={() => {
                setSelectedCollection(null);
                setShowAllRecords(false);
                setOfflineFilter("all");
                setSelectedAgency("ALL");
                setSelectedType(null);
                setQuery("");
              }}
              style={[
                styles.syncBtn,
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
                  styles.syncText,
                  { color: colors.ink, fontFamily: fontFamilies.display },
                ]}
              >
                All collections
              </Text>
            </Pressable>
          ) : null}
        </View>

        {!isHubMode ? (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.agencyStrip}
        >
          {[{ agency: "ALL", count: poolRecords.length }, ...agencies].map(({ agency, count }) => {
            const active = selectedAgency === agency;
            const label = `${agency === "ALL" ? "All agencies" : agency} (${count})`;
            return (
              <Pressable
                key={agency}
                accessibilityRole="button"
                accessibilityLabel={`Agency filter: ${label}`}
                accessibilityState={{ selected: active }}
                onPress={() => setSelectedAgency(agency)}
                style={[
                  styles.agencyChip,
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
                    styles.agencyText,
                    active ? activeButtonStyle.text : { color: colors.ink },
                    { fontFamily: fontFamilies.display },
                  ]}
                  numberOfLines={1}
                >
                  {label}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>
        ) : null}

        {!isHubMode ? (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.agencyStrip}
        >
          {LIBRARY_SORT_OPTIONS.map((o) => {
            // While searching, the default lists results best match first.
            const opt = o.key === "default" && searching ? { ...o, label: "Best match" } : o;
            const active = sort === opt.key;
            return (
              <Pressable
                key={opt.key}
                accessibilityRole="button"
                accessibilityLabel={`Sort: ${opt.label}`}
                accessibilityState={{ selected: active }}
                onPress={() => setSort(opt.key)}
                style={[
                  styles.agencyChip,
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
                    styles.agencyText,
                    active ? activeButtonStyle.text : { color: colors.ink },
                    { fontFamily: fontFamilies.display },
                  ]}
                  numberOfLines={1}
                >
                  {opt.label}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>
        ) : null}

        {selectedType !== null ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Record type: ${selectedType}. Tap to show every type`}
            onPress={() => setSelectedType(null)}
            style={[
              styles.agencyChip,
              styles.typeChip,
              minTouchTargetStyle,
              activeButtonStyle.container,
              { borderRadius: radii.radiusPill },
            ]}
          >
            <Text style={[styles.agencyText, activeButtonStyle.text, { fontFamily: fontFamilies.display }]}>
              {`Record type: ${selectedType}  \u00d7`}
            </Text>
          </Pressable>
        ) : null}

        {syncError ? (
          <GapBanner
            kind="unavailable"
            subject="Catalog sync"
            reason={syncError}
            onClose={() => setSyncError(null)}
          />
        ) : null}
      </View>

      {loading && records.length === 0 ? (
        <View style={styles.center}>
          <ActivityIndicator color={colors.ink} />
        </View>
      ) : isHubMode ? (
        <FlatList
          key={`collections-${layout.columns}`}
          data={collectionSummaries}
          numColumns={layout.columns}
          keyExtractor={(item) => item.group}
          renderItem={renderCollectionCard}
          initialNumToRender={12}
          maxToRenderPerBatch={10}
          windowSize={7}
          refreshing={refreshing}
          onRefresh={() => {
            void handleSync();
          }}
          columnWrapperStyle={layout.columns > 1 ? styles.collectionGridRow : undefined}
          contentContainerStyle={[
            styles.hubListContent,
            {
              maxWidth: layout.contentMaxWidth,
              width: "100%",
              alignSelf: "center",
            },
          ]}
          ListHeaderComponent={
            <View>
              {briefingNotice.closedWith !== undefined &&
              (briefingNotice.closedWith === null || briefingHasNews(briefingNotice.closedWith, briefingData)) &&
              (briefingData.upcomingMeetingsCount > 0 ||
                briefingData.watchedAlerts.length > 0 ||
                briefingData.pendingFoiaCount > 0) ? (
                <View style={{ marginBottom: 14 }}>
                  <CivicBriefingCard
                    placeLabel={briefingData.placeLabel}
                    upcomingMeetingsCount={briefingData.upcomingMeetingsCount}
                    nextMeeting={briefingData.nextMeeting}
                    watchedAlerts={briefingData.watchedAlerts}
                    pendingFoiaCount={briefingData.pendingFoiaCount}
                    onOpenMeetings={() => openRoute("/(tabs)/meetings")}
                    onOpenSearch={(q) => openRoute(`/(tabs)/search?q=${encodeURIComponent(q)}`)}
                    onOpenRequests={() => openRoute("/(tabs)/dossiers")}
                    onDismiss={() => briefingNotice.hide(briefingSnapshot(briefingData))}
                  />
                </View>
              ) : null}
              {shouldShowRecentlyAdded({
                count: recentlyAdded.length,
                offlineFilter,
                selectedAgency,
                query,
              }) ? (
                <View
                  style={[
                    styles.recentSection,
                    { borderBottomColor: colors.rule },
                  ]}
                >
                  <Text
                    accessibilityRole="header"
                    style={[
                      styles.recentHeading,
                      headingBoost,
                      { color: colors.ink, fontFamily: fontFamilies.display },
                    ]}
                  >
                    Recently Added
                  </Text>
                  <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    contentContainerStyle={styles.recentStrip}
                  >
                    {recentlyAdded.map((rec) => {
                      const thumb = thumbnailUri(rec.thumb_url);
                      return (
                        <Pressable
                          key={rec.slug}
                          accessibilityRole="button"
                          accessibilityLabel={`Open recently added record ${rec.title}`}
                          onPress={() => navigateToRecord(rec.slug)}
                          style={[
                            styles.recentCard,
                            minTouchTargetStyle,
                            {
                              width: layout.isWide ? 280 : layout.isMedium ? 250 : 220,
                              backgroundColor: colors.surface,
                              borderColor: colors.rule,
                              borderRadius: radii.radius,
                            },
                          ]}
                        >
                          <View style={styles.rowWithThumb}>
                            {thumb ? (
                              <Image
                                source={{ uri: thumb }}
                                accessibilityIgnoresInvertColors
                                accessible={false}
                                resizeMode="cover"
                                style={[
                                  styles.recentThumb,
                                  {
                                    borderColor: colors.rule,
                                    backgroundColor: colors["surface-sunk"],
                                  },
                                ]}
                              />
                            ) : null}
                            <View style={styles.rowText}>
                              <Text
                                numberOfLines={2}
                                style={[
                                  styles.recentTitle,
                                  { color: colors.ink, fontFamily: fontFamilies.body },
                                ]}
                              >
                                {rec.title}
                              </Text>
                              <Text
                                numberOfLines={1}
                                style={[
                                  styles.recentMeta,
                                  { color: colors["ink-soft"], fontFamily: fontFamilies.display },
                                ]}
                              >
                                {rec.agency || rec.added}
                              </Text>
                            </View>
                          </View>
                        </Pressable>
                      );
                    })}
                  </ScrollView>
                </View>
              ) : null}

              {shouldShowRecentlyAdded({
                count: powerMaps.length,
                offlineFilter,
                selectedAgency,
                query,
              }) ? (
                <View style={[styles.recentSection, { borderBottomColor: colors.rule }]}>
                  <Text
                    accessibilityRole="header"
                    style={[styles.recentHeading, headingBoost, { color: colors.ink, fontFamily: fontFamilies.display }]}
                  >
                    Power Maps
                  </Text>
                  <Text style={[styles.recentMeta, styles.powerMapIntro, { color: colors["ink-soft"], fontFamily: fontFamilies.body }]}>
                    Who is connected to whom, with a quoted record for every connection.
                  </Text>
                  {powerMaps.map((pm) => (
                    <Pressable
                      key={pm.slug}
                      accessibilityRole="button"
                      accessibilityLabel={`Open power map ${pm.title}, ${pm.actors.length} parties, ${pm.edges.length} connections`}
                      onPress={() => navigateToPowerMap(pm.slug)}
                      style={[
                        styles.recentCard,
                        styles.powerMapCard,
                        minTouchTargetStyle,
                        {
                          backgroundColor: colors.surface,
                          borderColor: colors.rule,
                          borderRadius: radii.radius,
                        },
                      ]}
                    >
                      <Text style={[styles.recentTitle, { color: colors.ink, fontFamily: fontFamilies.body }]}>
                        {pm.title}
                      </Text>
                      <Text
                        numberOfLines={2}
                        style={[styles.recentMeta, { color: colors["ink-soft"], fontFamily: fontFamilies.body }]}
                      >
                        {pm.description}
                      </Text>
                      <Text style={[styles.recentMeta, { color: colors["ink-soft"], fontFamily: fontFamilies.display }]}>
                        {pm.actors.length} parties, {pm.edges.length} connections
                      </Text>
                    </Pressable>
                  ))}
                </View>
              ) : null}

              <View style={styles.collectionsHeadingRow}>
                <Text
                  accessibilityRole="header"
                  style={[styles.recentHeading, headingBoost, { color: colors.ink, fontFamily: fontFamilies.display }]}
                >
                  Collections ({collectionSummaries.length})
                </Text>
              </View>
            </View>
          }
          ListFooterComponent={
            <View style={styles.hubFooter}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Browse all records (${records.length})`}
                onPress={() => setShowAllRecords(true)}
                style={[
                  styles.browseAllBtn,
                  minTouchTargetStyle,
                  {
                    backgroundColor: colors.surface,
                    borderColor: colors.rule,
                    borderRadius: radii.radius,
                  },
                ]}
              >
                <Text style={[styles.syncText, { color: colors.ink, fontFamily: fontFamilies.display }]}>
                  Browse all records ({records.length})
                </Text>
              </Pressable>
              <WebsiteLink label="Visit glassgovernment.org" />
            </View>
          }
          ListEmptyComponent={
            <View style={styles.emptyWrap}>
              <GapBanner
                kind="none_listed"
                subject="Collections"
                reason="Pull down to load them, or open Menu and choose Sync catalog."
              />
            </View>
          }
        />
      ) : (
        <FlatList
          ref={listRef}
          data={catalogRows}
          keyboardShouldPersistTaps="handled"
          keyExtractor={(item) => item.key}
          initialNumToRender={12}
          maxToRenderPerBatch={10}
          windowSize={7}
          ListFooterComponent={
            shownCount < listTotal ? (
              <View style={styles.hubFooter}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Show more ${searching ? "results" : "records"} (${listTotal - shownCount} left)`}
                  onPress={() => setShownCount((n) => n + RESULTS_PAGE)}
                  style={[
                    styles.browseAllBtn,
                    minTouchTargetStyle,
                    { backgroundColor: colors.surface, borderColor: colors.rule, borderRadius: radii.radius },
                  ]}
                >
                  <Text style={[styles.syncText, { color: colors.ink, fontFamily: fontFamilies.display }]}>
                    {`Show more ${searching ? "results" : "records"} (${listTotal - shownCount} left)`}
                  </Text>
                </Pressable>
              </View>
            ) : undefined
          }
          renderItem={renderCatalogItem}
          extraData={favoriteSlugs}
          refreshing={refreshing}
          onRefresh={() => {
            void handleSync();
          }}
          contentContainerStyle={{
            maxWidth: layout.contentMaxWidth,
            width: "100%",
            alignSelf: "center",
          }}
          ListEmptyComponent={
            <View style={styles.emptyWrap}>
              <GapBanner
                kind="none_listed"
                subject="Records"
                reason={
                  searching
                    ? hitsFor === trimmedQuery
                      ? `No records match "${trimmedQuery}"${isHubMode || (offlineFilter === "all" && selectedAgency === "ALL" && selectedCollection === null && selectedType === null) ? "" : " with these filters"}. Try fewer words or another spelling${selectedAgency !== "ALL" || selectedCollection !== null || selectedType !== null || offlineFilter !== "all" ? ", or clear a filter" : ""}.`
                      : "Searching…"
                    : offlineFilter === "downloaded"
                    ? "No records have been downloaded for offline viewing yet."
                    : offlineFilter === "favorites"
                      ? "No favorites yet. Open a record and tap Favorite to keep it here."
                      : "No records match the selected filters."
                }
              />
            </View>
          }
        />
      )}

      <FeedsAndExportsSheet
        visible={feedsVisible}
        onClose={() => setFeedsVisible(false)}
        exportActions={exportActions}
      />
    </View>
  );
}

const baseStyles = StyleSheet.create({
  screen: {
    flex: 1,
  },
  controlsWrap: {
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderBottomWidth: 1,
    gap: 8,
  },
  topControlsRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  brandStrip: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    flexWrap: "wrap",
    gap: 8,
  },
  brandActions: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
  },
  collectionsHeadingRow: {
    paddingTop: 12,
    paddingBottom: 6,
  },
  collectionGridRow: {
    gap: 10,
  },
  hubListContent: {
    paddingBottom: 24,
    gap: 10,
  },
  collectionCard: {
    borderWidth: 1,
    padding: 12,
    marginHorizontal: 14,
    gap: 8,
  },
  recentThumb: {
    width: 44,
    height: 56,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 3,
  },
  hubFooter: {
    paddingHorizontal: 14,
    paddingTop: 10,
    gap: 10,
  },
  browseAllBtn: {
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 10,
    alignItems: "center",
    justifyContent: "center",
  },
  offlineChips: {
    flexDirection: "row",
    gap: 8,
  },
  filterChip: {
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 8,
    justifyContent: "center",
    alignItems: "center",
  },
  filterText: {
    fontSize: 13,
    fontWeight: "700",
  },
  syncBtn: {
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 8,
    justifyContent: "center",
    alignItems: "center",
  },
  syncText: {
    fontSize: 13,
    fontWeight: "700",
  },
  agencyStrip: {
    gap: 8,
    paddingVertical: 2,
  },
  agencyChip: {
    maxWidth: 280,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 8,
    justifyContent: "center",
    alignItems: "center",
  },
  agencyText: {
    fontSize: 12,
    fontWeight: "600",
  },
  recentSection: {
    paddingVertical: 12,
    borderBottomWidth: 1,
    gap: 8,
  },
  recentHeading: {
    paddingHorizontal: 14,
    fontSize: 14,
    fontWeight: "700",
    textTransform: "uppercase",
    letterSpacing: 0.6,
  },
  recentStrip: {
    paddingHorizontal: 14,
    gap: 10,
  },
  recentCard: {
    width: 220,
    borderWidth: 1,
    padding: 12,
    gap: 6,
    justifyContent: "space-between",
  },
  powerMapIntro: { paddingHorizontal: 14 },
  powerMapCard: { width: "auto", marginHorizontal: 14 },
  recentTitle: {
    fontSize: 14,
    fontWeight: "700",
    lineHeight: 19,
  },
  recentMeta: {
    fontSize: 12,
  },
  headerTextCol: {
    flex: 1,
    flexShrink: 1,
    gap: 4,
  },
  searchNote: {
    fontSize: 13,
    lineHeight: 18,
  },
  fixBtn: {
    alignSelf: "flex-start",
    justifyContent: "center",
    borderWidth: 1,
    paddingHorizontal: 12,
  },
  suggestPanel: {
    borderWidth: 1,
    paddingVertical: 4,
  },
  suggestHeadRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 12,
    paddingTop: 8,
  },
  suggestHead: {
    fontSize: 12,
    fontWeight: "700",
    textTransform: "uppercase",
    letterSpacing: 0.5,
  },
  suggestClear: {
    justifyContent: "center",
    alignItems: "center",
    paddingHorizontal: 8,
  },
  suggestNote: {
    fontSize: 13,
    fontWeight: "600",
    textDecorationLine: "underline",
  },
  suggestRow: {
    justifyContent: "center",
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  suggestText: {
    fontSize: 15,
    lineHeight: 20,
  },
  typeChip: {
    alignSelf: "flex-start",
  },
  collectionHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderBottomWidth: 1,
  },
  collectionTitle: {
    flex: 1,
    flexShrink: 1,
    fontSize: 14,
    fontWeight: "700",
    textTransform: "uppercase",
    letterSpacing: 0.5,
  },
  collectionCount: {
    flexShrink: 0,
    fontSize: 12,
  },
  catalogRow: {
    paddingHorizontal: 14,
    paddingVertical: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
    gap: 6,
  },
  catalogRowHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-start",
  },
  recordTitle: {
    fontSize: 16,
    fontWeight: "700",
    lineHeight: 22,
  },
  recordMeta: {
    fontSize: 13,
  },
  recordSummary: {
    fontSize: 14,
    lineHeight: 20,
  },
  searchInput: {
    borderWidth: 1,
    paddingHorizontal: 12,
    fontSize: 16,
    marginBottom: 8,
  },
  rowWithThumb: {
    flexDirection: "row",
    gap: 12,
    alignItems: "flex-start",
  },
  rowText: {
    flex: 1,
    minWidth: 0,
  },
  thumb: {
    width: 56,
    height: 72,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 3,
  },
  thumbBlank: {
    justifyContent: "center",
    alignItems: "center",
  },
  thumbBlankText: {
    fontSize: 10,
    fontWeight: "700",
    letterSpacing: 0.5,
  },
  rowBadges: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 6,
    marginTop: 2,
  },
  pill: {
    borderWidth: 1,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  pillText: {
    fontSize: 11,
    fontWeight: "600",
  },
  center: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
  },
  emptyWrap: {
    padding: 14,
  },
});
