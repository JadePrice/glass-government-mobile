import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Linking,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";

import { getAppDb } from "../../src/data/db";
import {
  actorName,
  edgeHeadline,
  getPowerMap,
  statusText,
  formatVerifiedDate,
} from "../../src/data/powerMaps";
import { listRecords } from "../../src/data/roomSync";
import { minTouchTargetStyle, useScaledStyles, useTheme } from "../../src/theme/ThemeContext";
import { useLayout } from "../../src/theme/useLayout";
import { useSheetTopInset } from "../../src/theme/useSheetTopInset";
import type { PowerMap, PowerMapEdge, PowerMapEvidence } from "../../src/types/contracts";

function readSlug(): string {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const router = require("expo-router") as {
      useLocalSearchParams?: () => Record<string, string | string[] | undefined>;
    };
    const raw = router?.useLocalSearchParams?.() ?? {};
    const v = Array.isArray(raw.slug) ? raw.slug[0] : raw.slug;
    return v || "";
  } catch {
    return "";
  }
}

function navigateToRecord(slug: string) {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { router } = require("expo-router") as {
      router?: { push: (path: string) => void };
    };
    router?.push(`/record/${encodeURIComponent(slug)}`);
  } catch {
    // No-op outside router runtime
  }
}

/**
 * Evidence links come from the site's own checksum-verified feed, so any
 * https source may open, in the in-app browser (which shows its address).
 */
async function openSource(url: string): Promise<void> {
  if (!/^https:\/\//i.test((url ?? "").trim())) return;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const WebBrowser = require("expo-web-browser") as typeof import("expo-web-browser");
    if (typeof WebBrowser?.openBrowserAsync === "function") {
      await WebBrowser.openBrowserAsync(url);
      return;
    }
  } catch {
    // Fallback below
  }
  await Linking.openURL(url);
}


const TYPE_LABELS: Record<string, string> = {
  agency: "Agencies",
  vendor: "Companies",
  org: "Organizations",
  person: "People",
  program: "Programs and laws",
};

export default function PowerMapScreen() {
  const slug = readSlug();
  const styles = useScaledStyles(baseStyles);
  const { colors, status, radii, fontFamilies, activeButtonStyle, reduceMotion } = useTheme();
  const layout = useLayout();
  const [map, setMap] = useState<PowerMap | null>(null);
  const [roomSlugs, setRoomSlugs] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(true);
  const [party, setParty] = useState<string | null>(null);
  const [openEdge, setOpenEdge] = useState<PowerMapEdge | null>(null);

  useEffect(() => {
    let alive = true;
    void (async () => {
      const db = await getAppDb();
      const [m, records] = await Promise.all([
        getPowerMap(db, slug),
        listRecords(db).catch(() => []),
      ]);
      if (!alive) return;
      setMap(m);
      setRoomSlugs(new Set((Array.isArray(records) ? records : []).map((r) => r.slug)));
    })()
      .catch(() => undefined) // shows "not available" below, instead of loading forever
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [slug]);

  const groups = useMemo(() => {
    if (!map) return [];
    const by = new Map<string, PowerMap["actors"]>();
    for (const a of map.actors) {
      const key = TYPE_LABELS[a.actor_type ?? ""] ? (a.actor_type as string) : "other";
      by.set(key, [...(by.get(key) ?? []), a]);
    }
    const order = [...Object.keys(TYPE_LABELS), "other"];
    return order
      .filter((k) => by.has(k))
      .map((k) => ({
        key: k,
        label: TYPE_LABELS[k] ?? "Other",
        actors: (by.get(k) ?? []).slice().sort((x, y) => x.name.localeCompare(y.name)),
      }));
  }, [map]);

  const edges = useMemo(
    () => (map?.edges ?? []).filter((e) => !party || e.from === party || e.to === party),
    [map, party],
  );

  const toggleParty = useCallback((id: string) => {
    setParty((cur) => (cur === id ? null : id));
  }, []);

  if (loading) {
    return (
      <View style={[styles.center, { backgroundColor: colors["page-bg"] }]}>
        <ActivityIndicator accessibilityLabel="Loading power map" />
      </View>
    );
  }
  if (!map) {
    return (
      <View style={[styles.center, { backgroundColor: colors["page-bg"] }]}>
        <Text style={[styles.body, { color: colors.ink, fontFamily: fontFamilies.body }]}>
          This power map is not available. It may have been taken down on the site.
        </Text>
      </View>
    );
  }

  const nRecords = map.edges.reduce((n, e) => n + e.evidence.length, 0);
  const partyName = party ? actorName(map, party) : "";

  return (
    <View style={{ flex: 1, backgroundColor: colors["page-bg"] }}>
      <ScrollView
        contentContainerStyle={[
          styles.content,
          { maxWidth: layout.proseMaxWidth, width: "100%", alignSelf: "center" },
        ]}
      >
        <Text accessibilityRole="header" style={[styles.title, { color: colors.ink, fontFamily: fontFamilies.display }]}>
          {map.title}
        </Text>
        <Text style={[styles.meta, { color: colors["ink-soft"], fontFamily: fontFamilies.display }]}>
          {map.actors.length} parties, {map.edges.length} connections, {nRecords} quoted records
        </Text>
        {map.description ? (
          <Text style={[styles.body, { color: colors.ink, fontFamily: fontFamilies.body }]}>{map.description}</Text>
        ) : null}
        <Text style={[styles.note, { color: colors["ink-soft"], fontFamily: fontFamilies.body }]}>
          Every connection shown quotes a record that was checked. Tap one to read its records.
        </Text>
        {map.web_url ? (
          <Pressable
            accessibilityRole="link"
            accessibilityLabel={`See the diagram on glassgovernment.org: ${map.title}`}
            onPress={() => void openSource(map.web_url)}
            style={[styles.linkBtn, minTouchTargetStyle]}
          >
            <Text style={[styles.linkText, { color: colors.link, fontFamily: fontFamilies.body }]}>
              See the diagram on glassgovernment.org
            </Text>
          </Pressable>
        ) : null}

        <Text accessibilityRole="header" style={[styles.h2, { color: colors.ink, fontFamily: fontFamilies.display }]}>
          Parties
        </Text>
        <Text style={[styles.note, { color: colors["ink-soft"], fontFamily: fontFamilies.body }]}>
          Choose a party to show only its connections.
        </Text>
        {groups.map((g) => (
          <View key={g.key} style={styles.group}>
            <Text style={[styles.groupLabel, { color: colors["ink-soft"], fontFamily: fontFamilies.display }]}>
              {g.label}
            </Text>
            <View style={styles.chips}>
              {g.actors.map((a) => {
                const on = party === a.id;
                return (
                  <Pressable
                    key={a.id}
                    accessibilityRole="button"
                    accessibilityState={{ selected: on }}
                    accessibilityLabel={on ? `${a.name}, showing only its connections` : `Show only ${a.name}'s connections`}
                    onPress={() => toggleParty(a.id)}
                    style={[
                      styles.chip,
                      minTouchTargetStyle,
                      { borderColor: colors.rule, backgroundColor: colors.surface, borderRadius: radii.radius },
                      on ? activeButtonStyle.container : null,
                    ]}
                  >
                    <Text style={[styles.chipText, { fontFamily: fontFamilies.body }, on ? activeButtonStyle.text : { color: colors.ink }]}>
                      {a.name}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>
        ))}

        <Text accessibilityRole="header" style={[styles.h2, { color: colors.ink, fontFamily: fontFamilies.display }]}>
          {party ? `Connections of ${partyName} (${edges.length})` : `Connections (${edges.length})`}
        </Text>
        {party ? (
          <Pressable
            accessibilityRole="button"
            onPress={() => setParty(null)}
            style={[styles.linkBtn, minTouchTargetStyle]}
          >
            <Text style={[styles.linkText, { color: colors.link, fontFamily: fontFamilies.body }]}>Show all connections</Text>
          </Pressable>
        ) : null}
        {edges.map((e, i) => {
          const headline = edgeHeadline(map, e);
          const st = statusText(e.status);
          const disputed = e.status === "disputed";
          return (
            <Pressable
              key={`${e.from}-${e.to}-${i}`}
              accessibilityRole="button"
              accessibilityLabel={`${headline}. ${st}. ${e.evidence.length} quoted ${e.evidence.length === 1 ? "record" : "records"}.`}
              accessibilityHint="Opens the records behind this connection"
              onPress={() => setOpenEdge(e)}
              style={[
                styles.card,
                minTouchTargetStyle,
                { borderColor: colors.rule, backgroundColor: colors.surface, borderRadius: radii.radius },
              ]}
            >
              <View style={styles.cardHead}>
                <Text style={[styles.cardTitle, { color: colors.ink, fontFamily: fontFamilies.display }]}>{headline}</Text>
                <Text
                  style={[
                    styles.pill,
                    {
                      fontFamily: fontFamilies.display,
                      color: disputed ? status["warn-ink"] : colors["ink-soft"],
                      borderColor: disputed ? status["warn-border"] : colors.rule,
                      backgroundColor: disputed ? status["warn-bg"] : "transparent",
                    },
                  ]}
                >
                  {st}
                </Text>
              </View>
              <Text numberOfLines={3} style={[styles.body, { color: colors.ink, fontFamily: fontFamilies.body }]}>
                {e.label}
              </Text>
              <Text style={[styles.meta, { color: colors["ink-soft"], fontFamily: fontFamilies.display }]}>
                {e.evidence.length} quoted {e.evidence.length === 1 ? "record" : "records"}
              </Text>
            </Pressable>
          );
        })}

        {map.open_questions.length > 0 ? (
          <>
            <Text accessibilityRole="header" style={[styles.h2, { color: colors.ink, fontFamily: fontFamilies.display }]}>
              Open questions
            </Text>
            <Text style={[styles.note, { color: colors["ink-soft"], fontFamily: fontFamilies.body }]}>
              What the records do not answer yet.
            </Text>
            {map.open_questions.map((q, i) => (
              <Text key={i} style={[styles.body, styles.question, { color: colors.ink, fontFamily: fontFamilies.body, borderColor: colors.rule }]}>
                {q.question}
              </Text>
            ))}
          </>
        ) : null}
      </ScrollView>

      <Modal
        visible={openEdge !== null}
        animationType={reduceMotion ? "none" : "slide"}
        presentationStyle="pageSheet"
        onRequestClose={() => setOpenEdge(null)}
      >
        {openEdge ? (
          <EvidenceSheet
            map={map}
            edge={openEdge}
            roomSlugs={roomSlugs}
            onClose={() => setOpenEdge(null)}
            onOpenRecord={(s) => {
              setOpenEdge(null);
              navigateToRecord(s);
            }}
          />
        ) : null}
      </Modal>
    </View>
  );
}

function EvidenceSheet({
  map,
  edge,
  roomSlugs,
  onClose,
  onOpenRecord,
}: {
  map: PowerMap;
  edge: PowerMapEdge;
  roomSlugs: Set<string>;
  onClose: () => void;
  onOpenRecord: (slug: string) => void;
}) {
  const styles = useScaledStyles(baseStyles);
  const { colors, radii, fontFamilies } = useTheme();
  const layout = useLayout();
  const topInset = useSheetTopInset("pageSheet");
  const headline = edgeHeadline(map, edge);

  return (
    <View style={{ flex: 1, backgroundColor: colors["page-bg"], paddingTop: topInset }}>
      <View style={[styles.sheetBar, { borderBottomColor: colors.rule }]}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Done"
          onPress={onClose}
          style={[styles.linkBtn, minTouchTargetStyle]}
        >
          <Text style={[styles.linkText, { color: colors.link, fontFamily: fontFamilies.body }]}>Done</Text>
        </Pressable>
      </View>
      <ScrollView
        contentContainerStyle={[
          styles.content,
          { maxWidth: layout.proseMaxWidth, width: "100%", alignSelf: "center" },
        ]}
      >
        <Text accessibilityRole="header" style={[styles.title, { color: colors.ink, fontFamily: fontFamilies.display }]}>
          {headline}
        </Text>
        <Text style={[styles.meta, { color: colors["ink-soft"], fontFamily: fontFamilies.display }]}>
          {statusText(edge.status)}
        </Text>
        <Text style={[styles.body, { color: colors.ink, fontFamily: fontFamilies.body }]}>{edge.label}</Text>
        <Text accessibilityRole="header" style={[styles.h2, { color: colors.ink, fontFamily: fontFamilies.display }]}>
          Records ({edge.evidence.length})
        </Text>
        {edge.evidence.map((ev, i) => (
          <EvidenceItem
            key={i}
            ev={ev}
            inRoom={!!ev.room_slug && roomSlugs.has(ev.room_slug)}
            onOpenRecord={onOpenRecord}
            borderRadius={radii.radius}
          />
        ))}
      </ScrollView>
    </View>
  );
}

function EvidenceItem({
  ev,
  inRoom,
  onOpenRecord,
  borderRadius,
}: {
  ev: PowerMapEvidence;
  inRoom: boolean;
  onOpenRecord: (slug: string) => void;
  borderRadius: number;
}) {
  const styles = useScaledStyles(baseStyles);
  const { colors, fontFamilies } = useTheme();
  const verified = formatVerifiedDate(ev.verified_at);
  const canOpenSource = /^https:\/\//i.test(ev.url ?? "");

  return (
    <View style={[styles.card, { borderColor: colors.rule, backgroundColor: colors.surface, borderRadius }]}>
      {ev.quote ? (
        <Text
          accessibilityLabel={`Quote: ${ev.quote}`}
          style={[styles.quote, { color: colors.ink, borderLeftColor: colors.rule, fontFamily: fontFamilies.body }]}
        >
          “{ev.quote}”
        </Text>
      ) : null}
      {ev.claim ? (
        <Text style={[styles.body, { color: colors.ink, fontFamily: fontFamilies.body }]}>{ev.claim}</Text>
      ) : null}
      <Text style={[styles.meta, { color: colors["ink-soft"], fontFamily: fontFamilies.display }]}>
        {[ev.citation, ev.locator].filter(Boolean).join(", ")}
      </Text>
      {verified ? (
        <Text style={[styles.meta, { color: colors["ink-soft"], fontFamily: fontFamilies.display }]}>
          Checked {verified}
        </Text>
      ) : null}
      <View style={styles.actions}>
        {inRoom && ev.room_slug ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Open record"
            onPress={() => onOpenRecord(ev.room_slug as string)}
            style={[styles.actionBtn, minTouchTargetStyle, { borderColor: colors.rule, borderRadius }]}
          >
            <Text style={[styles.actionText, { color: colors.ink, fontFamily: fontFamilies.body }]}>Open record</Text>
          </Pressable>
        ) : null}
        {canOpenSource ? (
          <Pressable
            accessibilityRole="link"
            accessibilityLabel={`${inRoom ? "Source on the web" : "Open source"}, ${hostOf(ev.url)}`}
            onPress={() => void openSource(ev.url)}
            style={[styles.actionBtn, minTouchTargetStyle, { borderColor: colors.rule, borderRadius }]}
          >
            <Text style={[styles.actionText, { color: colors.ink, fontFamily: fontFamilies.body }]}>
              {inRoom ? "Source on the web" : "Open source"}
            </Text>
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}

function hostOf(url: string): string {
  const m = /^https?:\/\/([^/]+)/i.exec(url ?? "");
  return m ? m[1].replace(/^www\./, "") : "the web";
}

const baseStyles = StyleSheet.create({
  center: { flex: 1, alignItems: "center", justifyContent: "center", padding: 24 },
  content: { padding: 16, paddingBottom: 48, gap: 10 },
  title: { fontSize: 24, fontWeight: "700", lineHeight: 30 },
  h2: { fontSize: 19, fontWeight: "700", marginTop: 18, lineHeight: 25 },
  body: { fontSize: 16, lineHeight: 23 },
  note: { fontSize: 14, lineHeight: 20 },
  meta: { fontSize: 13, lineHeight: 18 },
  linkBtn: { justifyContent: "center", alignSelf: "flex-start", paddingVertical: 6 },
  linkText: { fontSize: 16, textDecorationLine: "underline" },
  group: { gap: 6 },
  groupLabel: { fontSize: 13, fontWeight: "700", textTransform: "uppercase", letterSpacing: 0.5 },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  chip: { borderWidth: 1, paddingHorizontal: 12, paddingVertical: 8, justifyContent: "center" },
  chipText: { fontSize: 15 },
  card: { borderWidth: 1, padding: 14, gap: 8 },
  cardHead: { flexDirection: "row", alignItems: "flex-start", gap: 8 },
  cardTitle: { flex: 1, fontSize: 17, fontWeight: "700", lineHeight: 23 },
  pill: { fontSize: 12, borderWidth: 1, borderRadius: 999, paddingHorizontal: 8, paddingVertical: 2, overflow: "hidden" },
  question: { borderLeftWidth: 3, paddingLeft: 10 },
  quote: { fontSize: 16, lineHeight: 24, fontStyle: "italic", borderLeftWidth: 3, paddingLeft: 10 },
  actions: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 4 },
  actionBtn: { borderWidth: 1, paddingHorizontal: 14, paddingVertical: 8, justifyContent: "center" },
  actionText: { fontSize: 15, fontWeight: "600" },
  sheetBar: { flexDirection: "row", justifyContent: "flex-end", paddingHorizontal: 16, paddingTop: 8, borderBottomWidth: StyleSheet.hairlineWidth },
});
