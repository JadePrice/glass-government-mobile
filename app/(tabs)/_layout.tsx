import React from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { NowReadingControls } from "../../src/components/NowReadingControls";
import {
  activeTabKeyFromPathname,
  renderNavIcon,
  TAB_NAV_ITEMS,
  TabletNavRail,
} from "../../src/components/TabletNavRail";
import { openRoute } from "../../src/reader/nav";
import { minTouchTargetStyle, useTheme } from "../../src/theme/ThemeContext";
import { useLayout } from "../../src/theme/useLayout";

function getExpoRouterTabs(): React.ComponentType<Record<string, unknown>> & {
  Screen: React.ComponentType<Record<string, unknown>>;
} {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const router = require("expo-router") as {
      Tabs: React.ComponentType<Record<string, unknown>> & {
        Screen: React.ComponentType<Record<string, unknown>>;
      };
    };
    if (router?.Tabs) {
      return router.Tabs;
    }
  } catch {
    // Fallback outside Expo Router runtime
  }
  const FallbackTabs = ({ children }: { children?: React.ReactNode }) => (
    <View style={{ flex: 1 }}>{children}</View>
  );
  FallbackTabs.Screen = () => null;
  return FallbackTabs as unknown as React.ComponentType<Record<string, unknown>> & {
    Screen: React.ComponentType<Record<string, unknown>>;
  };
}

function readCurrentPathname(): string {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const router = require("expo-router") as { usePathname?: () => string };
    if (typeof router?.usePathname === "function") {
      return router.usePathname() || "/library";
    }
  } catch {
    // Fallback outside Expo Router runtime
  }
  return "/library";
}

function SettingsButton() {
  const { colors, radii } = useTheme();
  return (
    <Pressable
      focusable
      accessibilityRole="button"
      accessibilityLabel="Settings"
      accessibilityHint="Appearance, text size and the self-test."
      onPress={() => openRoute("/settings")}
      style={(state) => {
        const { pressed, hovered, focused } = state as {
          pressed: boolean;
          hovered?: boolean;
          focused?: boolean;
        };
        return [
          minTouchTargetStyle,
          {
            justifyContent: "center",
            alignItems: "center",
            marginLeft: 8,
            borderRadius: radii.radius,
            borderWidth: focused ? 1 : 0,
            borderColor: focused ? colors.ink : "transparent",
            backgroundColor: hovered || pressed ? colors["surface-sunk"] : "transparent",
          },
        ];
      }}
    >
      {renderNavIcon("settings-outline", colors.ink, 22)}
    </Pressable>
  );
}

export default function TabsLayout() {
  const { colors, fontFamilies } = useTheme();
  const layout = useLayout();
  const pathname = readCurrentPathname();
  const Tabs = getExpoRouterTabs();
  const useRail = !layout.isCompact;

  const tabsNavigator = (
    <Tabs
      screenOptions={{
        headerStyle: {
          backgroundColor: colors.surface,
          borderBottomColor: colors.rule,
          borderBottomWidth: StyleSheet.hairlineWidth,
        },
        headerTintColor: colors.ink,
        headerTitleStyle: {
          fontFamily: fontFamilies.display,
          fontWeight: "700",
        },
        headerShadowVisible: false,
        headerRight: useRail ? undefined : () => <NowReadingControls />,
        headerLeft: useRail ? undefined : () => <SettingsButton />,
        tabBarStyle: useRail
          ? { display: "none" }
          : {
              backgroundColor: colors.surface,
              borderTopColor: colors.rule,
              borderTopWidth: 1,
              minHeight: 60,
              paddingTop: 4,
              paddingBottom: 6,
              elevation: 0,
            },
        tabBarActiveTintColor: colors.ink,
        tabBarInactiveTintColor: colors["ink-soft"],
        tabBarLabelStyle: {
          fontFamily: fontFamilies.display,
          fontSize: 12,
          fontWeight: "600",
        },
      }}
    >
      {TAB_NAV_ITEMS.map((item) => (
        <Tabs.Screen
          key={item.key}
          name={item.screenName}
          options={{
            title: item.title,
            tabBarAccessibilityLabel: item.accessibilityLabel,
            tabBarIcon: ({ color, size }: { color: string; size: number }) =>
              renderNavIcon(item.icon, color, size),
          }}
        />
      ))}
    </Tabs>
  );

  if (!useRail) {
    return tabsNavigator;
  }

  return (
    <View style={[styles.tabletShell, { backgroundColor: colors["page-bg"] }]}>
      <TabletNavRail
        tier={layout.isWide ? "wide" : "medium"}
        railWidth={layout.railWidth}
        activeKey={activeTabKeyFromPathname(pathname)}
      />
      <View style={styles.tabletContent}>{tabsNavigator}</View>
    </View>
  );
}

const styles = StyleSheet.create({
  tabletShell: {
    flex: 1,
    flexDirection: "row",
  },
  tabletContent: {
    flex: 1,
    minWidth: 0,
  },
});
