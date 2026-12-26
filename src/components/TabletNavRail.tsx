import React, { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { BrandMark } from "./BrandMark";
import { NowReadingControls } from "./NowReadingControls";
import { WebsiteLink } from "./WebsiteLink";
import { openRoute } from "../reader/nav";
import { minTouchTargetStyle, useScaledStyles, useTheme } from "../theme/ThemeContext";
import type { LayoutTier } from "../theme/useLayout";

export interface TabNavItem {
  key: "meetings" | "library" | "search" | "dossiers";
  screenName: string;
  route: string;
  title: string;
  accessibilityLabel: string;
  icon: string;
}

export const TAB_NAV_ITEMS: readonly TabNavItem[] = [
  {
    key: "library",
    screenName: "library/index",
    route: "/library",
    title: "Library",
    accessibilityLabel: "Library tab",
    icon: "book-outline",
  },
  {
    key: "meetings",
    screenName: "meetings/index",
    route: "/meetings",
    title: "Meetings",
    accessibilityLabel: "Meetings tab",
    icon: "calendar-outline",
  },
  {
    key: "search",
    screenName: "search/index",
    route: "/search",
    title: "Search",
    accessibilityLabel: "Search tab",
    icon: "search-outline",
  },
  {
    key: "dossiers",
    screenName: "dossiers/index",
    route: "/dossiers",
    // Holds dossiers, Favorites, starred bodies and offline files (owner, 2026-12-08).
    title: "Saved",
    accessibilityLabel: "Saved tab",
    icon: "folder-outline",
  },
] as const;

export function renderNavIcon(name: string, color: string, size: number) {
  try {
    // Direct subpath import avoids bundling 19 unused @expo/vector-icons font families (~4 MB).
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const mod = require("@expo/vector-icons/Ionicons") as
      | React.ComponentType<{ name: string; color: string; size: number }>
      | { default?: React.ComponentType<{ name: string; color: string; size: number }> };
    const Ionicons = typeof mod === "function" ? mod : mod?.default;
    if (Ionicons) {
      return <Ionicons name={name} color={color} size={size} />;
    }
  } catch {
    // Fallback glyph outside vector-icons runtime
  }
  return <Text style={{ color, fontSize: size * 0.8 }}>•</Text>;
}

function readSafeInsets(): { top: number; bottom: number; left: number } {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const mod = require("react-native-safe-area-context") as {
      useSafeAreaInsets?: () => { top: number; bottom: number; left: number; right: number };
    };
    if (typeof mod?.useSafeAreaInsets === "function") {
      return mod.useSafeAreaInsets();
    }
  } catch {
    // Safe fallback in unit tests
  }
  return { top: 0, bottom: 0, left: 0 };
}

export function activeTabKeyFromPathname(pathname: string): TabNavItem["key"] {
  const clean = (pathname || "").toLowerCase();
  if (clean.startsWith("/meetings")) return "meetings";
  if (clean.startsWith("/search")) return "search";
  if (clean.startsWith("/dossiers")) return "dossiers";
  return "library";
}

export interface TabletNavRailProps {
  tier: Exclude<LayoutTier, "compact">;
  railWidth: number;
  activeKey: TabNavItem["key"];
  onNavigate?: (route: string) => void;
}

/**
 * Persistent left navigation rail for medium (`88dp`) and wide (`220dp`)
 * tablet/desktop viewports. All controls enforce >= 48dp touch targets.
 */
export function TabletNavRail({
  tier,
  railWidth,
  activeKey,
  onNavigate = openRoute,
}: TabletNavRailProps) {
  const styles = useScaledStyles(baseStyles);
  const { colors, radii, fontFamilies, activeButtonStyle } = useTheme();
  const insets = readSafeInsets();
  const isWide = tier === "wide";
  const [collapsed, setCollapsed] = useState(false);
  const showLabels = isWide && !collapsed;
  const effectiveWidth = showLabels ? railWidth : Math.min(railWidth, 88);

  return (
    <View
      testID="tablet-nav-rail"
      accessibilityRole="tablist"
      accessibilityLabel="Primary navigation"
      style={[
        styles.rail,
        {
          width: effectiveWidth,
          backgroundColor: colors.surface,
          borderRightColor: colors.rule,
          paddingTop: Math.max(14, insets.top + 8),
          paddingBottom: Math.max(14, insets.bottom + 8),
          paddingLeft: Math.max(8, insets.left),
        },
      ]}
    >
      <View style={[styles.brandWrap, !showLabels && styles.brandWrapCentered]}>
        <BrandMark
          variant={showLabels ? "horizontal" : "mark"}
          height={showLabels ? 28 : 30}
          stacked={showLabels}
        />
        {isWide ? (
          <Pressable
            focusable
            accessibilityRole="button"
            accessibilityLabel={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            onPress={() => setCollapsed((c) => !c)}
            style={[
              styles.collapseBtn,
              minTouchTargetStyle,
              { borderRadius: radii.radius, borderColor: colors.rule },
            ]}
          >
            {renderNavIcon(
              collapsed ? "chevron-forward-outline" : "chevron-back-outline",
              colors["ink-soft"],
              18,
            )}
          </Pressable>
        ) : null}
      </View>

      <View style={styles.tabGroup}>
        {TAB_NAV_ITEMS.map((item) => {
          const selected = activeKey === item.key;
          return (
            <Pressable
              key={item.key}
              focusable
              accessibilityRole="tab"
              accessibilityLabel={item.accessibilityLabel}
              accessibilityState={{ selected }}
              onPress={() => onNavigate(item.route)}
              style={(state) => {
                const { pressed, hovered, focused } = state as {
                  pressed: boolean;
                  hovered?: boolean;
                  focused?: boolean;
                };
                return [
                  styles.tabBtn,
                  showLabels ? styles.tabBtnWide : styles.tabBtnMedium,
                  minTouchTargetStyle,
                  {
                    borderRadius: radii.radius,
                    borderColor: selected
                      ? activeButtonStyle.container.borderColor
                      : focused
                        ? colors.ink
                        : "transparent",
                    backgroundColor:
                      !selected && (hovered || focused || pressed) ? colors["surface-sunk"] : undefined,
                  },
                  selected ? activeButtonStyle.container : null,
                ];
              }}
            >
              {renderNavIcon(
                item.icon,
                selected ? activeButtonStyle.text.color : colors["ink-soft"],
                22,
              )}
              <Text
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.75}
                style={[
                  showLabels ? styles.tabLabelWide : styles.tabLabelMedium,
                  {
                    color: selected ? activeButtonStyle.text.color : colors.ink,
                    fontFamily: fontFamilies.display,
                  },
                ]}
              >
                {item.title}
              </Text>
            </Pressable>
          );
        })}
      </View>

      <View style={[styles.utilityGroup, { borderTopColor: colors.rule }]}>
        <NowReadingControls />
        <Pressable
          focusable
          accessibilityRole="button"
          accessibilityLabel="Settings"
          accessibilityHint="Appearance, text size, layout and the self-test."
          onPress={() => onNavigate("/settings")}
          style={(state) => {
            const { pressed, hovered, focused } = state as {
              pressed: boolean;
              hovered?: boolean;
              focused?: boolean;
            };
            return [
              styles.tabBtn,
              isWide ? styles.tabBtnWide : styles.tabBtnMedium,
              minTouchTargetStyle,
              {
                borderRadius: radii.radius,
                borderColor: focused ? colors.ink : colors.rule,
                backgroundColor: hovered || pressed ? colors["page-bg"] : colors["surface-sunk"],
              },
            ];
          }}
        >
          {renderNavIcon("settings-outline", colors.ink, 20)}
          <Text
            numberOfLines={1}
            style={[
              isWide ? styles.tabLabelWide : styles.tabLabelMedium,
              { color: colors.ink, fontFamily: fontFamilies.display },
            ]}
          >
            Settings
          </Text>
        </Pressable>
        {isWide ? <WebsiteLink label="glassgovernment.org" compact /> : null}
      </View>
    </View>
  );
}

const baseStyles = StyleSheet.create({
  rail: {
    borderRightWidth: 1,
    paddingHorizontal: 8,
    justifyContent: "space-between",
    gap: 12,
  },
  brandWrap: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 6,
    paddingHorizontal: 6,
    paddingBottom: 8,
  },
  brandWrapCentered: {
    flexDirection: "column",
    alignItems: "center",
    paddingHorizontal: 0,
  },
  collapseBtn: {
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 8,
  },
  tabGroup: {
    flex: 1,
    gap: 8,
  },
  tabBtn: {
    minHeight: 48,
    borderWidth: 1,
    justifyContent: "center",
    alignItems: "center",
  },
  tabBtnWide: {
    flexDirection: "row",
    justifyContent: "flex-start",
    paddingHorizontal: 12,
    gap: 12,
  },
  tabBtnMedium: {
    flexDirection: "column",
    paddingVertical: 6,
    paddingHorizontal: 4,
    gap: 2,
  },
  tabLabelWide: {
    fontSize: 15,
    fontWeight: "700",
    flexShrink: 1,
  },
  tabLabelMedium: {
    fontSize: 11,
    fontWeight: "700",
    textAlign: "center",
  },
  utilityGroup: {
    borderTopWidth: 1,
    paddingTop: 10,
    gap: 8,
  },
});
