import React, { useCallback, useEffect, useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { GapBanner } from "../../../src/components/GapBanner";
import { getAppDb } from "../../../src/data/db";
import { attachmentUri, deleteAttachment, readText, saveAttachment, shareFile, writeExportText } from "../../../src/data/files";
import {
  createDossier,
  deleteDossier,
  exportDossiersJson,
  importDossiersJson,
  listDossierItems,
  listDossiers,
  listStarredBodies,
  removeDossierItem,
  renameDossier,
  toggleStarredBody,
} from "../../../src/data/dossiers";
import { dossierToMarkdownBrief, shareExportText } from "../../../src/data/dataExport";
import { deleteOfflineRecord, getStorageSummary } from "../../../src/data/downloader";
import { jurisdictionName } from "../../../src/data/jurisdictionName";
import { listRecords } from "../../../src/data/roomSync";
import { listFavorites, toggleFavorite } from "../../../src/data/favorites";
import {
  addBusinessDaysIso,
  attachFoiaResponsePdf,
  deleteFoiaRequest,
  listFoiaRequests,
  markFoiaRequestSent,
  type FoiaRequestRow,
} from "../../../src/data/foiaRequests";
import {
  clearSavedSearchBadge,
  listSavedSearches,
  NOT_COUNTED,
  toggleSavedSearch,
  type SavedSearch,
} from "../../../src/data/savedSearches";
import { openRoute, useFocusEffectSafe } from "../../../src/reader/nav";
import { cancelFoiaFollowUp, scheduleFoiaFollowUp } from "../../../src/reminders/foiaFollowUp";
import {
  minTouchTargetStyle,
  useTheme,
  useScaledStyles,
} from "../../../src/theme/ThemeContext";
import type { Dossier, DossierItem, StoredRecord } from "../../../src/types/contracts";
import { StatusText } from "../../../src/components/StatusText";

interface StarredBodyRow {
  jurisdiction: string;
  bodyName: string;
}

function normalizeStarredRows(raw: unknown): StarredBodyRow[] {
  if (!Array.isArray(raw)) return [];
  const out: StarredBodyRow[] = [];
  for (const item of raw) {
    if (typeof item === "string") {
      out.push({ jurisdiction: "madison", bodyName: item });
    } else if (item && typeof item === "object") {
      const obj = item as Record<string, unknown>;
      const bodyName = String(obj.body_name ?? obj.bodyName ?? obj.body ?? "").trim();
      const jurisdiction = String(obj.jurisdiction ?? "madison").trim();
      if (bodyName) {
        out.push({ jurisdiction, bodyName });
      }
    }
  }
  return out;
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 MB";
  const mb = bytes / (1024 * 1024);
  if (mb < 0.1) return `${Math.round(bytes / 1024)} KB`;
  return `${mb.toFixed(1)} MB`;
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

function navigateToDossierItem(item: DossierItem) {
  if (item.tombstone) return;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { router } = require("expo-router") as {
      router?: { push: (path: string) => void };
    };
    if (!router) return;
    const jur = item.jurisdiction || "madison";
    if (item.kind === "record") {
      const pageSuffix = item.page_n ? `?page=${item.page_n}` : "";
      router.push(`/record/${encodeURIComponent(item.target_key)}${pageSuffix}`);
    } else if (item.kind === "meeting") {
      router.push(`/meeting/${encodeURIComponent(jur)}/${encodeURIComponent(item.target_key)}`);
    } else if (item.kind === "matter") {
      router.push(`/matter/${encodeURIComponent(jur)}/${encodeURIComponent(item.target_key)}`);
    }
  } catch {
    // No-op outside router runtime
  }
}

export default function DossiersScreen() {
  const styles = useScaledStyles(baseStyles);
  const { colors, status, radii, fontFamilies, activeButtonStyle } = useTheme();

  const [loading, setLoading] = useState(true);
  const [dossiers, setDossiers] = useState<Dossier[]>([]);
  const [expandedDossierId, setExpandedDossierId] = useState<string | null>(null);
  const [itemsByDossier, setItemsByDossier] = useState<Record<string, DossierItem[]>>({});
  const [newName, setNewName] = useState("");
  const [newDesc, setNewDesc] = useState("");
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameText, setRenameText] = useState("");

  const [starred, setStarred] = useState<StarredBodyRow[]>([]);
  const [downloadedRecords, setDownloadedRecords] = useState<StoredRecord[]>([]);
  const [favoriteRecords, setFavoriteRecords] = useState<StoredRecord[]>([]);
  const [missingPdfId, setMissingPdfId] = useState<string | null>(null);
  const [foiaRequests, setFoiaRequests] = useState<FoiaRequestRow[]>([]);
  const [savedSearches, setSavedSearches] = useState<SavedSearch[]>([]);
  const [storageBytes, setStorageBytes] = useState<number>(0);

  const [feedback, setFeedback] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const db = await getAppDb();
      const [dosList, starredRaw, summary, allRecords, favRows, foiaRows, savedSearchRows] = await Promise.all([
        listDossiers(db),
        listStarredBodies(db),
        getStorageSummary(db),
        listRecords(db),
        listFavorites(db).catch(() => []),
        listFoiaRequests(db).catch(() => []),
        listSavedSearches(db).catch(() => []),
      ]);
      setFoiaRequests(Array.isArray(foiaRows) ? foiaRows : []);
      setSavedSearches(Array.isArray(savedSearchRows) ? savedSearchRows : []);

      const dList = Array.isArray(dosList) ? dosList : [];
      setDossiers(dList);
      setStarred(normalizeStarredRows(starredRaw));

      const recList = Array.isArray(allRecords) ? allRecords : [];
      const verified = recList.filter((r) => r.download_state === "verified");
      setDownloadedRecords(verified);
      const bySlug = new Map(recList.map((r) => [r.slug, r]));
      setFavoriteRecords(
        favRows
          .map((f) => bySlug.get(f.slug))
          .filter((r): r is StoredRecord => Boolean(r)),
      );

      const summaryObj = (summary ?? {}) as Record<string, unknown>;
      const bytes =
        typeof summaryObj.totalBytes === "number"
          ? summaryObj.totalBytes
          : typeof summaryObj.bytes === "number"
            ? summaryObj.bytes
            : verified.reduce((acc, r) => acc + (r.file?.bytes ?? 0), 0);
      setStorageBytes(bytes);

      if (expandedDossierId) {
        const items = await listDossierItems(db, expandedDossierId);
        setItemsByDossier((prev) => ({
          ...prev,
          [expandedDossierId]: Array.isArray(items) ? items : [],
        }));
      }
    } finally {
      setLoading(false);
    }
  }, [expandedDossierId]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  // Tabs stay mounted: files saved from a record after this tab first loaded
  // only show up if the tab re-reads when it comes back into view.
  useFocusEffectSafe(
    useCallback(() => {
      void loadAll();
    }, [loadAll]),
  );

  const handleToggleExpand = async (dossierId: string) => {
    if (expandedDossierId === dossierId) {
      setExpandedDossierId(null);
      return;
    }
    setExpandedDossierId(dossierId);
    const db = await getAppDb();
    const items = await listDossierItems(db, dossierId);
    setItemsByDossier((prev) => ({
      ...prev,
      [dossierId]: Array.isArray(items) ? items : [],
    }));
  };

  const handleCreate = async () => {
    const trimmed = newName.trim();
    if (!trimmed) {
      setFeedback("Enter a dossier name.");
      return;
    }
    const db = await getAppDb();
    await createDossier(db, trimmed, newDesc.trim() || undefined);
    setNewName("");
    setNewDesc("");
    setFeedback(`Created dossier "${trimmed}".`);
    await loadAll();
  };

  const handleRename = async (id: string) => {
    const trimmed = renameText.trim();
    if (!trimmed) return;
    const db = await getAppDb();
    await renameDossier(db, id, trimmed);
    setRenamingId(null);
    setRenameText("");
    setFeedback(`Renamed dossier to "${trimmed}".`);
    await loadAll();
  };

  const handleDeleteDossier = async (id: string, name: string) => {
    const db = await getAppDb();
    await deleteDossier(db, id);
    if (expandedDossierId === id) {
      setExpandedDossierId(null);
    }
    setFeedback(`Deleted dossier "${name}".`);
    await loadAll();
  };

  const handleRemoveItem = async (dossierId: string, itemId: string) => {
    const db = await getAppDb();
    await removeDossierItem(db, itemId);
    const items = await listDossierItems(db, dossierId);
    setItemsByDossier((prev) => ({
      ...prev,
      [dossierId]: Array.isArray(items) ? items : [],
    }));
  };

  const handleExport = async () => {
    try {
      const db = await getAppDb();
      const raw = await exportDossiersJson(db);
      const jsonText = typeof raw === "string" ? raw : JSON.stringify(raw, null, 2);

      try {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        const Sharing = require("expo-sharing") as typeof import("expo-sharing");
        if (typeof Sharing?.isAvailableAsync === "function" && (await Sharing.isAvailableAsync())) {
          const fileUri = await writeExportText("glass-government-dossiers.json", jsonText);
          await Sharing.shareAsync(fileUri, { mimeType: "application/json" });
          setFeedback("Dossiers JSON exported.");
          return;
        }
      } catch {
        // Fallback to Share API
      }

      await Share.share({ message: jsonText, title: "Glass Government Dossiers JSON" });
      setFeedback("Dossiers JSON ready to share.");
    } catch {
      setFeedback("Could not export dossiers.");
    }
  };

  const handleImport = async () => {
    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const DocumentPicker = require("expo-document-picker") as typeof import("expo-document-picker");
      const picked = await DocumentPicker.getDocumentAsync({
        type: ["application/json", "text/plain"],
        copyToCacheDirectory: true,
      });
      if (picked.canceled || !picked.assets?.[0]?.uri) {
        return;
      }
      const rawJson = await readText(picked.assets[0].uri);
      const db = await getAppDb();
      await importDossiersJson(db, rawJson);
      setFeedback("Imported dossiers from JSON file.");
      await loadAll();
    } catch {
      setFeedback("Could not import dossiers JSON. Check file format and permissions.");
    }
  };

  return (
    <View style={[styles.screen, { backgroundColor: colors["page-bg"] }]}>
      <ScrollView
        contentContainerStyle={styles.content}
        // Keep the buttons reachable while the keyboard is open.
        automaticallyAdjustKeyboardInsets
        keyboardDismissMode="on-drag"
        keyboardShouldPersistTaps="handled"
      >
        {feedback ? (
          <View
            style={[
              styles.feedbackBox,
              {
                backgroundColor: status["ok-bg"],
                borderColor: status["ok-border"],
                borderRadius: radii.radius,
              },
            ]}
          >
            <StatusText
              style={[
                styles.feedbackText,
                { color: status["ok-ink"], fontFamily: fontFamilies.display },
              ]}
            >
              {feedback}
            </StatusText>
          </View>
        ) : null}

        {/* Dossiers CRUD */}
        <View
          style={[
            styles.card,
            {
              backgroundColor: colors.surface,
              borderColor: colors.rule,
              borderRadius: radii.radius,
            },
          ]}
        >
          <Text
            style={[
              styles.sectionHeading,
              { color: colors.ink, fontFamily: fontFamilies.display },
            ]}
          >
            Research Dossiers
          </Text>

          <View style={styles.createForm}>
            <TextInput
              value={newName}
              onChangeText={setNewName}
              placeholder="New dossier name"
              placeholderTextColor={colors["ink-soft"]}
              returnKeyType="done"
              onSubmitEditing={() => {
                void handleCreate();
              }}
              accessibilityLabel="New dossier name"
              style={[
                styles.input,
                minTouchTargetStyle,
                {
                  color: colors.ink,
                  borderColor: colors.rule,
                  backgroundColor: colors["surface-sunk"],
                  borderRadius: radii.radius,
                  fontFamily: fontFamilies.display,
                },
              ]}
            />
            <TextInput
              value={newDesc}
              onChangeText={setNewDesc}
              placeholder="Optional note or topic description"
              placeholderTextColor={colors["ink-soft"]}
              returnKeyType="done"
              onSubmitEditing={() => {
                void handleCreate();
              }}
              accessibilityLabel="Optional dossier description"
              style={[
                styles.input,
                minTouchTargetStyle,
                {
                  color: colors.ink,
                  borderColor: colors.rule,
                  backgroundColor: colors["surface-sunk"],
                  borderRadius: radii.radius,
                  fontFamily: fontFamilies.display,
                },
              ]}
            />
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Create dossier"
              onPress={() => {
                void handleCreate();
              }}
              style={[
                styles.primaryBtn,
                minTouchTargetStyle,
                activeButtonStyle.container,
                { borderRadius: radii.radius },
              ]}
            >
              <Text
                style={[
                  styles.primaryBtnText,
                  activeButtonStyle.text,
                  { fontFamily: fontFamilies.display },
                ]}
              >
                Create dossier
              </Text>
            </Pressable>
          </View>

          {loading ? (
            <ActivityIndicator color={colors.ink} />
          ) : dossiers.length === 0 ? (
            <GapBanner
              kind="none_listed"
              subject="Dossiers"
              reason="No local dossiers created yet. Create one above to collect records, meetings, and matters."
            />
          ) : (
            dossiers.map((dossier) => {
              const isExpanded = expandedDossierId === dossier.id;
              const items = itemsByDossier[dossier.id] ?? [];

              return (
                <View
                  key={dossier.id}
                  style={[
                    styles.dossierCard,
                    {
                      borderColor: colors.rule,
                      backgroundColor: colors["surface-sunk"],
                      borderRadius: radii.radius,
                    },
                  ]}
                >
                  <View style={styles.dossierTop}>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`Toggle dossier ${dossier.name}`}
                      accessibilityState={{ expanded: isExpanded }}
                      onPress={() => {
                        void handleToggleExpand(dossier.id);
                      }}
                      style={[styles.dossierTitleBtn, minTouchTargetStyle]}
                    >
                      <Text
                        style={[
                          styles.dossierName,
                          { color: colors.ink, fontFamily: fontFamilies.body },
                        ]}
                      >
                        {dossier.name}
                      </Text>
                      {dossier.description ? (
                        <Text
                          style={[
                            styles.dossierDesc,
                            { color: colors["ink-soft"], fontFamily: fontFamilies.body },
                          ]}
                        >
                          {dossier.description}
                        </Text>
                      ) : null}
                    </Pressable>

                    <View style={styles.dossierActions}>
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={`Export brief for ${dossier.name}`}
                        onPress={() => {
                          void (async () => {
                            const db = await getAppDb();
                            const allRecs = await listRecords(db).catch(() => []);
                            const bySlug = new Map(allRecs.map((r) => [r.slug, r]));
                            const md = dossierToMarkdownBrief(dossier, items, bySlug);
                            const safeName = dossier.name.toLowerCase().replace(/[^a-z0-9]+/g, "-") || "dossier";
                            await shareExportText(`${safeName}-brief.md`, md, "text/markdown", dossier.name);
                          })();
                        }}
                        style={[
                          styles.smallBtn,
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
                            styles.smallBtnText,
                            { color: colors.link, fontFamily: fontFamilies.display },
                          ]}
                        >
                          Export Brief
                        </Text>
                      </Pressable>

                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={`Rename ${dossier.name}`}
                        onPress={() => {
                          setRenamingId(dossier.id);
                          setRenameText(dossier.name);
                        }}
                        style={[
                          styles.smallBtn,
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
                            styles.smallBtnText,
                            { color: colors.ink, fontFamily: fontFamilies.display },
                          ]}
                        >
                          Rename
                        </Text>
                      </Pressable>

                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={`Delete ${dossier.name}`}
                        onPress={() => {
                          void handleDeleteDossier(dossier.id, dossier.name);
                        }}
                        style={[
                          styles.smallBtn,
                          minTouchTargetStyle,
                          {
                            borderColor: status["bad-border"],
                            backgroundColor: status["bad-bg"],
                            borderRadius: radii.radius,
                          },
                        ]}
                      >
                        <Text
                          style={[
                            styles.smallBtnText,
                            { color: status["bad-ink"], fontFamily: fontFamilies.display },
                          ]}
                        >
                          Delete
                        </Text>
                      </Pressable>
                    </View>
                  </View>

                  {renamingId === dossier.id ? (
                    <View style={styles.renameRow}>
                      <TextInput
                        value={renameText}
                        onChangeText={setRenameText}
                        returnKeyType="done"
                        onSubmitEditing={() => {
                          void handleRename(dossier.id);
                        }}
                        accessibilityLabel="Rename dossier input"
                        style={[
                          styles.renameInput,
                          minTouchTargetStyle,
                          {
                            color: colors.ink,
                            borderColor: colors.rule,
                            backgroundColor: colors.surface,
                            borderRadius: radii.radius,
                            fontFamily: fontFamilies.display,
                          },
                        ]}
                      />
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel="Save dossier name"
                        onPress={() => {
                          void handleRename(dossier.id);
                        }}
                        style={[
                          styles.smallBtn,
                          minTouchTargetStyle,
                          activeButtonStyle.container,
                          { borderRadius: radii.radius },
                        ]}
                      >
                        <Text
                          style={[
                            styles.smallBtnText,
                            activeButtonStyle.text,
                            { fontFamily: fontFamilies.display },
                          ]}
                        >
                          Save
                        </Text>
                      </Pressable>
                    </View>
                  ) : null}

                  {isExpanded ? (
                    <View style={[styles.itemsList, { borderTopColor: colors.rule }]}>
                      {items.length === 0 ? (
                        <GapBanner
                          kind="none_listed"
                          subject="Saved items"
                          reason="This dossier has no saved records, meetings, or matters yet."
                        />
                      ) : (
                        items.map((item) => {
                          const isRetracted = Boolean(item.tombstone);
                          return (
                            <View
                              key={item.id}
                              style={[
                                styles.itemRow,
                                {
                                  borderColor: isRetracted
                                    ? status["warn-border"]
                                    : colors.rule,
                                  backgroundColor: isRetracted
                                    ? status["warn-bg"]
                                    : colors.surface,
                                  borderRadius: radii.radius,
                                },
                              ]}
                            >
                              <Pressable
                                accessibilityRole="button"
                                accessibilityLabel={
                                  isRetracted
                                    ? `Retracted item: ${item.title_snapshot}`
                                    : `Open ${item.kind}: ${item.title_snapshot}`
                                }
                                accessibilityState={{ disabled: isRetracted }}
                                disabled={isRetracted}
                                onPress={() => navigateToDossierItem(item)}
                                style={[styles.itemMain, minTouchTargetStyle]}
                              >
                                <Text
                                  style={[
                                    styles.itemKind,
                                    {
                                      color: isRetracted
                                        ? status["warn-ink"]
                                        : colors["ink-soft"],
                                      fontFamily: fontFamilies.display,
                                    },
                                  ]}
                                >
                                  {item.kind.toUpperCase()}
                                  {item.page_n ? ` • p. ${item.page_n}` : ""}
                                </Text>
                                <Text
                                  style={[
                                    styles.itemTitle,
                                    {
                                      color: colors.ink,
                                      fontFamily: fontFamilies.body,
                                    },
                                  ]}
                                >
                                  {item.title_snapshot}
                                </Text>
                                {isRetracted ? (
                                  <Text
                                    style={[
                                      styles.tombstoneText,
                                      {
                                        color: status["warn-ink"],
                                        fontFamily: fontFamilies.display,
                                      },
                                    ]}
                                  >
                                    Retracted from Reading Room: {item.tombstone}
                                  </Text>
                                ) : null}
                              </Pressable>

                              <Pressable
                                accessibilityRole="button"
                                accessibilityLabel={`Remove ${item.title_snapshot} from dossier`}
                                onPress={() => {
                                  void handleRemoveItem(dossier.id, item.id);
                                }}
                                style={[
                                  styles.smallBtn,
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
                                    styles.smallBtnText,
                                    { color: colors.ink, fontFamily: fontFamilies.display },
                                  ]}
                                >
                                  Remove
                                </Text>
                              </Pressable>
                            </View>
                          );
                        })
                      )}
                    </View>
                  ) : null}
                </View>
              );
            })
          )}

          <View style={styles.exportRow}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Export JSON of your dossiers"
              onPress={() => {
                void handleExport();
              }}
              style={[
                styles.secondaryBtn,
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
                  styles.secondaryBtnText,
                  { color: colors.ink, fontFamily: fontFamilies.display },
                ]}
              >
                Export JSON
              </Text>
            </Pressable>

            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Import JSON of dossiers"
              onPress={() => {
                void handleImport();
              }}
              style={[
                styles.secondaryBtn,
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
                  styles.secondaryBtnText,
                  { color: colors.ink, fontFamily: fontFamilies.display },
                ]}
              >
                Import JSON
              </Text>
            </Pressable>
          </View>
        </View>

        {/* Favorites */}
        <View
          style={[
            styles.card,
            {
              backgroundColor: colors.surface,
              borderColor: colors.rule,
              borderRadius: radii.radius,
            },
          ]}
        >
          <Text
            accessibilityRole="header"
            style={[
              styles.sectionHeading,
              { color: colors.ink, fontFamily: fontFamilies.display },
            ]}
          >
            Favorites
          </Text>
          {favoriteRecords.length === 0 ? (
            <GapBanner
              kind="none_listed"
              subject="Favorites"
              reason="No favorites yet. Open a record and tap Favorite to keep it here."
            />
          ) : (
            favoriteRecords.map((r) => (
              <View
                key={r.slug}
                style={[styles.starredRow, { borderBottomColor: colors.rule }]}
              >
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Open record ${r.title}, ${r.agency || "archive record"}`}
                  onPress={() => navigateToRecord(r.slug)}
                  style={[styles.starredInfo, minTouchTargetStyle]}
                >
                  <Text
                    style={[styles.starredName, { color: colors.ink, fontFamily: fontFamilies.body }]}
                  >
                    {r.title}
                  </Text>
                  {r.agency ? (
                    <Text
                      style={[
                        styles.starredJur,
                        { color: colors["ink-soft"], fontFamily: fontFamilies.display },
                      ]}
                    >
                      {r.agency}
                    </Text>
                  ) : null}
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Remove ${r.title} from Favorites`}
                  onPress={async () => {
                    const db = await getAppDb();
                    await toggleFavorite(db, r.slug);
                    await loadAll();
                  }}
                  style={[
                    styles.smallBtn,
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
                      styles.smallBtnText,
                      { color: colors.ink, fontFamily: fontFamilies.display },
                    ]}
                  >
                    Remove
                  </Text>
                </Pressable>
              </View>
            ))
          )}
        </View>

        {/* Records Requests */}
        <View
          style={[
            styles.card,
            {
              backgroundColor: colors.surface,
              borderColor: colors.rule,
              borderRadius: radii.radius,
            },
          ]}
        >
          <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
            <Text
              accessibilityRole="header"
              style={[styles.sectionHeading, { color: colors.ink, fontFamily: fontFamilies.display }]}
            >
              Records Requests
            </Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="New Request for open records"
              onPress={() => openRoute("/request/new")}
              style={[
                styles.smallBtn,
                minTouchTargetStyle,
                activeButtonStyle.container,
                { borderRadius: radii.radius },
              ]}
            >
              <Text style={[styles.smallBtnText, activeButtonStyle.text, { fontFamily: fontFamilies.display }]}>
                New Request
              </Text>
            </Pressable>
          </View>
          {foiaRequests.length === 0 ? (
            <GapBanner
              kind="none_listed"
              subject="Records requests"
              reason="No open records requests drafted yet. Tap New Request or draft one from any meeting."
            />
          ) : (
            foiaRequests.map((req) => (
              <View key={req.id} style={[styles.starredRow, { borderBottomColor: colors.rule }]}>
                <View style={styles.starredInfo}>
                  <Text style={[styles.starredName, { color: colors.ink, fontFamily: fontFamilies.body }]}>
                    {req.subject}
                  </Text>
                  <Text style={[styles.starredJur, { color: colors["ink-soft"], fontFamily: fontFamilies.display }]}>
                    {[req.agency_name, req.status.toUpperCase(), req.follow_up_at ? `Follow up ${req.follow_up_at.slice(0, 10)}` : null]
                      .filter(Boolean)
                      .join(" · ")}
                  </Text>
                </View>
                <View style={styles.dossierActions}>
                  {req.status === "draft" ? (
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`Mark sent: ${req.subject}`}
                      onPress={() => {
                        void (async () => {
                          const db = await getAppDb();
                          const due = addBusinessDaysIso(new Date(), 10);
                          const reminder = await scheduleFoiaFollowUp(req.agency_name, req.subject, due);
                          await markFoiaRequestSent(db, req.id, due, reminder);
                          await loadAll();
                        })();
                      }}
                      style={[
                        styles.smallBtn,
                        minTouchTargetStyle,
                        { borderColor: colors.rule, backgroundColor: colors.surface, borderRadius: radii.radius },
                      ]}
                    >
                      <Text style={[styles.smallBtnText, { color: colors.ink, fontFamily: fontFamilies.display }]}>
                        Mark sent
                      </Text>
                    </Pressable>
                  ) : null}
                  {req.attached_pdf_uri ? (
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`${missingPdfId === req.id ? "PDF missing, attach it again" : "Open PDF"}: response to ${req.subject}`}
                      onPress={() => {
                        void (async () => {
                          const uri = await attachmentUri(req.attached_pdf_uri!).catch(() => null);
                          if (uri) await shareFile(uri, { mimeType: "application/pdf", title: req.subject });
                          else setMissingPdfId(req.id);
                        })();
                      }}
                      style={[
                        styles.smallBtn,
                        minTouchTargetStyle,
                        { borderColor: colors.rule, backgroundColor: colors.surface, borderRadius: radii.radius },
                      ]}
                    >
                      <Text style={[styles.smallBtnText, { color: colors.link, fontFamily: fontFamilies.display }]}>
                        {missingPdfId === req.id ? "PDF missing, attach it again" : "Open PDF"}
                      </Text>
                    </Pressable>
                  ) : null}
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`${req.attached_pdf_uri ? "Replace PDF" : "Attach PDF"}: response to ${req.subject}`}
                    onPress={() => {
                      void (async () => {
                        try {
                          // eslint-disable-next-line @typescript-eslint/no-require-imports
                          const DocumentPicker = require("expo-document-picker") as typeof import("expo-document-picker");
                          const picked = await DocumentPicker.getDocumentAsync({ type: ["application/pdf"], copyToCacheDirectory: true });
                          if (picked.canceled || !picked.assets?.[0]?.uri) return;
                          const db = await getAppDb();
                          const kept = await saveAttachment(picked.assets[0].uri, req.id);
                          await attachFoiaResponsePdf(db, req.id, kept);
                          await cancelFoiaFollowUp(req.notification_id); // they answered
                          await loadAll();
                        } catch {
                          // Ignore outside native picker
                        }
                      })();
                    }}
                    style={[
                      styles.smallBtn,
                      minTouchTargetStyle,
                      { borderColor: colors.rule, backgroundColor: colors.surface, borderRadius: radii.radius },
                    ]}
                  >
                    <Text style={[styles.smallBtnText, { color: colors.link, fontFamily: fontFamilies.display }]}>
                      {req.attached_pdf_uri ? "Replace PDF" : "Attach PDF"}
                    </Text>
                  </Pressable>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`Delete request ${req.subject}`}
                    onPress={() => {
                      void (async () => {
                        const db = await getAppDb();
                        await cancelFoiaFollowUp(req.notification_id);
                        if (req.attached_pdf_uri) await deleteAttachment(req.attached_pdf_uri);
                        await deleteFoiaRequest(db, req.id);
                        await loadAll();
                      })();
                    }}
                    style={[
                      styles.smallBtn,
                      minTouchTargetStyle,
                      { borderColor: status["bad-border"], backgroundColor: status["bad-bg"], borderRadius: radii.radius },
                    ]}
                  >
                    <Text style={[styles.smallBtnText, { color: status["bad-ink"], fontFamily: fontFamilies.display }]}>
                      Delete
                    </Text>
                  </Pressable>
                </View>
              </View>
            ))
          )}
        </View>

        {/* Watched Searches */}
        <View
          style={[
            styles.card,
            {
              backgroundColor: colors.surface,
              borderColor: colors.rule,
              borderRadius: radii.radius,
            },
          ]}
        >
          <Text
            accessibilityRole="header"
            style={[styles.sectionHeading, { color: colors.ink, fontFamily: fontFamilies.display }]}
          >
            Watched Searches
          </Text>
          {savedSearches.length === 0 ? (
            <GapBanner
              kind="none_listed"
              subject="Watched searches"
              reason="No watched searches yet. Tap Watch next to any query on the Search tab."
            />
          ) : (
            savedSearches.map((ws) => (
              <View key={ws.query} style={[styles.starredRow, { borderBottomColor: colors.rule }]}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Open watched search ${ws.query}${ws.new_count > 0 ? `, ${ws.new_count} new` : ""}`}
                  onPress={() => {
                    void (async () => {
                      const db = await getAppDb();
                      await clearSavedSearchBadge(db, ws.query);
                      openRoute(`/(tabs)/search?q=${encodeURIComponent(ws.query)}`);
                    })();
                  }}
                  style={[styles.starredInfo, minTouchTargetStyle, { justifyContent: "center" }]}
                >
                  <Text style={[styles.starredName, { color: colors.ink, fontFamily: fontFamilies.body }]}>
                    {ws.query}
                    {ws.new_count > 0 ? ` · ${ws.new_count} new` : ""}
                  </Text>
                  <Text style={[styles.starredJur, { color: colors["ink-soft"], fontFamily: fontFamilies.display }]}>
                    {ws.last_count === NOT_COUNTED
                      ? ws.scope.toUpperCase()
                      : `${ws.scope.toUpperCase()} · ${ws.last_count} matches`}
                  </Text>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Unwatch ${ws.query}`}
                  onPress={() => {
                    void (async () => {
                      const db = await getAppDb();
                      await toggleSavedSearch(db, ws.query, ws.scope);
                      await loadAll();
                    })();
                  }}
                  style={[
                    styles.smallBtn,
                    minTouchTargetStyle,
                    { borderColor: colors.rule, backgroundColor: colors.surface, borderRadius: radii.radius },
                  ]}
                >
                  <Text style={[styles.smallBtnText, { color: colors.ink, fontFamily: fontFamilies.display }]}>
                    Unwatch
                  </Text>
                </Pressable>
              </View>
            ))
          )}
        </View>

        {/* Starred Bodies */}
        <View
          style={[
            styles.card,
            {
              backgroundColor: colors.surface,
              borderColor: colors.rule,
              borderRadius: radii.radius,
            },
          ]}
        >
          <Text
            style={[
              styles.sectionHeading,
              { color: colors.ink, fontFamily: fontFamilies.display },
            ]}
          >
            Starred Bodies
          </Text>
          {starred.length === 0 ? (
            <GapBanner
              kind="none_listed"
              subject="Starred bodies"
              reason="No public bodies starred yet. Star committees from the Meetings tab."
            />
          ) : (
            starred.map((s) => (
              <View
                key={`${s.jurisdiction}-${s.bodyName}`}
                style={[
                  styles.starredRow,
                  { borderBottomColor: colors.rule },
                ]}
              >
                <View style={styles.starredInfo}>
                  <Text
                    style={[
                      styles.starredName,
                      { color: colors.ink, fontFamily: fontFamilies.body },
                    ]}
                  >
                    {s.bodyName}
                  </Text>
                  <Text
                    style={[
                      styles.starredJur,
                      { color: colors["ink-soft"], fontFamily: fontFamilies.display },
                    ]}
                  >
                    {jurisdictionName(s.jurisdiction)}
                  </Text>
                </View>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Unstar ${s.bodyName}`}
                  onPress={async () => {
                    const db = await getAppDb();
                    await toggleStarredBody(db, s.jurisdiction, s.bodyName);
                    await loadAll();
                  }}
                  style={[
                    styles.smallBtn,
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
                      styles.smallBtnText,
                      { color: colors.ink, fontFamily: fontFamilies.display },
                    ]}
                  >
                    Unstar
                  </Text>
                </Pressable>
              </View>
            ))
          )}
        </View>

        {/* Offline Storage */}
        <View
          style={[
            styles.card,
            {
              backgroundColor: colors.surface,
              borderColor: colors.rule,
              borderRadius: radii.radius,
            },
          ]}
        >
          <Text
            style={[
              styles.sectionHeading,
              { color: colors.ink, fontFamily: fontFamilies.display },
            ]}
          >
            Offline Storage ({downloadedRecords.length} {downloadedRecords.length === 1 ? "file" : "files"} • {formatBytes(storageBytes)})
          </Text>
          {downloadedRecords.length === 0 ? (
            <GapBanner
              kind="none_listed"
              subject="Offline downloads"
              reason="No PDF files are stored offline on this device."
            />
          ) : (
            downloadedRecords.map((rec) => (
              <View
                key={rec.slug}
                style={[
                  styles.starredRow,
                  { borderBottomColor: colors.rule },
                ]}
              >
                <View style={styles.starredInfo}>
                  <Text
                    style={[
                      styles.starredName,
                      { color: colors.ink, fontFamily: fontFamilies.body },
                    ]}
                  >
                    {rec.title}
                  </Text>
                  <Text
                    style={[
                      styles.starredJur,
                      { color: colors["ink-soft"], fontFamily: fontFamilies.display },
                    ]}
                  >
                    {formatBytes(rec.file?.bytes ?? 0)} • SHA-256 verified
                  </Text>
                </View>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Delete offline download for ${rec.title}`}
                  onPress={async () => {
                    const db = await getAppDb();
                    await deleteOfflineRecord(db, rec.slug);
                    setFeedback(`Removed offline file for "${rec.title}".`);
                    await loadAll();
                  }}
                  style={[
                    styles.smallBtn,
                    minTouchTargetStyle,
                    {
                      borderColor: status["bad-border"],
                      backgroundColor: status["bad-bg"],
                      borderRadius: radii.radius,
                    },
                  ]}
                >
                  <Text
                    style={[
                      styles.smallBtnText,
                      { color: status["bad-ink"], fontFamily: fontFamilies.display },
                    ]}
                  >
                    Delete
                  </Text>
                </Pressable>
              </View>
            ))
          )}
        </View>

        {/* About & Verification */}
        <View
          style={[
            styles.card,
            {
              backgroundColor: colors.surface,
              borderColor: colors.rule,
              borderRadius: radii.radius,
            },
          ]}
        >
          <Text
            style={[
              styles.sectionHeading,
              { color: colors.ink, fontFamily: fontFamilies.display },
            ]}
          >
            About & Independence
          </Text>
          <Text
            style={[
              styles.aboutBody,
              { color: colors["ink-soft"], fontFamily: fontFamilies.body },
            ]}
          >
            Glass Government is an independent civic transparency project and is not an official government website or agency portal.
          </Text>
          <Text
            style={[
              styles.aboutBody,
              { color: colors["ink-soft"], fontFamily: fontFamilies.body },
            ]}
          >
            Zero-tracking policy: no analytics, crash telemetry, or third-party ad SDKs. Network calls are restricted strictly to glassgovernment.org and legis.glassgovernment.org, and downloaded documents are verified locally against published SHA-256 checksums.
          </Text>

          <Text
            style={[
              styles.aboutBody,
              { color: colors["ink-soft"], fontFamily: fontFamilies.body },
            ]}
          >
            To clear everything on this device, use Wipe all local data in Settings.
          </Text>
        </View>
      </ScrollView>

    </View>
  );
}

const baseStyles = StyleSheet.create({
  screen: {
    flex: 1,
  },
  content: {
    padding: 14,
    gap: 14,
  },
  feedbackBox: {
    borderWidth: 1,
    padding: 12,
  },
  feedbackText: {
    fontSize: 13,
    fontWeight: "600",
  },
  card: {
    borderWidth: 1,
    padding: 14,
    gap: 10,
  },
  sectionHeading: {
    fontSize: 16,
    fontWeight: "700",
  },
  createForm: {
    gap: 8,
  },
  input: {
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 15,
  },
  primaryBtn: {
    borderWidth: 1,
    paddingHorizontal: 16,
    paddingVertical: 10,
    alignItems: "center",
    justifyContent: "center",
  },
  primaryBtnText: {
    fontSize: 14,
    fontWeight: "700",
  },
  dossierCard: {
    borderWidth: 1,
    padding: 12,
    gap: 8,
  },
  dossierTop: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "flex-start",
    justifyContent: "space-between",
    gap: 8,
  },
  // The row wraps: at large text sizes the buttons go below the words.
  dossierTitleBtn: {
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: 200,
    justifyContent: "center",
    gap: 2,
  },
  dossierName: {
    fontSize: 16,
    fontWeight: "700",
  },
  dossierDesc: {
    fontSize: 13,
    lineHeight: 18,
  },
  dossierActions: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 6,
  },
  smallBtn: {
    borderWidth: 1,
    paddingHorizontal: 10,
    paddingVertical: 8,
    justifyContent: "center",
    alignItems: "center",
  },
  smallBtnText: {
    fontSize: 12,
    fontWeight: "700",
  },
  renameRow: {
    flexDirection: "row",
    gap: 8,
    alignItems: "center",
  },
  renameInput: {
    flex: 1,
    borderWidth: 1,
    paddingHorizontal: 10,
    paddingVertical: 8,
    fontSize: 14,
  },
  itemsList: {
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: 8,
    gap: 8,
  },
  itemRow: {
    borderWidth: 1,
    padding: 10,
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  itemMain: {
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: 200,
    justifyContent: "center",
    gap: 2,
  },
  itemKind: {
    fontSize: 11,
    fontWeight: "700",
  },
  itemTitle: {
    fontSize: 14,
    fontWeight: "600",
  },
  tombstoneText: {
    fontSize: 12,
    fontWeight: "600",
    marginTop: 2,
  },
  exportRow: {
    flexDirection: "row",
    gap: 10,
    marginTop: 4,
  },
  secondaryBtn: {
    flex: 1,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 10,
    alignItems: "center",
    justifyContent: "center",
  },
  secondaryBtnText: {
    fontSize: 14,
    fontWeight: "700",
  },
  starredRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    justifyContent: "space-between",
    paddingVertical: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
    gap: 8,
  },
  starredInfo: {
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: 200,
    gap: 2,
  },
  starredName: {
    fontSize: 15,
    fontWeight: "600",
  },
  starredJur: {
    fontSize: 12,
  },
  aboutBody: {
    fontSize: 14,
    lineHeight: 20,
  },
});
