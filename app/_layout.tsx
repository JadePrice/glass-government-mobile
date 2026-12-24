import React, { useCallback, useEffect, useState } from "react";
import { Text, View } from "react-native";
import { ThemeProvider, useTheme, type ThemePrefs } from "../src/theme/ThemeContext";
import { DevBridgeProvider } from "../src/dev/DevBridgeProvider";
import { OnboardingModal } from "../src/components/OnboardingModal";
import { getAppDb } from "../src/data/db";
import { isOnboardingComplete } from "../src/data/onboarding";
import { loadPrefs, savePrefs } from "../src/data/prefs";
import { installErrorLog } from "../src/diagnostics/errorLog";

installErrorLog();

// expo-router shows this in place of the app when a screen fails to draw.
export { CrashScreen as ErrorBoundary } from "../src/diagnostics/CrashScreen";

async function loadBundledFontsAsync(): Promise<boolean> {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const ExpoFont = require("expo-font") as {
      loadAsync?: (map: Record<string, unknown>) => Promise<void>;
    };
    if (typeof ExpoFont?.loadAsync !== "function") {
      return false;
    }
    await ExpoFont.loadAsync({
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      "AtkinsonHyperlegible-Regular": require("../assets/fonts/AtkinsonHyperlegible-Regular.ttf"),
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      "AtkinsonHyperlegible-Bold": require("../assets/fonts/AtkinsonHyperlegible-Bold.ttf"),
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      "AtkinsonHyperlegible-Italic": require("../assets/fonts/AtkinsonHyperlegible-Italic.ttf"),
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      "AtkinsonHyperlegibleMono-Regular": require("../assets/fonts/AtkinsonHyperlegibleMono-Regular.ttf"),
    });
    return true;
  } catch {
    return false;
  }
}

function getExpoRouterStack(): React.ComponentType<Record<string, unknown>> & {
  Screen: React.ComponentType<Record<string, unknown>>;
} {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const router = require("expo-router") as {
      Stack: React.ComponentType<Record<string, unknown>> & {
        Screen: React.ComponentType<Record<string, unknown>>;
      };
    };
    if (router?.Stack) {
      return router.Stack;
    }
  } catch {
    // Fallback when rendered outside Expo Router runtime
  }
  const FallbackStack = ({ children }: { children?: React.ReactNode }) => (
    <View style={{ flex: 1 }}>{children}</View>
  );
  FallbackStack.Screen = () => <Text>Screen</Text>;
  return FallbackStack as unknown as React.ComponentType<Record<string, unknown>> & {
    Screen: React.ComponentType<Record<string, unknown>>;
  };
}

function renderStatusBar(isDark: boolean) {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const mod = require("expo-status-bar") as {
      StatusBar?: React.ComponentType<{ style: string }>;
    };
    if (mod?.StatusBar) {
      const StatusBar = mod.StatusBar;
      return <StatusBar style={isDark ? "light" : "dark"} />;
    }
  } catch {
    // Optional outside native runtime
  }
  return null;
}

function RootNavigator() {
  const { colors, fontFamilies, isDark, reduceMotion } = useTheme();
  const Stack = getExpoRouterStack();

  return (
    <>
      {renderStatusBar(isDark)}
      <Stack
        screenOptions={{
          headerStyle: { backgroundColor: colors.surface },
          headerTintColor: colors.ink,
          headerTitleStyle: {
            fontFamily: fontFamilies.display,
            fontWeight: "700",
          },
          contentStyle: { backgroundColor: colors["page-bg"] },
          // iOS: the native stack owns the status bar (view-controller based),
          // so the app theme, not the system appearance, picks its ink.
          statusBarStyle: isDark ? "light" : "dark",
          headerShadowVisible: false,
          animation: reduceMotion ? "none" : "default",
        }}
      >
        {/* Opened only at launch, in place of "index": no slide-in after the launch picture. */}
        <Stack.Screen name="(tabs)" options={{ headerShown: false, title: "Back", animation: "none" }} />
        <Stack.Screen
          name="meeting/[jurisdiction]/[id]"
          options={{ title: "Meeting" }}
        />
        <Stack.Screen
          name="matter/[jurisdiction]/[id]"
          options={{ title: "Legislative Matter" }}
        />
        <Stack.Screen
          name="record/[slug]"
          options={{ title: "Record" }}
        />
        <Stack.Screen
          name="power-map/[slug]"
          options={{ title: "Power Map" }}
        />
        <Stack.Screen
          name="read/[slug]"
          options={{ headerShown: false, presentation: "fullScreenModal" }}
        />
        <Stack.Screen name="request/new" options={{ title: "Records request" }} />
        <Stack.Screen name="settings" options={{ title: "Settings" }} />
        <Stack.Screen name="privacy" options={{ title: "Privacy policy" }} />
        <Stack.Screen name="report" options={{ title: "Report a problem" }} />
        <Stack.Screen name="self-test" options={{ title: "Self-test" }} />
        {/* Only sends people on to the Library: without this its file name shows as a title for a moment at launch. */}
        <Stack.Screen name="index" options={{ headerShown: false, animation: "none" }} />
      </Stack>
    </>
  );
}

export default function RootLayout() {
  const [fontsLoaded, setFontsLoaded] = useState(false);

  useEffect(() => {
    let active = true;
    void loadBundledFontsAsync().then((loaded) => {
      if (active && loaded) {
        setFontsLoaded(true);
      }
    });
    return () => {
      active = false;
    };
  }, []);

  const [prefs, setPrefs] = useState<ThemePrefs | null>(null);
  const [showOnboarding, setShowOnboarding] = useState(false);
  useEffect(() => {
    let active = true;
    void getAppDb()
      .then(async (db) => {
        const [p, done] = await Promise.all([
          loadPrefs(db),
          isOnboardingComplete(db).catch(() => true),
        ]);
        if (active) {
          setPrefs(p);
          if (!done) setShowOnboarding(true);
        }
      })
      .catch(() => {
        // No database (tests) or a read error: keep the defaults.
      });
    return () => {
      active = false;
    };
  }, []);
  const persistPrefs = useCallback((next: ThemePrefs) => {
    void getAppDb()
      .then((db) => savePrefs(db, next))
      .catch(() => {});
  }, []);

  return (
    <ThemeProvider fontsLoaded={fontsLoaded} loadedPrefs={prefs} onPrefsChange={persistPrefs}>
      <DevBridgeProvider>
        <RootNavigator />
        <OnboardingModal visible={showOnboarding} onClose={() => setShowOnboarding(false)} />
      </DevBridgeProvider>
    </ThemeProvider>
  );
}
