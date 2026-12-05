import React, { useState } from "react";
import { AccessibilityInfo, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { minTouchTargetStyle, useTheme, useScaledStyles } from "../theme/ThemeContext";
import type { PageTextEntry } from "../types/contracts";
import { searchStatus } from "./contracts/cite";
import { searchPages, type PageHit } from "./contracts/search";

/**
 * In-document search over pages.json with the engine's own rules (ported
 * searchPages, checked against its vectors). Results are a real list of
 * buttons a screen reader can move through; choosing one jumps to its page
 * and the count is announced in the web's words ("2 of 5 pages").
 */
export interface SearchPanelProps {
  pages: PageTextEntry[];
  onJump: (page: number) => void;
  onCite?: (page: number) => void;
  onQueryChange?: (query: string) => void;
}

export function SearchPanel({ pages, onJump, onCite, onQueryChange }: SearchPanelProps) {
  const styles = useScaledStyles(baseStyles);
  const { colors, status, radii, fontFamilies } = useTheme();
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<PageHit[] | null>(null);
  const [index, setIndex] = useState(0);

  const run = () => {
    const found = searchPages(pages, query, 50);
    setHits(found);
    setIndex(0);
    onQueryChange?.(query.trim());
    AccessibilityInfo.announceForAccessibility(searchStatus(0, found.length));
    if (found.length) onJump(found[0].page_number);
  };

  const choose = (i: number) => {
    if (!hits) return;
    setIndex(i);
    AccessibilityInfo.announceForAccessibility(searchStatus(i, hits.length));
    onJump(hits[i].page_number);
  };

  if (pages.length === 0) {
    return (
      <Text accessibilityRole="text" style={[styles.note, { color: colors["ink-soft"], fontFamily: fontFamilies.body }]}>
        This document has no page text to search.
      </Text>
    );
  }

  const btn = { borderColor: colors.rule, backgroundColor: colors.surface, borderRadius: radii.radius };
  return (
    <View style={[styles.panel, { borderColor: colors.rule, backgroundColor: colors["page-bg"] }]} testID="search-panel">
      <View style={styles.row}>
        <TextInput
          accessibilityLabel="Search this document"
          value={query}
          onChangeText={setQuery}
          onSubmitEditing={run}
          returnKeyType="search"
          placeholder="Search this document"
          placeholderTextColor={colors["ink-soft"]}
          style={[styles.input, minTouchTargetStyle, { borderColor: colors.rule, color: colors.ink, borderRadius: radii.radius, fontFamily: fontFamilies.body }]}
        />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Search"
          accessibilityState={{ disabled: query.trim() === "" }}
          disabled={query.trim() === ""}
          onPress={run}
          style={[styles.button, minTouchTargetStyle, btn]}
        >
          <Text style={{ color: colors.ink, fontFamily: fontFamilies.display, fontWeight: "700" }}>Search</Text>
        </Pressable>
      </View>
      {hits ? (
        <Text accessibilityRole="text" accessibilityLiveRegion="polite" style={{ color: colors.ink, fontFamily: fontFamilies.body }} testID="search-status">
          {searchStatus(index, hits.length)}
        </Text>
      ) : null}
      {hits && hits.length > 0 ? (
        <ScrollView style={styles.list} accessibilityRole="list">
          {hits.map((h, i) => (
            <View key={h.page_number} style={[styles.hit, { borderColor: colors.rule, backgroundColor: i === index ? status["warn-bg"] : "transparent" }]}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Page ${h.page_number}: ${h.snippet}`}
                accessibilityState={{ selected: i === index }}
                onPress={() => choose(i)}
                style={[styles.hitText, minTouchTargetStyle]}
              >
                <Text style={{ color: colors.ink, fontFamily: fontFamilies.display, fontWeight: "700" }}>Page {h.page_number}</Text>
                <Text style={{ color: colors.ink, fontFamily: fontFamilies.body }}>{h.snippet}</Text>
              </Pressable>
              {onCite ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Cite page ${h.page_number}`}
                  onPress={() => onCite(h.page_number)}
                  style={[styles.button, minTouchTargetStyle, btn]}
                >
                  <Text style={{ color: colors.ink, fontFamily: fontFamilies.display, fontWeight: "700" }}>Cite</Text>
                </Pressable>
              ) : null}
            </View>
          ))}
        </ScrollView>
      ) : null}
    </View>
  );
}

const baseStyles = StyleSheet.create({
  panel: { borderBottomWidth: 1, padding: 8, gap: 6 },
  row: { flexDirection: "row", gap: 8, alignItems: "center", flexWrap: "wrap" },
  input: { borderWidth: 1, paddingHorizontal: 10, fontSize: 16, flexGrow: 1, minWidth: 160 },
  button: { borderWidth: 1, paddingHorizontal: 12, justifyContent: "center", alignItems: "center" },
  list: { maxHeight: 240 },
  hit: { flexDirection: "row", alignItems: "center", gap: 8, borderBottomWidth: 1, paddingVertical: 4 },
  hitText: { flex: 1, justifyContent: "center", gap: 2 },
  note: { padding: 10, fontSize: 15 },
});
