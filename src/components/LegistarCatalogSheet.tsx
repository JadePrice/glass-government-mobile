import React, { useMemo, useState } from "react";
import {
  FlatList,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import type { LegistarCatalogEntry } from "../types/contracts";
import { minTouchTargetStyle, useScaledStyles, useTheme } from "../theme/ThemeContext";
import { useSheetTopInset } from "../theme/useSheetTopInset";
import { openAllowedWebsite } from "./WebsiteLink";

export interface LegistarCatalogSheetProps {
  visible: boolean;
  entries: LegistarCatalogEntry[];
  activeSlug: string;
  loading?: boolean;
  onClose: () => void;
  onSelectJurisdiction: (slug: string) => void;
}

export function LegistarCatalogSheet({
  visible,
  entries,
  activeSlug,
  loading = false,
  onClose,
  onSelectJurisdiction,
}: LegistarCatalogSheetProps) {
  const styles = useScaledStyles(baseStyles);
  const { colors, status, radii, fontFamilies, activeButtonStyle, reduceMotion } = useTheme();
  const topInset = useSheetTopInset("pageSheet");
  const [query, setQuery] = useState("");
  const [stateFilter, setStateFilter] = useState<string>("ALL");

  const states = useMemo(() => {
    const s = new Set<string>();
    for (const e of entries) {
      if (e.state) s.add(e.state);
    }
    return ["ALL", "WI", ...Array.from(s).filter((st) => st !== "WI").sort()];
  }, [entries]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return entries.filter((item) => {
      if (stateFilter !== "ALL" && item.state !== stateFilter) return false;
      if (!q) return true;
      return (
        item.name.toLowerCase().includes(q) ||
        item.slug.toLowerCase().includes(q) ||
        item.state.toLowerCase().includes(q) ||
        item.beat.toLowerCase().includes(q)
      );
    });
  }, [entries, query, stateFilter]);

  return (
    <Modal
      visible={visible}
      animationType={reduceMotion ? "none" : "slide"}
      presentationStyle="pageSheet"
      onRequestClose={onClose}
    >
      <View style={[styles.screen, { backgroundColor: colors["page-bg"], paddingTop: topInset }]}>
        <View style={[styles.header, { borderBottomColor: colors.rule }]}>
          <Text
            accessibilityRole="header"
            style={[styles.headerTitle, { color: colors.ink, fontFamily: fontFamilies.display }]}
          >
            Legistar Catalog
          </Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Close Legistar catalog"
            onPress={onClose}
            style={[
              styles.closeBtn,
              minTouchTargetStyle,
              {
                borderColor: colors.rule,
                backgroundColor: colors.surface,
                borderRadius: radii.radius,
              },
            ]}
          >
            <Text style={[styles.closeText, { color: colors.ink, fontFamily: fontFamilies.display }]}>
              Close
            </Text>
          </Pressable>
        </View>

        <View style={[styles.filterBox, { borderBottomColor: colors.rule }]}>
          <Text style={[styles.subtitle, { color: colors["ink-soft"], fontFamily: fontFamilies.body }]}>
            In-app schedules pull live from Glass Government; other tracked municipalities open
            their official Legistar calendar in your browser.
          </Text>
          <TextInput
            value={query}
            onChangeText={setQuery}
            placeholder="Filter jurisdictions by city, county, or state"
            placeholderTextColor={colors["ink-soft"]}
            accessibilityLabel="Filter Legistar jurisdictions"
            autoCapitalize="none"
            autoCorrect={false}
            style={[
              styles.input,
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
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.stateStrip}
          >
            {states.map((st) => {
              const active = stateFilter === st;
              const label = st === "ALL" ? "All states" : st;
              return (
                <Pressable
                  key={st}
                  accessibilityRole="button"
                  accessibilityLabel={`Filter by state: ${label}`}
                  accessibilityState={{ selected: active }}
                  onPress={() => setStateFilter(st)}
                  style={[
                    styles.stateChip,
                    minTouchTargetStyle,
                    active
                      ? activeButtonStyle.container
                      : { backgroundColor: colors.surface, borderColor: colors.rule },
                    { borderRadius: radii.radiusPill },
                  ]}
                >
                  <Text
                    style={[
                      styles.stateText,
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
        </View>

        {loading && entries.length === 0 ? (
          <View style={styles.emptyBox}>
            <Text style={[styles.subtitle, { color: colors["ink-soft"], fontFamily: fontFamilies.body }]}>
              Loading Legistar directory…
            </Text>
          </View>
        ) : (
          <FlatList
            data={filtered}
            keyExtractor={(item) => `${item.slug}-${item.portalUrl}`}
            contentContainerStyle={styles.listContent}
            renderItem={({ item }) => {
              const isSelected = item.inAppSupported && item.slug === activeSlug;
              const metaParts = [item.state, item.beat].filter(Boolean);
              if (typeof item.meetingCount === "number") {
                metaParts.push(`${item.meetingCount} recent`);
              }
              return (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={
                    item.inAppSupported
                      ? `Load ${item.name} meetings in app`
                      : `Open official Legistar calendar for ${item.name}`
                  }
                  accessibilityState={item.inAppSupported ? { selected: isSelected } : undefined}
                  onPress={() => {
                    if (item.inAppSupported) {
                      onSelectJurisdiction(item.slug);
                      onClose();
                    } else {
                      void openAllowedWebsite(item.portalUrl);
                    }
                  }}
                  style={[
                    styles.card,
                    minTouchTargetStyle,
                    {
                      backgroundColor: colors.surface,
                      borderColor: isSelected ? colors.accent : colors.rule,
                      borderRadius: radii.radius,
                    },
                  ]}
                >
                  <View style={styles.cardTop}>
                    <Text
                      style={[
                        styles.cardTitle,
                        { color: colors.ink, fontFamily: fontFamilies.body },
                      ]}
                    >
                      {item.name}
                    </Text>
                    <View
                      style={[
                        styles.badge,
                        {
                          borderColor: item.inAppSupported
                            ? status["ok-border"]
                            : colors.rule,
                          backgroundColor: item.inAppSupported
                            ? status["ok-bg"]
                            : colors["surface-sunk"],
                          borderRadius: radii.radiusPill,
                        },
                      ]}
                    >
                      <Text
                        style={[
                          styles.badgeText,
                          {
                            color: item.inAppSupported ? status["ok-ink"] : colors["ink-soft"],
                            fontFamily: fontFamilies.display,
                          },
                        ]}
                      >
                        {item.inAppSupported ? "In-app schedule" : "Official portal"}
                      </Text>
                    </View>
                  </View>
                  {metaParts.length > 0 ? (
                    <Text
                      style={[
                        styles.cardMeta,
                        { color: colors["ink-soft"], fontFamily: fontFamilies.display },
                      ]}
                    >
                      {metaParts.join(" • ")}
                    </Text>
                  ) : null}
                </Pressable>
              );
            }}
            ListEmptyComponent={
              <View style={styles.emptyBox}>
                <Text style={[styles.subtitle, { color: colors["ink-soft"], fontFamily: fontFamilies.body }]}>
                  No jurisdictions match this filter.
                </Text>
              </View>
            }
          />
        )}
      </View>
    </Modal>
  );
}

const baseStyles = StyleSheet.create({
  screen: { flex: 1 },
  header: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
    gap: 8,
  },
  headerTitle: { fontSize: 19, fontWeight: "700" },
  closeBtn: {
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 8,
    alignItems: "center",
    justifyContent: "center",
  },
  closeText: { fontSize: 14, fontWeight: "700" },
  filterBox: {
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderBottomWidth: 1,
    gap: 8,
  },
  subtitle: { fontSize: 13, lineHeight: 19 },
  input: {
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 15,
  },
  stateStrip: { gap: 8, paddingVertical: 2 },
  stateChip: {
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 8,
    alignItems: "center",
    justifyContent: "center",
  },
  stateText: { fontSize: 13, fontWeight: "700" },
  listContent: { padding: 14, gap: 10 },
  card: { borderWidth: 1, padding: 12, gap: 6 },
  cardTop: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-start",
    flexWrap: "wrap",
    gap: 8,
  },
  cardTitle: { fontSize: 16, fontWeight: "700", flex: 1 },
  badge: { borderWidth: 1, paddingHorizontal: 8, paddingVertical: 3 },
  badgeText: { fontSize: 12, fontWeight: "700" },
  cardMeta: { fontSize: 13 },
  emptyBox: { padding: 24, alignItems: "center" },
});
