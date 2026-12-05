import React, { useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, Share, StyleSheet, Text, View } from "react-native";
import { readAloudController } from "../src/audio/readAloudController";
import { getAppDb } from "../src/data/db";
import { defaultFileStore } from "../src/data/files";
import { STATIC_JURISDICTIONS_URL, STATIC_MEETINGS_URL } from "../src/data/legisSync";
import { MANIFEST_URL } from "../src/data/roomSync";
import { formatReport, runSelfTest, type CheckResult, type SelfTestDeps } from "../src/selftest/selfTest";
import { minTouchTargetStyle, useScaledStyles, useTheme } from "../src/theme/ThemeContext";

async function sha256Text(text: string): Promise<string | null> {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle || typeof subtle.digest !== "function") return null;
  const digest = await subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function appVersion(): string | undefined {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const mod = require("expo-constants") as { default?: { expoConfig?: { version?: string } } };
    return mod?.default?.expoConfig?.version;
  } catch {
    return undefined;
  }
}

const deviceDeps: SelfTestDeps = {
  fetchImpl: (...args) => fetch(...args),
  manifestUrl: MANIFEST_URL,
  meetingsUrl: STATIC_MEETINGS_URL,
  jurisdictionsUrl: STATIC_JURISDICTIONS_URL,
  sha256Text,
  localCatalog: async () => {
    const db = await getAppDb();
    const count = await db.getFirstAsync<{ cnt: number }>("SELECT COUNT(*) AS cnt FROM records");
    const sha = await db.getFirstAsync<{ value: string }>("SELECT value FROM sync_meta WHERE key = ?", ["room_catalog_sha256"]);
    const saved = await db.getAllAsync<{ slug: string; local_pdf_path: string | null; local_pdf_sha256: string | null }>(
      "SELECT slug, local_pdf_path, local_pdf_sha256 FROM records WHERE download_state = 'verified'",
    );
    return {
      count: Number(count?.cnt ?? 0),
      syncedSha: sha?.value ? sha.value.trim().toLowerCase() : null,
      saved: (saved ?? [])
        .filter((r) => r.local_pdf_path && r.local_pdf_sha256)
        .map((r) => ({ slug: r.slug, path: r.local_pdf_path as string, sha256: r.local_pdf_sha256 as string })),
    };
  },
  hashFile: (uri) => defaultFileStore.hash(uri),
  scratchUri: async () => `${await defaultFileStore.recordsDir()}selftest-download.tmp`,
  download: (url, dest) => defaultFileStore.download(url, dest),
  remove: (uri) => defaultFileStore.remove(uri),
  pdfViewerAvailable: () => {
    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const mod = require("react-native-pdf") as { default?: unknown };
      return Boolean(mod?.default);
    } catch {
      return false;
    }
  },
  voiceCount: async () => (await readAloudController.getVoices()).length,
};

export default function SelfTestScreen({ deps = deviceDeps }: { deps?: SelfTestDeps }) {
  const styles = useScaledStyles(baseStyles);
  const { colors, status, radii, fontFamilies } = useTheme();
  const [results, setResults] = useState<CheckResult[]>([]);
  const [running, setRunning] = useState(false);
  const [finished, setFinished] = useState(false);

  const run = async () => {
    setRunning(true);
    setFinished(false);
    setResults([]);
    try {
      await runSelfTest(deps, (r) => setResults((prev) => [...prev, r]));
    } finally {
      setRunning(false);
      setFinished(true);
    }
  };

  const tone = (s: CheckResult["status"]) =>
    s === "pass"
      ? { bg: status["ok-bg"], border: status["ok-border"], ink: status["ok-ink"], word: "Pass" }
      : s === "warn"
        ? { bg: status["warn-bg"], border: status["warn-border"], ink: status["warn-ink"], word: "Check" }
        : { bg: status["bad-bg"], border: status["bad-border"], ink: status["bad-ink"], word: "Fail" };

  const button = (label: string, a11y: string, onPress: () => void, disabled = false) => (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={a11y}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={[
        styles.button,
        minTouchTargetStyle,
        { borderColor: colors.rule, backgroundColor: colors.surface, borderRadius: radii.radius, opacity: disabled ? 0.5 : 1 },
      ]}
    >
      <Text style={[styles.buttonText, { color: colors.ink, fontFamily: fontFamilies.display }]}>{label}</Text>
    </Pressable>
  );

  return (
    <ScrollView style={{ backgroundColor: colors["page-bg"] }} contentContainerStyle={styles.body}>
      <Text style={[styles.intro, { color: colors["ink-soft"], fontFamily: fontFamilies.body }]}>
        Checks the feeds, the catalog checksum, the files saved on this phone and one small sample download (deleted
        afterwards). Nothing else on the phone changes.
      </Text>
      <View style={styles.row}>
        {button(running ? "Running…" : "Run the self-test", "Run the self-test", () => void run(), running)}
        {button(
          "Share report",
          "Share the self-test report",
          () => void Share.share({ message: formatReport(results, { appVersion: appVersion() }) }),
          !finished || results.length === 0,
        )}
      </View>
      {running ? <ActivityIndicator color={colors.ink} /> : null}
      {results.map((r) => {
        const t = tone(r.status);
        return (
          <View
            key={r.id}
            accessible
            accessibilityLabel={`${r.label}: ${t.word}. ${r.detail}`}
            style={[styles.result, { backgroundColor: t.bg, borderColor: t.border, borderRadius: radii.radius }]}
          >
            <Text style={[styles.resultHead, { color: t.ink, fontFamily: fontFamilies.display }]}>
              {t.word} · {r.label}
            </Text>
            {/* Status colors are light backgrounds in both themes: keep the dark status ink. */}
            <Text style={[styles.resultDetail, { color: t.ink, fontFamily: fontFamilies.body }]}>{r.detail}</Text>
          </View>
        );
      })}
      {finished ? (
        <Text accessibilityLiveRegion="polite" style={[styles.summary, { color: colors.ink, fontFamily: fontFamilies.display }]}>
          {results.filter((r) => r.status === "pass").length} passed, {results.filter((r) => r.status === "warn").length} to check,{" "}
          {results.filter((r) => r.status === "fail").length} failed.
        </Text>
      ) : null}
    </ScrollView>
  );
}

const baseStyles = StyleSheet.create({
  body: { padding: 16, gap: 10 },
  intro: { fontSize: 15, lineHeight: 22 },
  row: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  button: { borderWidth: 1, paddingHorizontal: 14, justifyContent: "center", alignItems: "center" },
  buttonText: { fontSize: 16, fontWeight: "700" },
  result: { borderWidth: 1, padding: 12, gap: 4 },
  resultHead: { fontSize: 16, fontWeight: "700" },
  resultDetail: { fontSize: 15, lineHeight: 21 },
  summary: { fontSize: 16, fontWeight: "700", marginTop: 4 },
});
