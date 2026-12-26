import React, { useMemo, useState } from "react";
import { Linking, Pressable, Share, StyleSheet, Text, View } from "react-native";
import { isAllowedExternalUrl, resolveLibraryUrl } from "../data/allowlist";
import { minTouchTargetStyle, useTheme, useScaledStyles } from "../theme/ThemeContext";
import { CitePanel } from "../reader/CitePanel";
import { citeRecord, citationStyles } from "../reader/contracts/cite";
import type { MobileFileSpec, RecordCitations } from "../types/contracts";
import { StatusText } from "./StatusText";

export interface ProvenanceHeaderProps {
  slug?: string | null;
  canonicalUrl?: string | null;
  title?: string;
  agency?: string | null;
  date?: string | null;
  collection?: string | null;
  verified?: string | null;
  badge?: string | null;
  citation?: string | null;
  citations?: RecordCitations | null;
  archiveUrl?: string | null;
  file?: MobileFileSpec | null;
  /** "top": eyebrow, title and facts. "details": source, share, file check and cite. */
  part?: "all" | "top" | "details";
}

async function openExternalUrl(url: string): Promise<void> {
  if (!isAllowedExternalUrl(url)) {
    return;
  }
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const WebBrowser = require("expo-web-browser") as typeof import("expo-web-browser");
    if (typeof WebBrowser?.openBrowserAsync === "function") {
      await WebBrowser.openBrowserAsync(url);
      return;
    }
  } catch {
    // Fallback to Linking when expo-web-browser is unavailable.
  }
  await Linking.openURL(url);
}

function shortHash(hash: string): string {
  const clean = hash.trim();
  if (clean.length <= 16) return clean;
  return `${clean.slice(0, 12)}…`;
}

export function ProvenanceHeader({
  slug,
  canonicalUrl,
  title,
  agency,
  date,
  collection,
  verified,
  badge,
  citation,
  citations,
  archiveUrl,
  file,
  part = "all",
}: ProvenanceHeaderProps) {
  const showTop = part !== "details";
  const showDetails = part !== "top";
  const styles = useScaledStyles(baseStyles);
  const { colors, status, radii, fontFamilies, activeButtonStyle } = useTheme();
  const [hashExpanded, setHashExpanded] = useState(false);
  const [citeOpen, setCiteOpen] = useState(false);
  const mla = citations?.mla;
  const chicago = citations?.chicago;
  const apa = citations?.apa;
  const hasCitation = Boolean(citation?.trim()) || citationStyles({ citation, citations: citations ? { mla, chicago, apa } : undefined }).length > 0;
  const recordCite = useMemo(
    () => citeRecord({ citation, citations: citations ? { mla, chicago, apa } : undefined }),
    [citation, mla, chicago, apa],
  );
  const [statusFeedback, setStatusFeedback] = useState<string | null>(null);

  const allowedSourceUrl =
    archiveUrl && isAllowedExternalUrl(archiveUrl) ? archiveUrl : null;

  const cleanSlug = slug?.trim() || "";
  let candidateShareUrl: string | null = canonicalUrl?.trim() || null;
  if (!candidateShareUrl && cleanSlug) {
    try {
      candidateShareUrl = resolveLibraryUrl(`/library/${encodeURIComponent(cleanSlug)}/`);
    } catch {
      candidateShareUrl = null;
    }
  }
  const shareUrl =
    candidateShareUrl && isAllowedExternalUrl(candidateShareUrl)
      ? candidateShareUrl
      : null;

  const snapshot = file?.snapshot ?? null;
  const snapshotPageUrl = snapshot?.page_url?.trim() || "";
  const allowedSnapshotUrl =
    snapshotPageUrl && isAllowedExternalUrl(snapshotPageUrl)
      ? snapshotPageUrl
      : null;

  const hasDerivativeDiff = Boolean(
    file?.view_sha256 &&
      file.sha256 &&
      file.view_sha256.trim().toLowerCase() !== file.sha256.trim().toLowerCase(),
  );

  const handleShareText = async (message: string, feedbackLabel: string) => {
    try {
      await Share.share({ message });
      setStatusFeedback(feedbackLabel);
    } catch {
      setStatusFeedback("Unable to open share sheet");
    }
  };

  const handleShareRecordUrl = async (url: string) => {
    try {
      await Share.share({
        message: url,
        url,
        ...(title ? { title } : {}),
      });
      setStatusFeedback("Record link ready to share");
    } catch {
      setStatusFeedback("Unable to open share sheet");
    }
  };

  return (
    <View
      style={[
        styles.container,
        {
          backgroundColor: colors.surface,
          borderColor: colors.rule,
          borderRadius: radii.radius,
        },
      ]}
    >
      {showTop ? (
      <>
      <View style={styles.eyebrowRow}>
        {collection ? (
          <View
            style={[
              styles.pill,
              {
                backgroundColor: colors["surface-sunk"],
                borderColor: colors.rule,
                borderRadius: radii.radiusPill,
              },
            ]}
          >
            <Text
              style={[
                styles.pillText,
                { color: colors["ink-soft"], fontFamily: fontFamilies.display },
              ]}
            >
              {collection}
            </Text>
          </View>
        ) : null}

        {badge ? (
          <View
            style={[
              styles.pill,
              {
                backgroundColor: status["ok-bg"],
                borderColor: status["ok-border"],
                borderRadius: radii.radiusPill,
              },
            ]}
          >
            <Text
              style={[
                styles.pillText,
                { color: status["ok-ink"], fontFamily: fontFamilies.display },
              ]}
            >
              {badge}
            </Text>
          </View>
        ) : null}
      </View>

      {title ? (
        <Text
          style={[
            styles.title,
            { color: colors.ink, fontFamily: fontFamilies.body },
          ]}
        >
          {title}
        </Text>
      ) : null}

      <View style={styles.metaGrid}>
        {agency ? (
          <Text
            style={[
              styles.metaText,
              { color: colors["ink-soft"], fontFamily: fontFamilies.display },
            ]}
          >
            Agency: {agency}
          </Text>
        ) : null}
        {date ? (
          <Text
            style={[
              styles.metaText,
              { color: colors["ink-soft"], fontFamily: fontFamilies.display },
            ]}
          >
            Date: {date}
          </Text>
        ) : null}
        {verified ? (
          <Text
            style={[
              styles.metaText,
              { color: colors["ink-soft"], fontFamily: fontFamilies.display },
            ]}
          >
            {/^file check/i.test(verified) ? verified : `Verified: ${verified}`}
          </Text>
        ) : null}
      </View>

      </>
      ) : null}

      {showDetails ? (
      <>
      <View style={styles.linkRow}>
        {allowedSourceUrl ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Open the official source in the browser"
            onPress={() => {
              void openExternalUrl(allowedSourceUrl);
            }}
            style={[
              styles.linkButton,
              minTouchTargetStyle,
              {
                borderColor: colors.rule,
                backgroundColor: colors["surface-sunk"],
                borderRadius: radii.radius,
              },
            ]}
          >
            <Text
              style={[
                styles.linkText,
                { color: colors.ink, fontFamily: fontFamilies.display },
              ]}
            >
              Official source
            </Text>
          </Pressable>
        ) : archiveUrl ? (
          <Text
            style={[
              styles.metaText,
              { color: status["warn-ink"], fontFamily: fontFamilies.display },
            ]}
          >
            Official source link blocked by allowlist
          </Text>
        ) : null}

        {shareUrl ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={title ? `Share record link for ${title}` : "Share record link"}
            onPress={() => {
              void handleShareRecordUrl(shareUrl);
            }}
            style={[
              styles.actionBtn,
              minTouchTargetStyle,
              {
                borderColor: colors.rule,
                backgroundColor: colors["surface-sunk"],
                borderRadius: radii.radius,
              },
            ]}
          >
            <Text
              style={[
                styles.actionBtnText,
                { color: colors.ink, fontFamily: fontFamilies.display },
              ]}
            >
              Share record
            </Text>
          </Pressable>
        ) : null}
      </View>

      {snapshot ? (
        <View
          testID="snapshot-handoff"
          style={[
            styles.snapshotBox,
            {
              backgroundColor: colors["surface-sunk"],
              borderColor: colors.rule,
              borderRadius: radii.radius,
            },
          ]}
        >
          <Text
            style={[
              styles.metaText,
              { color: colors.ink, fontFamily: fontFamilies.display },
            ]}
          >
            {`Archived web page (${snapshot.kind.toUpperCase()}${snapshot.captured ? `, captured ${snapshot.captured}` : ""}${snapshot.source ? ` from ${snapshot.source}` : ""}). Opens on Glass Government in your browser.`}
          </Text>
          {allowedSnapshotUrl ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Open archived page in browser"
              onPress={() => {
                void openExternalUrl(allowedSnapshotUrl);
              }}
              style={[
                styles.linkButton,
                minTouchTargetStyle,
                {
                  borderColor: colors.rule,
                  backgroundColor: colors.surface,
                  borderRadius: radii.radius,
                },
              ]}
            >
              <Text
                style={[
                  styles.linkText,
                  { color: colors.ink, fontFamily: fontFamilies.display },
                ]}
              >
                Open archived page in browser
              </Text>
            </Pressable>
          ) : snapshotPageUrl ? (
            <Text
              style={[
                styles.metaText,
                { color: status["warn-ink"], fontFamily: fontFamilies.display },
              ]}
            >
              Archived page link blocked by allowlist
            </Text>
          ) : null}
        </View>
      ) : null}

      {file ? (
        <View
          style={[
            styles.hashSection,
            { borderTopColor: colors.rule },
          ]}
        >
          <View style={styles.hashHeaderRow}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`File check, SHA-256: ${shortHash(file.sha256)}. Shows the full 64-character hash`}
              accessibilityState={{ expanded: hashExpanded }}
              onPress={() => setHashExpanded((prev) => !prev)}
              style={[
                styles.hashButton,
                minTouchTargetStyle,
                {
                  borderColor: colors.rule,
                  backgroundColor: colors["surface-sunk"],
                  borderRadius: radii.radius,
                },
              ]}
            >
              <Text
                style={[
                  styles.hashLabel,
                  { color: colors["ink-soft"], fontFamily: fontFamilies.display },
                ]}
              >
                File check, SHA-256:{" "}
              </Text>
              <Text
                style={[
                  styles.hashValue,
                  { color: colors.ink, fontFamily: fontFamilies.mono },
                ]}
              >
                {shortHash(file.sha256)}
              </Text>
            </Pressable>

            {file.view_sha256 ? (
              <View
                style={[
                  styles.pill,
                  {
                    backgroundColor: hasDerivativeDiff
                      ? status["warn-bg"]
                      : status["ok-bg"],
                    borderColor: hasDerivativeDiff
                      ? status["warn-border"]
                      : status["ok-border"],
                    borderRadius: radii.radiusPill,
                  },
                ]}
              >
                <Text
                  style={[
                    styles.pillText,
                    {
                      color: hasDerivativeDiff ? status["warn-ink"] : status["ok-ink"],
                      fontFamily: fontFamilies.display,
                    },
                  ]}
                >
                  {hasDerivativeDiff
                    ? "Derivative viewing copy"
                    : "Viewing copy matches original"}
                </Text>
              </View>
            ) : null}
          </View>

          {hashExpanded ? (
            <View
              style={[
                styles.hashDetailBox,
                {
                  backgroundColor: colors["surface-sunk"],
                  borderColor: colors.rule,
                  borderRadius: radii.radius,
                },
              ]}
            >
              <Text
                style={[
                  styles.detailHeading,
                  { color: colors["ink-soft"], fontFamily: fontFamilies.display },
                ]}
              >
                Original file SHA-256 (64-char)
              </Text>
              <Text
                selectable
                style={[
                  styles.fullHash,
                  { color: colors.ink, fontFamily: fontFamilies.mono },
                ]}
              >
                {file.sha256}
              </Text>

              {file.view_sha256 ? (
                <>
                  <Text
                    style={[
                      styles.detailHeading,
                      {
                        color: hasDerivativeDiff ? status["warn-ink"] : colors["ink-soft"],
                        fontFamily: fontFamilies.display,
                        marginTop: 8,
                      },
                    ]}
                  >
                    Derivative viewing copy view_sha256
                  </Text>
                  <Text
                    selectable
                    style={[
                      styles.fullHash,
                      { color: colors.ink, fontFamily: fontFamilies.mono },
                    ]}
                  >
                    {file.view_sha256}
                  </Text>
                </>
              ) : null}

              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Copy / Share SHA-256 hash"
                onPress={() => {
                  const text = file.view_sha256
                    ? `Original SHA-256: ${file.sha256}\nDerivative view_sha256: ${file.view_sha256}`
                    : `SHA-256: ${file.sha256}`;
                  void handleShareText(text, "SHA-256 ready to share or copy");
                }}
                style={[
                  styles.actionBtn,
                  minTouchTargetStyle,
                  activeButtonStyle.container,
                  { borderRadius: radii.radius, marginTop: 8 },
                ]}
              >
                <Text
                  style={[
                    styles.actionBtnText,
                    activeButtonStyle.text,
                    { fontFamily: fontFamilies.display },
                  ]}
                >
                  Copy / Share SHA-256
                </Text>
              </Pressable>
            </View>
          ) : null}
        </View>
      ) : null}

      {hasCitation ? (
        <View style={[styles.citationBox, { borderTopColor: colors.rule }]}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Cite"
            accessibilityState={{ expanded: citeOpen }}
            onPress={() => setCiteOpen((v) => !v)}
            style={[
              styles.citationBtn,
              minTouchTargetStyle,
              {
                borderColor: colors.rule,
                backgroundColor: colors["surface-sunk"],
                borderRadius: radii.radius,
              },
            ]}
          >
            <Text
              style={[
                styles.citationBtnText,
                { color: colors.ink, fontFamily: fontFamilies.display },
              ]}
            >
              Cite
            </Text>
          </Pressable>
          {citeOpen ? <CitePanel cite={recordCite} onClose={() => setCiteOpen(false)} /> : null}
        </View>
      ) : null}

      {statusFeedback ? (
        <StatusText
          style={[
            styles.feedback,
            { color: status["ok-ink"], fontFamily: fontFamilies.display },
          ]}
        >
          {statusFeedback}
        </StatusText>
      ) : null}
      </>
      ) : null}
    </View>
  );
}

const baseStyles = StyleSheet.create({
  container: {
    borderWidth: 1,
    padding: 14,
    gap: 10,
  },
  eyebrowRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 6,
  },
  pill: {
    borderWidth: 1,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  pillText: {
    fontSize: 12,
    fontWeight: "600",
  },
  title: {
    fontSize: 20,
    fontWeight: "700",
    lineHeight: 27,
  },
  metaGrid: {
    gap: 4,
  },
  metaText: {
    fontSize: 13,
    lineHeight: 18,
  },
  linkRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: 8,
  },
  linkButton: {
    alignSelf: "flex-start",
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 10,
    justifyContent: "center",
  },
  snapshotBox: {
    borderWidth: 1,
    padding: 12,
    gap: 8,
  },
  linkText: {
    fontSize: 14,
    fontWeight: "700",
  },
  hashSection: {
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: 10,
    gap: 8,
  },
  hashHeaderRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: 8,
  },
  hashButton: {
    flexDirection: "row",
    alignItems: "center",
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  hashLabel: {
    fontSize: 12,
    fontWeight: "600",
  },
  hashValue: {
    fontSize: 12,
  },
  hashDetailBox: {
    borderWidth: 1,
    padding: 12,
    gap: 4,
  },
  detailHeading: {
    fontSize: 12,
    fontWeight: "700",
  },
  fullHash: {
    fontSize: 12,
    lineHeight: 18,
  },
  actionBtn: {
    alignSelf: "flex-start",
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 10,
    justifyContent: "center",
  },
  actionBtnText: {
    fontSize: 13,
    fontWeight: "700",
  },
  citationBox: {
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: 10,
    gap: 8,
  },
  citationBtn: {
    alignSelf: "flex-start",
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 10,
    justifyContent: "center",
  },
  citationBtnText: {
    fontSize: 13,
    fontWeight: "700",
  },
  feedback: {
    fontSize: 12,
    fontWeight: "600",
  },
});
