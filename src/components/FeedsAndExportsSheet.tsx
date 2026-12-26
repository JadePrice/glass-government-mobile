import React, { useState } from "react";
import { Modal, Pressable, ScrollView, Share, StyleSheet, Text, View } from "react-native";
import { jurisdictionShortName } from "../data/jurisdictionName";
import {
  agendasAtomUrl,
  bodyAtomUrl,
  STATIC_UPSTREAM_FEEDS,
  type UpstreamFeedDescriptor,
} from "../data/feeds";
import { minTouchTargetStyle, useScaledStyles, useTheme } from "../theme/ThemeContext";
import { useSheetTopInset } from "../theme/useSheetTopInset";
import { openAllowedWebsite } from "./WebsiteLink";
import { StatusText } from "./StatusText";

export interface ExportActionItem {
  id: string;
  label: string;
  accessibilityLabel: string;
  onPress: () => Promise<void> | void;
}

export interface FeedsAndExportsSheetProps {
  visible: boolean;
  onClose: () => void;
  jurisdiction?: string;
  bodyName?: string;
  exportActions?: ExportActionItem[];
}

export function FeedsAndExportsSheet({
  visible,
  onClose,
  jurisdiction = "madison",
  bodyName,
  exportActions = [],
}: FeedsAndExportsSheetProps) {
  const styles = useScaledStyles(baseStyles);
  const { colors, status, radii, fontFamilies, activeButtonStyle, reduceMotion } = useTheme();
  const topInset = useSheetTopInset("pageSheet");
  const [notice, setNotice] = useState<string | null>(null);

  const feeds: UpstreamFeedDescriptor[] = [
    {
      id: `agendas-${jurisdiction}`,
      title: `${jurisdictionShortName(jurisdiction)} Agendas Feed (Atom)`,
      kind: "atom",
      url: agendasAtomUrl(jurisdiction),
      summary: "Live Atom feed of new and revised meeting agendas.",
    },
    ...(bodyName
      ? [
          {
            id: `body-${jurisdiction}-${bodyName}`,
            title: `${bodyName} Changes Feed (Atom)`,
            kind: "atom" as const,
            url: bodyAtomUrl(jurisdiction, bodyName),
            summary: "Follow changes for this specific board or committee.",
          },
        ]
      : []),
    ...STATIC_UPSTREAM_FEEDS,
  ];

  const handleShareFeedUrl = async (feed: UpstreamFeedDescriptor) => {
    try {
      await Share.share({
        message: `${feed.title}\n${feed.url}`,
        url: feed.url,
        title: feed.title,
      });
      setNotice(`Shared link for ${feed.title}.`);
    } catch {
      setNotice(`Feed URL: ${feed.url}`);
    }
  };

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
            Feeds and Exports
          </Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Close feeds and exports"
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

        <ScrollView contentContainerStyle={styles.content}>
          {notice ? (
            <StatusText
              style={[
                styles.notice,
                {
                  color: status["ok-ink"],
                  backgroundColor: status["ok-bg"],
                  borderColor: status["ok-border"],
                  borderRadius: radii.radius,
                  fontFamily: fontFamilies.display,
                },
              ]}
            >
              {notice}
            </StatusText>
          ) : null}

          {exportActions.length > 0 ? (
            <View style={styles.section}>
              <Text
                accessibilityRole="header"
                style={[styles.sectionTitle, { color: colors.ink, fontFamily: fontFamilies.display }]}
              >
                Export Current Data
              </Text>
              {exportActions.map((act) => (
                <Pressable
                  key={act.id}
                  accessibilityRole="button"
                  accessibilityLabel={act.accessibilityLabel}
                  onPress={() => {
                    void (async () => {
                      await act.onPress();
                      setNotice(`Prepared ${act.label}.`);
                    })();
                  }}
                  style={[
                    styles.actionBtn,
                    minTouchTargetStyle,
                    activeButtonStyle.container,
                    { borderRadius: radii.radius },
                  ]}
                >
                  <Text
                    style={[
                      styles.actionText,
                      activeButtonStyle.text,
                      { fontFamily: fontFamilies.display },
                    ]}
                  >
                    {act.label}
                  </Text>
                </Pressable>
              ))}
            </View>
          ) : null}

          <View style={styles.section}>
            <Text
              accessibilityRole="header"
              style={[styles.sectionTitle, { color: colors.ink, fontFamily: fontFamilies.display }]}
            >
              Subscribe via .ics Calendar, Atom, or RSS
            </Text>
            {feeds.map((feed) => (
              <View
                key={feed.id}
                style={[
                  styles.feedCard,
                  {
                    backgroundColor: colors.surface,
                    borderColor: colors.rule,
                    borderRadius: radii.radius,
                  },
                ]}
              >
                <Text style={[styles.feedTitle, { color: colors.ink, fontFamily: fontFamilies.body }]}>
                  {feed.title}
                </Text>
                <Text style={[styles.feedSummary, { color: colors["ink-soft"], fontFamily: fontFamilies.body }]}>
                  {feed.summary}
                </Text>
                <Text
                  selectable
                  style={[styles.feedUrl, { color: colors["ink-soft"], fontFamily: fontFamilies.mono }]}
                >
                  {feed.url}
                </Text>
                <View style={styles.feedButtons}>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`Share / Copy URL for ${feed.title}`}
                    onPress={() => {
                      void handleShareFeedUrl(feed);
                    }}
                    style={[
                      styles.feedBtn,
                      minTouchTargetStyle,
                      {
                        borderColor: colors.rule,
                        backgroundColor: colors["surface-sunk"],
                        borderRadius: radii.radius,
                      },
                    ]}
                  >
                    <Text style={[styles.feedBtnText, { color: colors.ink, fontFamily: fontFamilies.display }]}>
                      Share / Copy URL
                    </Text>
                  </Pressable>
                  <Pressable
                    accessibilityRole="link"
                    accessibilityLabel={`Open ${feed.title} in browser`}
                    onPress={() => {
                      void openAllowedWebsite(feed.url);
                    }}
                    style={[
                      styles.feedBtn,
                      minTouchTargetStyle,
                      {
                        borderColor: colors.rule,
                        backgroundColor: colors.surface,
                        borderRadius: radii.radius,
                      },
                    ]}
                  >
                    <Text style={[styles.feedBtnText, { color: colors.link, fontFamily: fontFamilies.display }]}>
                      Open
                    </Text>
                  </Pressable>
                </View>
              </View>
            ))}
          </View>
        </ScrollView>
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
  content: { padding: 14, gap: 16 },
  notice: { borderWidth: 1, padding: 10, fontSize: 13, fontWeight: "700" },
  section: { gap: 10 },
  sectionTitle: { fontSize: 16, fontWeight: "700" },
  actionBtn: {
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 10,
    alignItems: "center",
    justifyContent: "center",
  },
  actionText: { fontSize: 14, fontWeight: "700" },
  feedCard: { borderWidth: 1, padding: 12, gap: 6 },
  feedTitle: { fontSize: 15, fontWeight: "700" },
  feedSummary: { fontSize: 13, lineHeight: 18 },
  feedUrl: { fontSize: 11 },
  feedButtons: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 4 },
  feedBtn: {
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 8,
    alignItems: "center",
    justifyContent: "center",
  },
  feedBtnText: { fontSize: 13, fontWeight: "700" },
});
