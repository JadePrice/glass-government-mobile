import React, { useEffect, useState } from "react";
import { Linking, Platform, Pressable, ScrollView, StyleSheet, Text } from "react-native";
import { appVersionLabel } from "../appInfo";
import { logError, scrub } from "./errorLog";
import { buildReport, REPORT_EMAIL, reportMailto } from "./report";

/**
 * Shown instead of a blank screen when a screen fails to draw. It replaces the
 * whole app, theme included, so it uses plain fixed colors.
 */
export function CrashScreen({ error, retry }: { error: Error; retry: () => Promise<void> }) {
  const [notice, setNotice] = useState<string | null>(null);
  useEffect(() => {
    void logError(error);
  }, [error]);

  const email = async () => {
    const report = buildReport({
      what: "",
      details: {
        app: appVersionLabel(),
        os: `${Platform.OS} ${String(Platform.Version)}`,
        errors: [{ at: new Date().toISOString(), message: scrub(`${error.name}: ${error.message}`), where: "" }],
      },
    });
    try {
      await Linking.openURL(reportMailto(report));
    } catch {
      setNotice(`No email app could be opened. Write to ${REPORT_EMAIL}.`);
    }
  };

  return (
    <ScrollView style={styles.page} contentContainerStyle={styles.body}>
      <Text accessibilityRole="header" style={styles.title}>
        This screen stopped working
      </Text>
      <Text style={styles.text}>
        Your saved records and notes are still on this device. Try again, or email us what happened. Nothing is sent
        unless you send it.
      </Text>
      <Pressable accessibilityRole="button" onPress={() => void retry()} style={styles.button}>
        <Text style={styles.buttonText}>Try again</Text>
      </Pressable>
      <Pressable accessibilityRole="button" onPress={() => void email()} style={styles.button}>
        <Text style={styles.buttonText}>Email a report</Text>
      </Pressable>
      {notice ? <Text style={styles.text}>{notice}</Text> : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: "#f7f5f0" },
  body: { padding: 24, paddingTop: 96, gap: 16 },
  title: { fontSize: 22, fontWeight: "700", color: "#1d1b18" },
  text: { fontSize: 16, lineHeight: 23, color: "#1d1b18" },
  button: { minHeight: 48, borderWidth: 1, borderColor: "#1d1b18", borderRadius: 6, padding: 12, justifyContent: "center" },
  buttonText: { fontSize: 16, fontWeight: "700", color: "#1d1b18" },
});
