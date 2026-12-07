import React from "react";
import { Linking, Pressable, StyleSheet, Text } from "react-native";
import { isAllowedExternalUrl } from "../data/allowlist";
import { WEBSITE_HOME_URL } from "../data/feeds";
import { minTouchTargetStyle, useScaledStyles, useTheme } from "../theme/ThemeContext";

export interface WebsiteLinkProps {
  url?: string;
  label?: string;
  accessibilityHint?: string;
  compact?: boolean;
}

export async function openAllowedWebsite(url: string): Promise<boolean> {
  if (!isAllowedExternalUrl(url)) return false;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const WebBrowser = require("expo-web-browser") as typeof import("expo-web-browser");
    if (typeof WebBrowser?.openBrowserAsync === "function") {
      await WebBrowser.openBrowserAsync(url);
      return true;
    }
  } catch {
    // Fall back to Linking below
  }
  await Linking.openURL(url);
  return true;
}

export function WebsiteLink({
  url = WEBSITE_HOME_URL,
  label = "Visit glassgovernment.org",
  accessibilityHint = "Opens the full Glass Government website in your browser.",
  compact = false,
}: WebsiteLinkProps) {
  const styles = useScaledStyles(baseStyles);
  const { colors, radii, fontFamilies } = useTheme();
  const safe = isAllowedExternalUrl(url);
  if (!safe) return null;

  return (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel={label}
      accessibilityHint={accessibilityHint}
      onPress={() => {
        void openAllowedWebsite(url);
      }}
      style={[
        styles.linkBtn,
        compact && styles.linkBtnCompact,
        minTouchTargetStyle,
        {
          borderColor: colors.rule,
          backgroundColor: colors.surface,
          borderRadius: radii.radius,
        },
      ]}
    >
      <Text style={[styles.linkText, { color: colors.link, fontFamily: fontFamilies.display }]}>
        {label}
      </Text>
    </Pressable>
  );
}

const baseStyles = StyleSheet.create({
  linkBtn: {
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 10,
    alignItems: "center",
    justifyContent: "center",
    alignSelf: "flex-start",
  },
  linkBtnCompact: {
    paddingHorizontal: 10,
    paddingVertical: 8,
    alignSelf: "stretch",
  },
  linkText: {
    fontSize: 14,
    fontWeight: "700",
    textDecorationLine: "underline",
  },
});
