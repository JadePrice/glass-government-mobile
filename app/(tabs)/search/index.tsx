import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { GapBanner } from "../../../src/components/GapBanner";
import { HighlightedSnippet } from "../../../src/components/HighlightedSnippet";
import { getAppDb } from "../../../src/data/db";
import {
  clearRecentSearches,
  loadRecentSearches,
  rememberSearch,
} from "../../../src/data/librarySearch";
import { agencyParts } from "../../../src/data/libraryView";
import { syncMeetingsForSearch } from "../../../src/data/legisSync";
import { listRecords } from "../../../src/data/roomSync";
import { jurisdictionName, jurisdictionShortName } from "../../../src/data/jurisdictionName";
import {
  clearSavedSearchBadge,
  listSavedSearches,
  toggleSavedSearch,
  type SavedSearch,
} from "../../../src/data/savedSearches";
import { useKeyboardShortcut } from "../../../src/hooks/useKeyboardShortcut";
import { useFocusEffectSafe, useRouteParams } from "../../../src/reader/nav";
import { expandCivicQuery, searchAll } from "../../../src/search/fts";
import { spanishToEnglishQuery } from "../../../src/search/spanish";
import { minTouchTargetStyle, useTheme, useScaledStyles } from "../../../src/theme/ThemeContext";
import { useLayout } from "../../../src/theme/useLayout";
import type { SearchHit, StoredRecord } from "../../../src/types/contracts";

type SearchScope = "all" | "library" | "meetings";

export const COMMON_SEARCH_SUGGESTIONS = [
  "ALPR",
  "FOIA",
  "Body camera",
  "Flock",
  "Common Council",
  "MOU",
] as const;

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

export function agencyLabelFromSubtitle(subtitle: string): string {
  return subtitle.split(/[•·]/)[0]?.trim() ?? "";
}

/** Each agency a record hit is filed under (its agency text can join several with ";"). */
export function agenciesFromSubtitle(subtitle: string): string[] {
  return agencyParts(agencyLabelFromSubtitle(subtitle));
}

function navigateToHit(hit: SearchHit) {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { router } = require("expo-router") as {
      router?: { push: (path: string) => void };
    };
    if (!router) return;
    if (hit.kind === "record") {
      const pageSuffix = hit.page_n ? `?page=${hit.page_n}` : "";
      router.push(`/record/${encodeURIComponent(hit.key)}${pageSuffix}`);
    } else {
      const jur = hit.jurisdiction || "madison";
      router.push(`/meeting/${encodeURIComponent(jur)}/${encodeURIComponent(hit.key)}`);
    }
  } catch {
    // No-op outside router runtime
  }
}

export default function SearchScreen() {
  const styles = useScaledStyles(baseStyles);
  const { colors, radii, fontFamilies, activeButtonStyle, starColor } = useTheme();
  const layout = useLayout();
  const params = useRouteParams();
  const [query, setQuery] = useState("");
  const [scope, setScope] = useState<SearchScope>("all");
  const [selectedFilterPill, setSelectedFilterPill] = useState<string>("ALL");
  const [results, setResults] = useState<SearchHit[]>([]);
  const [expandedTerms, setExpandedTerms] = useState<string[]>([]);
  const [recentSearches, setRecentSearches] = useState<string[]>([]);
  const [savedSearches, setSavedSearches] = useState<SavedSearch[]>([]);
  const [recentlyAdded, setRecentlyAdded] = useState<StoredRecord[]>([]);
  const [busy, setBusy] = useState(false);
  const [searched, setSearched] = useState(false);
  // Goes up when meetings arrive, so a search already on screen runs again with them.
  const [meetingsVersion, setMeetingsVersion] = useState(0);

  const loadIdleSuggestions = useCallback(async () => {
    try {
      const db = await getAppDb();
      const [recent, rows, watched] = await Promise.all([
        loadRecentSearches(db).catch(() => [] as string[]),
        listRecords(db).catch(() => [] as StoredRecord[]),
        listSavedSearches(db).catch(() => [] as SavedSearch[]),
      ]);
      setRecentSearches(Array.isArray(recent) ? recent : []);
      setSavedSearches(Array.isArray(watched) ? watched : []);
      const sorted = [...(Array.isArray(rows) ? rows : [])]
        .filter((r) => Boolean(r.added || r.date))
        .sort((a, b) => (b.added || b.date).localeCompare(a.added || a.date))
        .slice(0, 6);
      setRecentlyAdded(sorted);
    } catch {
      // Non-fatal in isolated tests without DB
    }
  }, []);

  useEffect(() => {
    const qParam = params.q?.trim();
    if (qParam) {
      setQuery(qParam);
    }
  }, [params.q]);

  useEffect(() => {
    void loadIdleSuggestions();
  }, [loadIdleSuggestions]);

  useFocusEffectSafe(
    useCallback(() => {
      void loadIdleSuggestions();
      void getAppDb()
        .then((db) => syncMeetingsForSearch(db))
        .then((updated) => {
          if (updated) setMeetingsVersion((v) => v + 1);
        })
        .catch(() => {});
    }, [loadIdleSuggestions]),
  );

  useEffect(() => {
    const trimmed = query.trim();
    if (!trimmed) {
      setResults([]);
      setExpandedTerms([]);
      setSearched(false);
      return;
    }

    let cancelled = false;
    const timer = setTimeout(() => {
      void (async () => {
        setBusy(true);
        try {
          const expandedRaw = expandCivicQuery(trimmed);
          const expandedList = Array.isArray(expandedRaw)
            ? expandedRaw
            : typeof expandedRaw === "string"
              ? [expandedRaw]
              : [];
          if (!cancelled) {
            setExpandedTerms(
              expandedList.filter(
                (t) => typeof t === "string" && t.toLowerCase() !== trimmed.toLowerCase(),
              ),
            );
          }

          const db = await getAppDb();
          const hits = await searchAll(db, { query: trimmed, scope: "all" });
          if (!cancelled) {
            setResults(Array.isArray(hits) ? hits : []);
            setSearched(true);
            void rememberSearch(db, trimmed)
              .then((next) => {
                if (!cancelled) setRecentSearches(next);
              })
              .catch(() => {});
          }
        } catch {
          if (!cancelled) {
            setResults([]);
            setSearched(true);
          }
        } finally {
          if (!cancelled) setBusy(false);
        }
      })();
    }, 180);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [query, meetingsVersion]);

  const englishQuery = useMemo(() => spanishToEnglishQuery(query), [query]);

  const scopeFiltered = useMemo(() => {
    return results.filter((hit) => {
      if (scope === "library" && hit.kind !== "record") return false;
      if (scope === "meetings" && hit.kind !== "meeting") return false;
      return true;
    });
  }, [results, scope]);

  const filterPills = useMemo(() => {
    const pills = new Set<string>();
    for (const hit of scopeFiltered) {
      if (hit.kind === "meeting" && hit.jurisdiction) {
        pills.add(jurisdictionName(hit.jurisdiction));
      } else if (hit.kind === "record" && hit.subtitle) {
        for (const agency of agenciesFromSubtitle(hit.subtitle)) pills.add(agency);
      }
    }
    return ["ALL", ...Array.from(pills)];
  }, [scopeFiltered]);

  const finalHits = useMemo(() => {
    if (selectedFilterPill === "ALL") return scopeFiltered;
    return scopeFiltered.filter((hit) => {
      if (hit.kind === "meeting") {
        return Boolean(hit.jurisdiction) && jurisdictionName(hit.jurisdiction!) === selectedFilterPill;
      }
      return agenciesFromSubtitle(hit.subtitle).includes(selectedFilterPill);
    });
  }, [scopeFiltered, selectedFilterPill]);

  // A scope change can leave the chosen agency with no hits and its chip gone:
  // go back to all agencies rather than show an empty list with no way out.
  useEffect(() => {
    if (selectedFilterPill !== "ALL" && !filterPills.includes(selectedFilterPill)) {
      setSelectedFilterPill("ALL");
    }
  }, [filterPills, selectedFilterPill]);

  const orderedHits = useMemo(() => {
    const tight: SearchHit[] = [];
    const loose: SearchHit[] = [];
    for (const hit of finalHits) {
      if (hit.loose) {
        loose.push(hit);
      } else {
        tight.push(hit);
      }
    }
    return [...tight, ...loose];
  }, [finalHits]);

  const firstLooseIndex = useMemo(
    () => orderedHits.findIndex((hit) => Boolean(hit.loose)),
    [orderedHits],
  );
  const searchInputRef = useRef<{ focus?: () => void } | null>(null);
  useKeyboardShortcut({
    onFind: useCallback(() => {
      searchInputRef.current?.focus?.();
    }, []),
    onEscape: useCallback(() => {
      setQuery("");
      setSelectedFilterPill("ALL");
    }, []),
  });

  return (
    <View style={[styles.screen, { backgroundColor: colors["page-bg"] }]}>
      <View style={[styles.searchHeader, { borderBottomColor: colors.rule }]}>
        <View style={styles.inputRow}>
          <TextInput
            ref={searchInputRef as never}
            value={query}
            onChangeText={(text) => {
              setQuery(text);
              setSelectedFilterPill("ALL");
            }}
            placeholder="Search records, OCR pages, agendas…"
            placeholderTextColor={colors["ink-soft"]}
            returnKeyType="search"
            onSubmitEditing={() => {
              const trimmed = query.trim();
              if (!trimmed) return;
              void getAppDb()
                .then((db) => searchAll(db, { query: trimmed, scope: "all" }))
                .then((hits) => {
                  setResults(Array.isArray(hits) ? hits : []);
                  setSearched(true);
                })
                .catch(() => {});
            }}
            accessibilityLabel="Search records and meetings"
            style={[
              styles.searchInput,
              minTouchTargetStyle,
              {
                color: colors.ink,
                borderColor: colors.rule,
                backgroundColor: colors.surface,
                borderRadius: radii.radius,
                fontFamily: fontFamilies.display,
              },
            ]}
          />
          {query.length > 0 ? (
            <>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={
                  savedSearches.some((s) => s.query.toLowerCase() === query.trim().toLowerCase())
                    ? `Watching ${query.trim()}`
                    : `Watch search ${query.trim()}`
                }
                onPress={() => {
                  const q = query.trim();
                  if (!q) return;
                  void getAppDb()
                    .then((db) =>
                      toggleSavedSearch(db, q, scope).then(() => listSavedSearches(db)),
                    )
                    .then(setSavedSearches)
                    .catch(() => {});
                }}
                style={[
                  styles.clearBtn,
                  minTouchTargetStyle,
                  {
                    borderColor: savedSearches.some(
                      (s) => s.query.toLowerCase() === query.trim().toLowerCase(),
                    )
                      ? starColor
                      : colors.rule,
                    backgroundColor: colors.surface,
                    borderRadius: radii.radius,
                  },
                ]}
              >
                <Text
                  style={[
                    styles.clearText,
                    { color: colors.ink, fontFamily: fontFamilies.display },
                  ]}
                >
                  {savedSearches.some((s) => s.query.toLowerCase() === query.trim().toLowerCase())
                    ? "Watching"
                    : "Watch"}
                </Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Clear search"
                onPress={() => {
                  setQuery("");
                  setSelectedFilterPill("ALL");
                }}
                style={[
                  styles.clearBtn,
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
                    styles.clearText,
                    { color: colors.ink, fontFamily: fontFamilies.display },
                  ]}
                >
                  Clear
                </Text>
              </Pressable>
            </>
          ) : null}
        </View>

        <View style={styles.scopeRow}>
          {(
            [
              { key: "all" as const, label: "All" },
              { key: "library" as const, label: "Library" },
              { key: "meetings" as const, label: "Meetings" },
            ] as const
          ).map((chip) => {
            const active = scope === chip.key;
            return (
              <Pressable
                key={chip.key}
                accessibilityRole="button"
                accessibilityLabel={`Search scope: ${chip.label}`}
                accessibilityState={{ selected: active }}
                onPress={() => {
                  setScope(chip.key);
                  setSelectedFilterPill("ALL");
                }}
                style={[
                  styles.scopeChip,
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
                    styles.scopeText,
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

        {englishQuery ? (
          <Text
            style={[
              styles.synonymHint,
              { color: colors["ink-soft"], fontFamily: fontFamilies.display },
            ]}
          >
            Records are in English. Also searching for: {englishQuery}
          </Text>
        ) : null}

        {expandedTerms.length > 0 ? (
          <Text
            style={[
              styles.synonymHint,
              { color: colors["ink-soft"], fontFamily: fontFamilies.display },
            ]}
          >
            Also matching civic terms: {expandedTerms.slice(0, 5).join(", ")}
          </Text>
        ) : null}

        {filterPills.length > 1 ? (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.pillStrip}
          >
            {filterPills.map((pill) => {
              const active = selectedFilterPill === pill;
              const label = pill === "ALL" ? "All sources" : pill;
              return (
                <Pressable
                  key={pill}
                  accessibilityRole="button"
                  accessibilityLabel={`Filter search results: ${label}`}
                  accessibilityState={{ selected: active }}
                  onPress={() => setSelectedFilterPill(pill)}
                  style={[
                    styles.subPill,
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
                      styles.subPillText,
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
        ) : null}
      </View>

      {busy ? (
        <View style={styles.center}>
          <ActivityIndicator color={colors.ink} />
        </View>
      ) : !query.trim() ? (
        <ScrollView
          contentContainerStyle={[
            styles.idleContainer,
            { maxWidth: layout.contentMaxWidth, width: "100%", alignSelf: "center" },
          ]}
        >
          <View style={styles.promptBox}>
            <Text
              style={[
                styles.promptTitle,
                { color: colors.ink, fontFamily: fontFamilies.body },
              ]}
            >
              Offline Full-Text Search
            </Text>
            <Text
              style={[
                styles.promptBody,
                { color: colors["ink-soft"], fontFamily: fontFamilies.body },
              ]}
            >
              Search across synced Reading Room documents, OCR page text, and local meeting agendas. Civic acronyms such as ALPR, FOIA, and BWC expand automatically.
            </Text>
          </View>

          {savedSearches.length > 0 ? (
            <View style={styles.idleSection}>
              <Text
                accessibilityRole="header"
                style={[
                  styles.idleHeading,
                  { color: colors.ink, fontFamily: fontFamilies.display },
                ]}
              >
                Watched searches
              </Text>
              <View style={styles.suggestionChips}>
                {savedSearches.map((item) => (
                  <Pressable
                    key={`watch-${item.query}`}
                    accessibilityRole="button"
                    accessibilityLabel={`Run watched search ${item.query}${item.new_count > 0 ? `, ${item.new_count} new` : ""}`}
                    onPress={() => {
                      setQuery(item.query);
                      setScope(item.scope);
                      setSelectedFilterPill("ALL");
                      if (item.new_count > 0) {
                        void getAppDb()
                          .then((db) => clearSavedSearchBadge(db, item.query))
                          .then(() =>
                            setSavedSearches((prev) =>
                              prev.map((s) => (s.query === item.query ? { ...s, new_count: 0 } : s)),
                            ),
                          )
                          .catch(() => {});
                      }
                    }}
                    style={[
                      styles.suggestionChip,
                      minTouchTargetStyle,
                      {
                        backgroundColor: colors.surface,
                        borderColor: item.new_count > 0 ? colors.accent : colors.rule,
                        borderRadius: radii.radiusPill,
                      },
                    ]}
                  >
                    <Text
                      style={[
                        styles.suggestionChipText,
                        { color: colors.ink, fontFamily: fontFamilies.display },
                      ]}
                    >
                      {item.new_count > 0 ? `${item.query} (${item.new_count} new)` : item.query}
                    </Text>
                  </Pressable>
                ))}
              </View>
            </View>
          ) : null}

          {recentSearches.length > 0 ? (
            <View style={styles.idleSection}>
              <View style={styles.idleHeaderRow}>
                <Text
                  accessibilityRole="header"
                  style={[
                    styles.idleHeading,
                    { color: colors.ink, fontFamily: fontFamilies.display },
                  ]}
                >
                  Recent searches
                </Text>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Clear recent searches"
                  onPress={() => {
                    setRecentSearches([]);
                    void getAppDb()
                      .then((db) => clearRecentSearches(db))
                      .catch(() => {});
                  }}
                  style={[styles.clearRecentBtn, minTouchTargetStyle]}
                >
                  <Text
                    style={[
                      styles.clearRecentText,
                      { color: colors["ink-soft"], fontFamily: fontFamilies.display },
                    ]}
                  >
                    Clear
                  </Text>
                </Pressable>
              </View>
              <View style={styles.suggestionChips}>
                {recentSearches.map((term) => (
                  <Pressable
                    key={`recent-${term}`}
                    accessibilityRole="button"
                    accessibilityLabel={`Search again for ${term}`}
                    onPress={() => {
                      setQuery(term);
                      setSelectedFilterPill("ALL");
                    }}
                    style={[
                      styles.suggestionChip,
                      minTouchTargetStyle,
                      {
                        backgroundColor: colors.surface,
                        borderColor: colors.rule,
                        borderRadius: radii.radiusPill,
                      },
                    ]}
                  >
                    <Text
                      style={[
                        styles.suggestionChipText,
                        { color: colors.ink, fontFamily: fontFamilies.display },
                      ]}
                    >
                      {term}
                    </Text>
                  </Pressable>
                ))}
              </View>
            </View>
          ) : null}

          <View style={styles.idleSection}>
            <Text
              accessibilityRole="header"
              style={[
                styles.idleHeading,
                { color: colors.ink, fontFamily: fontFamilies.display },
              ]}
            >
              Common suggestions
            </Text>
            <View style={styles.suggestionChips}>
              {COMMON_SEARCH_SUGGESTIONS.map((term) => (
                <Pressable
                  key={`common-${term}`}
                  accessibilityRole="button"
                  accessibilityLabel={`Search for ${term}`}
                  onPress={() => {
                    setQuery(term);
                    setSelectedFilterPill("ALL");
                  }}
                  style={[
                    styles.suggestionChip,
                    minTouchTargetStyle,
                    {
                      backgroundColor: colors.surface,
                      borderColor: colors.rule,
                      borderRadius: radii.radiusPill,
                    },
                  ]}
                >
                  <Text
                    style={[
                      styles.suggestionChipText,
                      { color: colors.ink, fontFamily: fontFamilies.display },
                    ]}
                  >
                    {term}
                  </Text>
                </Pressable>
              ))}
            </View>
          </View>

          {recentlyAdded.length > 0 ? (
            <View style={styles.idleSection}>
              <Text
                accessibilityRole="header"
                style={[
                  styles.idleHeading,
                  { color: colors.ink, fontFamily: fontFamilies.display },
                ]}
              >
                Recently added
              </Text>
              <View style={styles.recentList}>
                {recentlyAdded.map((rec) => (
                  <Pressable
                    key={rec.slug}
                    accessibilityRole="button"
                    accessibilityLabel={`Open recently added record ${rec.title}`}
                    onPress={() => navigateToRecord(rec.slug)}
                    style={[
                      styles.hitRow,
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
                        styles.hitTitle,
                        { color: colors.ink, fontFamily: fontFamilies.body },
                      ]}
                    >
                      {rec.title}
                    </Text>
                    <Text
                      style={[
                        styles.hitSubtitle,
                        { color: colors["ink-soft"], fontFamily: fontFamilies.display },
                      ]}
                    >
                      {[rec.agency, rec.added || rec.date].filter(Boolean).join(" · ")}
                    </Text>
                  </Pressable>
                ))}
              </View>
            </View>
          ) : null}
        </ScrollView>
      ) : (
        <FlatList
          key={`search-cols-${layout.columns}`}
          numColumns={layout.columns}
          columnWrapperStyle={layout.columns > 1 ? styles.columnRow : undefined}
          data={orderedHits}
          initialNumToRender={12}
          maxToRenderPerBatch={10}
          windowSize={7}
          keyExtractor={(item, idx) =>
            `${item.kind}-${item.key}-${item.page_n ?? "0"}-${idx}`
          }
          contentContainerStyle={[
            styles.resultsList,
            { maxWidth: layout.contentMaxWidth, width: "100%", alignSelf: "center" },
          ]}
          renderItem={({ item, index }) => (
            <View style={[styles.hitGroup, layout.columns > 1 && styles.hitGroupGrid]}>
              {index === firstLooseIndex ? (
                <Text
                  accessibilityRole="header"
                  testID="search-loose-header"
                  style={[
                    styles.looseHeader,
                    { color: colors["ink-soft"], fontFamily: fontFamilies.display },
                  ]}
                >
                  Mentions both words, far apart
                </Text>
              ) : null}
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Open ${item.kind}: ${item.title}`}
                onPress={() => navigateToHit(item)}
                style={[
                  styles.hitRow,
                  minTouchTargetStyle,
                  {
                    backgroundColor: colors.surface,
                    borderColor: colors.rule,
                    borderRadius: radii.radius,
                  },
                ]}
              >
                <View style={styles.hitTop}>
                  <View
                    style={[
                      styles.kindTag,
                      {
                        borderColor: colors.rule,
                        backgroundColor: colors["surface-sunk"],
                        borderRadius: radii.radiusPill,
                      },
                    ]}
                  >
                    <Text
                      style={[
                        styles.kindText,
                        { color: colors["ink-soft"], fontFamily: fontFamilies.display },
                      ]}
                    >
                      {item.kind === "record"
                        ? item.page_n
                          ? `Record • p. ${item.page_n}`
                          : "Record"
                        : `Meeting • ${jurisdictionShortName(item.jurisdiction ?? "")}`}
                    </Text>
                  </View>
                </View>
                <Text
                  style={[
                    styles.hitTitle,
                    { color: colors.ink, fontFamily: fontFamilies.body },
                  ]}
                >
                  {item.title}
                </Text>
                {item.subtitle ? (
                  <Text
                    style={[
                      styles.hitSubtitle,
                      { color: colors["ink-soft"], fontFamily: fontFamilies.display },
                    ]}
                  >
                    {item.subtitle}
                  </Text>
                ) : null}
                <HighlightedSnippet
                  snippet={item.snippet}
                  numberOfLines={3}
                  style={[
                    styles.hitSnippet,
                    { color: colors["ink-soft"], fontFamily: fontFamilies.body },
                  ]}
                />
              </Pressable>
            </View>
          )}
          ListEmptyComponent={
            searched ? (
              <GapBanner
                kind="none_listed"
                subject="Search results"
                reason={`No offline records or meetings matched "${query.trim()}".`}
              />
            ) : undefined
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
  searchHeader: {
    padding: 14,
    borderBottomWidth: 1,
    gap: 8,
  },
  inputRow: {
    flexDirection: "row",
    gap: 8,
    alignItems: "center",
  },
  searchInput: {
    flex: 1,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 15,
  },
  clearBtn: {
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 10,
    justifyContent: "center",
    alignItems: "center",
  },
  clearText: {
    fontSize: 13,
    fontWeight: "700",
  },
  scopeRow: {
    flexDirection: "row",
    gap: 8,
  },
  scopeChip: {
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 8,
    justifyContent: "center",
    alignItems: "center",
  },
  scopeText: {
    fontSize: 13,
    fontWeight: "700",
  },
  synonymHint: {
    fontSize: 12,
    lineHeight: 17,
  },
  pillStrip: {
    gap: 8,
    paddingVertical: 2,
  },
  subPill: {
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 8,
    justifyContent: "center",
    alignItems: "center",
  },
  subPillText: {
    fontSize: 12,
    fontWeight: "600",
  },
  center: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
  },
  idleContainer: {
    padding: 14,
    gap: 18,
  },
  promptBox: {
    paddingHorizontal: 6,
    paddingTop: 6,
    gap: 6,
  },
  promptTitle: {
    fontSize: 18,
    fontWeight: "700",
  },
  promptBody: {
    fontSize: 15,
    lineHeight: 22,
  },
  idleSection: {
    gap: 8,
  },
  idleHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  idleHeading: {
    fontSize: 14,
    fontWeight: "700",
    textTransform: "uppercase",
    letterSpacing: 0.4,
  },
  clearRecentBtn: {
    paddingHorizontal: 8,
    justifyContent: "center",
    alignItems: "center",
  },
  clearRecentText: {
    fontSize: 13,
    fontWeight: "700",
  },
  suggestionChips: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
  },
  suggestionChip: {
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 8,
    justifyContent: "center",
    alignItems: "center",
  },
  suggestionChipText: {
    fontSize: 14,
    fontWeight: "600",
  },
  recentList: {
    gap: 8,
  },
  resultsList: {
    padding: 14,
    gap: 10,
  },
  columnRow: {
    gap: 10,
    alignItems: "stretch",
  },
  hitGroup: {
    gap: 8,
  },
  hitGroupGrid: {
    flex: 1,
    minWidth: 0,
  },
  looseHeader: {
    fontSize: 13,
    fontWeight: "700",
    marginTop: 6,
  },
  hitRow: {
    borderWidth: 1,
    padding: 14,
    gap: 6,
  },
  hitTop: {
    flexDirection: "row",
    alignItems: "center",
  },
  kindTag: {
    borderWidth: 1,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  kindText: {
    fontSize: 11,
    fontWeight: "700",
  },
  hitTitle: {
    fontSize: 16,
    fontWeight: "700",
    lineHeight: 22,
  },
  hitSubtitle: {
    fontSize: 13,
  },
  hitSnippet: {
    fontSize: 14,
    lineHeight: 20,
  },
});
