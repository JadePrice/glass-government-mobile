import React, { useEffect, useState } from "react";
import { Linking, Platform, Pressable, ScrollView, StyleSheet, Text, useColorScheme } from "react-native";
import { appVersionLabel } from "../appInfo";
import { StatusText } from "../components/StatusText";
import { logError, scrub } from "./errorLog";
import { buildReport, REPORT_EMAIL, reportMailto } from "./report";

/**
 * Shown instead of a blank screen when a screen fails to draw. It replaces the
 * whole app, theme included, so it uses plain fixed colors,
 * light or dark to match the device.
 */
export function CrashScreen({ error, retry }: { error: Error; retry: () => Promise<void> }) {
  const styles = useColorScheme() === "dark" ? darkStyles : lightStyles;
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
      {notice ? <StatusText style={styles.text}>{notice}</StatusText> : null}
    </ScrollView>
  );
}

const makeStyles = (page: string, ink: string) => StyleSheet.create({
  page: { flex: 1, backgroundColor: page },
  body: { padding: 24, paddingTop: 96, gap: 16 },
  title: { fontSize: 22, fontWeight: "700", color: ink },
  text: { fontSize: 16, lineHeight: 23, color: ink },
  button: { minHeight: 48, borderWidth: 1, borderColor: ink, borderRadius: 6, padding: 12, justifyContent: "center" },
  buttonText: { fontSize: 16, fontWeight: "700", color: ink },
});

const lightStyles = makeStyles("#f7f5f0", "#1d1b18");
const darkStyles = makeStyles("#191511", "#e8e4dd");
