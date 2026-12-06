import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  Image,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import {
  matchesLibraryQuery,
  shouldShowRecentlyAdded,
  summaryPreview,
  thumbnailUri,
} from "../../../src/data/libraryView";
import { GapBanner } from "../../../src/components/GapBanner";
import { getAppDb } from "../../../src/data/db";
import { listRecords, syncReadingRoom } from "../../../src/data/roomSync";
import { useFocusEffectSafe } from "../../../src/reader/nav";
import { minTouchTargetStyle, useTheme, useScaledStyles } from "../../../src/theme/ThemeContext";
import type { StoredRecord } from "../../../src/types/contracts";

type OfflineFilter = "all" | "downloaded";

interface CollectionSectionItem {
  type: "header" | "record";
  key: string;
  group?: string;
  count?: number;
  record?: StoredRecord;
}

function navigateToRecord(slug: string) {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { router } = require("expo-router") as {
      router?: { push: (path: string) => void };
    };
    router?.push(`/record/${encodeURIComponent(slug)}`);
  } catch {
    // No-op outside router runtime
  }
}

export default function LibraryScreen() {
  const styles = useScaledStyles(baseStyles);
  const { colors, status, radii, fontFamilies, activeButtonStyle } = useTheme();
  const [records, setRecords] = useState<StoredRecord[]>([]);
  const [offlineFilter, setOfflineFilter] = useState<OfflineFilter>("all");
  const [selectedAgency, setSelectedAgency] = useState<string>("ALL");
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [syncError, setSyncError] = useState<string | null>(null);

  const loadLocal = useCallback(async () => {
    const db = await getAppDb();
    const rows = await listRecords(db);
    setRecords(Array.isArray(rows) ? rows : []);
  }, []);

  const handleSync = useCallback(async () => {
    setRefreshing(true);
    setSyncError(null);
    try {
      const db = await getAppDb();
      await syncReadingRoom(db);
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
        const rows = await listRecords(db);
        const list = Array.isArray(rows) ? rows : [];
        setRecords(list);
        if (list.length === 0) void handleSync();
      })();
    }, [handleSync]),
  );

  const agencies = useMemo(() => {
    const set = new Set<string>();
    for (const r of records) {
      if (r.agency && r.agency.trim()) {
        set.add(r.agency.trim());
      }
    }
    return ["ALL", ...Array.from(set).sort((a, b) => a.localeCompare(b))];
  }, [records]);

  const recentlyAdded = useMemo(() => {
    return [...records]
      .filter((r) => Boolean(r.added))
      .sort((a, b) => b.added.localeCompare(a.added))
      .slice(0, 6);
  }, [records]);

  const filteredRecords = useMemo(() => {
    return records.filter((r) => {
      if (offlineFilter === "downloaded" && r.download_state !== "verified") {
        return false;
      }
      if (selectedAgency !== "ALL" && r.agency.trim() !== selectedAgency) {
        return false;
      }
      return matchesLibraryQuery(r, query);
    });
  }, [records, offlineFilter, selectedAgency, query]);

  const catalogRows = useMemo<CollectionSectionItem[]>(() => {
    const byGroup = new Map<string, StoredRecord[]>();
    for (const rec of filteredRecords) {
      const groupName = rec.group?.trim() || "General Collection";
      const bucket = byGroup.get(groupName) ?? [];
      bucket.push(rec);
      byGroup.set(groupName, bucket);
    }

    const out: CollectionSectionItem[] = [];
    const groups = Array.from(byGroup.keys()).sort((a, b) => a.localeCompare(b));
    for (const group of groups) {
      const items = byGroup.get(group) ?? [];
      items.sort((a, b) => (a.sort_title || a.title).localeCompare(b.sort_title || b.title));
      out.push({
        type: "header",
        key: `hdr-${group}`,
        group,
        count: items.length,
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
  }, [filteredRecords]);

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
          <Text
            style={[
              styles.collectionTitle,
              { color: colors.ink, fontFamily: fontFamilies.display },
            ]}
          >
            {item.group}
          </Text>
          <Text
            style={[
              styles.collectionCount,
              { color: colors["ink-soft"], fontFamily: fontFamilies.mono },
            ]}
          >
            {item.count} {item.count === 1 ? "record" : "records"}
          </Text>
        </View>
      );
    }

    const rec = item.record!;
    const isDownloaded = rec.download_state === "verified";
    const isTextOnly = rec.file === null;
    const thumb = thumbnailUri(rec.thumb_url);

    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Open record ${rec.title}, ${rec.agency || "archive record"}`}
        onPress={() => navigateToRecord(rec.slug)}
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
            style={[styles.thumb, { borderColor: colors.rule, backgroundColor: colors["surface-sunk"] }]}
          />
        ) : (
          <View
            accessible={false}
            style={[styles.thumb, styles.thumbBlank, { borderColor: colors.rule, backgroundColor: colors["surface-sunk"] }]}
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

        {summaryPreview(rec.summary) ? (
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

  return (
    <View style={[styles.screen, { backgroundColor: colors["page-bg"] }]}>
      <View style={[styles.controlsWrap, { borderBottomColor: colors.rule }]}>
        <TextInput
          value={query}
          onChangeText={setQuery}
          placeholder="Search the library"
          placeholderTextColor={colors["ink-soft"]}
          accessibilityLabel="Search the library by title, agency or summary"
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
        <View style={styles.topControlsRow}>
          <View style={styles.offlineChips}>
            {(
              [
                { key: "all" as const, label: "All" },
                { key: "downloaded" as const, label: "Downloaded" },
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

          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Sync Reading Room catalog"
            onPress={() => {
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

        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.agencyStrip}
        >
          {agencies.map((agency) => {
            const active = selectedAgency === agency;
            const label = agency === "ALL" ? "All agencies" : agency;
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
                >
                  {label}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>

        {syncError ? (
          <GapBanner kind="unavailable" subject="Catalog sync" reason={syncError} />
        ) : null}
      </View>

      {loading && records.length === 0 ? (
        <View style={styles.center}>
          <ActivityIndicator color={colors.ink} />
        </View>
      ) : (
        <FlatList
          data={catalogRows}
          keyExtractor={(item) => item.key}
          renderItem={renderCatalogItem}
          refreshing={refreshing}
          onRefresh={() => {
            void handleSync();
          }}
          ListHeaderComponent={
            shouldShowRecentlyAdded({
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
                  style={[
                    styles.recentHeading,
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
                  {recentlyAdded.map((rec) => (
                    <Pressable
                      key={rec.slug}
                      accessibilityRole="button"
                      accessibilityLabel={`Open recently added record ${rec.title}`}
                      onPress={() => navigateToRecord(rec.slug)}
                      style={[
                        styles.recentCard,
                        minTouchTargetStyle,
                        {
                          backgroundColor: colors.surface,
                          borderColor: colors.rule,
                          borderRadius: radii.radius,
                        },
                      ]}
                    >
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
                    </Pressable>
                  ))}
                </ScrollView>
              </View>
            ) : undefined
          }
          ListEmptyComponent={
            <View style={styles.emptyWrap}>
              <GapBanner
                kind="none_listed"
                subject="Records"
                reason={
                  offlineFilter === "downloaded"
                    ? "No records have been downloaded for offline viewing yet."
                    : "No records match the selected filters."
                }
              />
            </View>
          }
        />
      )}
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
  recentTitle: {
    fontSize: 14,
    fontWeight: "700",
    lineHeight: 19,
  },
  recentMeta: {
    fontSize: 12,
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
