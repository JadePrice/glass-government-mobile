import React from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { NowReadingControls } from "../../src/components/NowReadingControls";
import { openRoute } from "../../src/reader/nav";
import { minTouchTargetStyle, useTheme } from "../../src/theme/ThemeContext";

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

function renderTabIcon(name: string, color: string, size: number) {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const icons = require("@expo/vector-icons") as {
      Ionicons?: React.ComponentType<{ name: string; color: string; size: number }>;
    };
    if (icons?.Ionicons) {
      const Ionicons = icons.Ionicons;
      return <Ionicons name={name} color={color} size={size} />;
    }
  } catch {
    // Fallback glyph
  }
  return <Text style={{ color, fontSize: size * 0.8 }}>•</Text>;
}

function SettingsButton() {
  const { colors } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Settings"
      accessibilityHint="Appearance, text size and the self-test."
      onPress={() => openRoute("/settings")}
      style={[minTouchTargetStyle, { justifyContent: "center", alignItems: "center", marginLeft: 8 }]}
    >
      {renderTabIcon("settings-outline", colors.ink, 22)}
    </Pressable>
  );
}

export default function TabsLayout() {
  const { colors, fontFamilies } = useTheme();
  const Tabs = getExpoRouterTabs();

  return (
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
        headerRight: () => <NowReadingControls />,
        headerLeft: () => <SettingsButton />,
        tabBarStyle: {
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
      <Tabs.Screen
        name="meetings/index"
        options={{
          title: "Meetings",
          tabBarAccessibilityLabel: "Meetings tab",
          tabBarIcon: ({ color, size }: { color: string; size: number }) =>
            renderTabIcon("calendar-outline", color, size),
        }}
      />
      <Tabs.Screen
        name="library/index"
        options={{
          title: "Library",
          tabBarAccessibilityLabel: "Library tab",
          tabBarIcon: ({ color, size }: { color: string; size: number }) =>
            renderTabIcon("book-outline", color, size),
        }}
      />
      <Tabs.Screen
        name="search/index"
        options={{
          title: "Search",
          tabBarAccessibilityLabel: "Search tab",
          tabBarIcon: ({ color, size }: { color: string; size: number }) =>
            renderTabIcon("search-outline", color, size),
        }}
      />
      <Tabs.Screen
        name="dossiers/index"
        options={{
          title: "Dossiers",
          tabBarAccessibilityLabel: "Dossiers tab",
          tabBarIcon: ({ color, size }: { color: string; size: number }) =>
            renderTabIcon("folder-outline", color, size),
        }}
      />
    </Tabs>
  );
}
