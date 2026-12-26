import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AccessibilityInfo,
  ActivityIndicator,
  findNodeHandle,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from "react-native";
import {
  readAloudController,
  type ReadAloudState,
} from "../../src/audio/readAloudController";
import { pagesStartingAt, splitParagraphs } from "../../src/audio/listenFrom";
import type { VoiceOption } from "../../modules/tts-media-session";
import { ContentGate, recordNotice } from "../../src/components/ContentGate";
import { GapBanner } from "../../src/components/GapBanner";
import { ProvenanceHeader } from "../../src/components/ProvenanceHeader";
import {
  ReadAloudBar,
  type ReadAloudVoiceOption,
} from "../../src/components/ReadAloudBar";
import { openReader, useFocusEffectSafe } from "../../src/reader/nav";
import { resolveViewerSource } from "../../src/reader/viewerSource";
import { savedCopyCheckLine, tidyRecordSummary } from "../../src/data/libraryView";
import { getAppDb } from "../../src/data/db";
import { isFavorite, toggleFavorite } from "../../src/data/favorites";
import { renderNavIcon } from "../../src/components/TabletNavRail";
import {
  addToDossier,
  createDossier,
  listDossiers,
} from "../../src/data/dossiers";
import {
  deleteOfflineRecord,
  downloadAndVerifyRecord,
  fetchVerifiedPreview,
  getExistingVerifiedPreview,
  shouldAutoPreview,
  shouldWarnCellular,
  verifyLocalRecordIntegrity,
} from "../../src/data/downloader";
import {
  fetchRecordPages,
  getRecord,
  getRecordPages,
  setLastReadPage,
} from "../../src/data/roomSync";
import { minTouchTargetStyle, useTheme, useScaledStyles } from "../../src/theme/ThemeContext";
import { useLayout } from "../../src/theme/useLayout";
import type {
  Dossier,
  PagesDocument,
  PageTextEntry,
  StoredRecord,
} from "../../src/types/contracts";
import { StatusText } from "../../src/components/StatusText";

type ReaderMode = "document" | "text" | "listen";

function readRouteParams(): { slug: string; initialPage: number | null; initialMode: ReaderMode | null } {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const router = require("expo-router") as {
      useLocalSearchParams?: () => Record<string, string | string[] | undefined>;
    };
    const raw = router?.useLocalSearchParams?.() ?? {};
    const slugVal = Array.isArray(raw.slug) ? raw.slug[0] : raw.slug;
    const pageRaw = Array.isArray(raw.page) ? raw.page[0] : raw.page;
    const parsedPage = pageRaw ? Number.parseInt(pageRaw, 10) : NaN;
    const modeRaw = Array.isArray(raw.mode) ? raw.mode[0] : raw.mode;
    return {
      slug: slugVal || "",
      initialPage: Number.isFinite(parsedPage) && parsedPage > 0 ? parsedPage : null,
      initialMode: modeRaw === "text" || modeRaw === "listen" ? modeRaw : null,
    };
  } catch {
    return { slug: "", initialPage: null, initialMode: null };
  }
}

function normalizePages(raw: unknown): PageTextEntry[] {
  if (!raw) return [];
  if (Array.isArray(raw)) {
    return raw as PageTextEntry[];
  }
  if (typeof raw === "object") {
    const doc = raw as Partial<PagesDocument>;
    if (Array.isArray(doc.pages)) {
      return doc.pages;
    }
  }
  return [];
}

function getSafePdfComponent(): React.ComponentType<Record<string, unknown>> | null {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const mod = require("react-native-pdf") as {
      default?: React.ComponentType<Record<string, unknown>>;
    };
    return mod?.default ?? null;
  } catch {
    return null;
  }
}

function formatMb(bytes: number): string {
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/**
 * The record screen's inline PDF. The page and source go in once, when it
 * mounts (keyed by the file): feeding the reported page back as the `page`
 * prop made the view jump back to it while a pinch was still moving, and a new
 * source object each render is a reload risk. Both showed as flashing.
 */
function RecordPdfPreview({
  Pdf,
  uri,
  startPage,
  onLoadComplete,
  onPageChanged,
  onError,
  style,
}: {
  Pdf: React.ComponentType<Record<string, unknown>>;
  uri: string;
  startPage: number;
  onLoadComplete: (n: number) => void;
  onPageChanged: (n: number) => void;
  onError: () => void;
  style: unknown;
}) {
  const [page] = useState(startPage);
  const source = useMemo(() => ({ uri, cache: false }), [uri]);
  return (
    <Pdf
      source={source}
      page={page}
      onLoadComplete={onLoadComplete}
      onPageChanged={onPageChanged}
      onError={onError}
      style={style}
    />
  );
}

export default function RecordDetailScreen() {
  const styles = useScaledStyles(baseStyles);
  const { height: windowHeight } = useWindowDimensions();
  const layout = useLayout();
  const { slug, initialPage, initialMode } = readRouteParams();
  const { colors, status, radii, fontFamilies, activeButtonStyle, textScale, defaultRecordView, starColor } = useTheme();

  const [loading, setLoading] = useState(true);
  // Focus management: when the full-screen reader closes, a screen reader's
  // focus returns to the button that opened it.
  const readerOpenerRef = useRef<React.ComponentRef<typeof Pressable> | null>(null);
  const returnFocusToOpener = useRef(false);
  useFocusEffectSafe(
    useCallback(() => {
      if (!returnFocusToOpener.current) return;
      returnFocusToOpener.current = false;
      try {
        const node = readerOpenerRef.current ? findNodeHandle(readerOpenerRef.current) : null;
        if (node) AccessibilityInfo.setAccessibilityFocus(node);
      } catch {
        // Not available (tests).
      }
    }, []),
  );
  const [record, setRecord] = useState<StoredRecord | null>(null);
  const [pages, setPages] = useState<PageTextEntry[]>([]);
  const [pagesUnavailableReason, setPagesUnavailableReason] = useState<string | null>(
    null,
  );
  const [mode, setMode] = useState<ReaderMode>(initialMode ?? defaultRecordView);
  const [summaryExpanded, setSummaryExpanded] = useState(false);
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [pdfPageCount, setPdfPageCount] = useState<number>(0);
  const [pdfLoadError, setPdfLoadError] = useState<boolean>(false);
  const [previewBannerDismissed, setPreviewBannerDismissed] = useState<boolean>(false);

  const [textFontSize, setTextFontSize] = useState<number>(16);
  const [pickParagraph, setPickParagraph] = useState(false);
  const [lineHeightScale, setLineHeightScale] = useState<number>(1.55);

  const [downloadBusy, setDownloadBusy] = useState(false);
  const [previewPath, setPreviewPath] = useState<string | null>(null);
  const [previewBusy, setPreviewBusy] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [largeFileModalOpen, setLargeFileModalOpen] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [statusError, setStatusError] = useState<string | null>(null);

  const [favorite, setFavorite] = useState(false);
  const [dossierModalOpen, setDossierModalOpen] = useState(false);
  const [dossiers, setDossiers] = useState<Dossier[]>([]);
  const [newDossierName, setNewDossierName] = useState("");

  // Read Aloud local state mirrored from readAloudController when active
  const [isPlaying, setIsPlaying] = useState(false);
  const [ttsRate, setTtsRate] = useState(1.0);
  const [ttsVoiceName, setTtsVoiceName] = useState<string | null>(null);
  const [ttsVoices, setTtsVoices] = useState<ReadAloudVoiceOption[]>([]);

  const loadRecord = useCallback(async () => {
    if (!slug) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const db = await getAppDb();
      const rec = await getRecord(db, slug);
      setRecord(rec);
      if (!rec) {
        setLoading(false);
        return;
      }

      if (rec.file === null) {
        setMode("text");
      } else if (initialMode) {
        setMode(initialMode);
      }

      const startPage =
        initialPage ?? (rec.last_read_page && rec.last_read_page > 0 ? rec.last_read_page : 1);
      setCurrentPage(startPage);

      let loadedPages = normalizePages(await getRecordPages(db, slug));
      if (loadedPages.length === 0 && rec.pages_url) {
        try {
          const fetched = await fetchRecordPages(db, slug, rec.pages_url);
          loadedPages = normalizePages(fetched);
        } catch {
          setPagesUnavailableReason(
            "Could not fetch extracted page text; connect to sync OCR pages.",
          );
        }
      } else if (!rec.pages_url && loadedPages.length === 0) {
        setPagesUnavailableReason(
          "This document does not have extracted OCR page text (no-OCR PDF).",
        );
      }
      setPages(loadedPages);
    } finally {
      setLoading(false);
    }
  }, [slug, initialPage, initialMode]);

  useEffect(() => {
    void loadRecord();
  }, [loadRecord]);

  useEffect(() => {
    const syncFromState = (state: ReadAloudState | undefined) => {
      if (!state) return;
      if (state.slug && state.slug !== slug) {
        setIsPlaying(false);
        return;
      }
      setIsPlaying(state.status === "playing");
      if (typeof state.rate === "number") {
        setTtsRate(state.rate);
      }
      if (state.slug === slug && typeof state.currentPage === "number" && state.currentPage > 0) {
        setCurrentPage(state.currentPage);
      }
      if (state.status === "error" && state.error) {
        setStatusError(state.error);
      }
    };

    const ctrl = readAloudController as unknown as {
      getState?: () => ReadAloudState;
      subscribe?: (cb: (s: ReadAloudState) => void) => () => void;
      getVoices?: () => Promise<VoiceOption[]>;
    };

    if (typeof ctrl?.getState === "function") {
      syncFromState(ctrl.getState());
    }

    let unsubscribe: (() => void) | undefined;
    if (typeof ctrl?.subscribe === "function") {
      unsubscribe = ctrl.subscribe((state) => {
        syncFromState(state);
      });
    }

    let cancelled = false;
    if (typeof ctrl?.getVoices === "function") {
      void ctrl
        .getVoices()
        .then((rawVoices) => {
          if (cancelled || !Array.isArray(rawVoices)) return;
          const mapped: ReadAloudVoiceOption[] = rawVoices.map((v) => ({
            identifier: v.id,
            name: v.language ? `${v.name} (${v.language})` : v.name,
          }));
          setTtsVoices(mapped);
          const currentVoiceId = ctrl.getState?.()?.voiceId;
          if (currentVoiceId) {
            const found = mapped.find((v) => v.identifier === currentVoiceId);
            if (found) setTtsVoiceName(found.name);
          }
        })
        .catch(() => {});
    }

    return () => {
      cancelled = true;
      unsubscribe?.();
    };
  }, [slug]);

  const totalPages = useMemo(() => {
    if (pages.length > 0) return pages.length;
    if (pdfPageCount > 0) return pdfPageCount;
    return 0;
  }, [pages.length, pdfPageCount]);

  const currentPageEntry = useMemo(() => {
    if (pages.length === 0) return null;
    return pages.find((p) => p.n === currentPage) ?? pages[currentPage - 1] ?? null;
  }, [pages, currentPage]);

  const updatePage = useCallback(
    async (nextPage: number) => {
      if (nextPage < 1) return;
      if (totalPages > 0 && nextPage > totalPages) return;
      setCurrentPage(nextPage);
      if (!slug) return;
      try {
        const db = await getAppDb();
        await setLastReadPage(db, slug, nextPage);
      } catch {
        // Non-fatal
      }
    },
    [slug, totalPages],
  );

  const performDownload = async () => {
    if (!record || !record.file) return;
    setLargeFileModalOpen(false);
    setDownloadBusy(true);
    setStatusError(null);
    setStatusMessage(null);
    try {
      const db = await getAppDb();
      const res = await downloadAndVerifyRecord(db, record);
      const refreshed = await getRecord(db, record.slug);
      if (refreshed) setRecord(refreshed);
      if (res.ok) {
        setPreviewPath(null);
        setPreviewError(null);
        setStatusMessage("Downloaded and verified against published SHA-256.");
      } else {
        setStatusError(res.error || "Download or SHA-256 verification failed.");
      }
    } catch (err) {
      setStatusError(
        err instanceof Error ? err.message : "Download or SHA-256 verification failed.",
      );
    } finally {
      setDownloadBusy(false);
    }
  };

  // `isCurrent` turns false once another record (or a saved copy) has taken over
  // the screen, so a slow download can't put its file or error on the wrong one.
  const loadPreviewNow = useCallback(async (target: StoredRecord, isCurrent: () => boolean = () => true) => {
    if (!target.file || target.file.snapshot || target.download_state === "verified") return;
    if (!target.file.sha256 || !(target.file.download_url || target.file.url)) return;
    setPreviewBusy(true);
    setPreviewError(null);
    try {
      const db = await getAppDb();
      const res = await fetchVerifiedPreview(db, target);
      if (!isCurrent()) return;
      if (res.ok && res.path) {
        setPreviewPath(res.path);
      } else {
        setPreviewError(res.error || "Could not load document preview.");
      }
    } catch {
      if (isCurrent()) setPreviewError("Could not load document preview.");
    } finally {
      if (isCurrent()) setPreviewBusy(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    setPreviewPath(null);
    setPreviewError(null);
    setPreviewBusy(false);
    if (!record || !record.file || record.file.snapshot || record.download_state === "verified") {
      return;
    }
    const target = record;
    void (async () => {
      try {
        const db = await getAppDb();
        const cached = await getExistingVerifiedPreview(db, target);
        if (!active) return;
        if (cached) {
          setPreviewPath(cached);
          return;
        }
        if (shouldAutoPreview(target.file!.bytes)) {
          await loadPreviewNow(target, () => active);
        }
      } catch {
        // Non-fatal: user can still tap Save Offline or Load preview.
      }
    })();
    return () => {
      active = false;
    };
  }, [record, loadPreviewNow]);

  const handleSaveOfflinePress = () => {
    if (!record || !record.file) return;
    if (shouldWarnCellular(record.file.bytes)) {
      setLargeFileModalOpen(true);
      return;
    }
    void performDownload();
  };

  const handleVerifyNow = async () => {
    if (!record) return;
    setStatusError(null);
    setStatusMessage(null);
    try {
      const db = await getAppDb();
      const result = await verifyLocalRecordIntegrity(db, record.slug);
      const ok =
        typeof result === "boolean"
          ? result
          : Boolean((result as Record<string, unknown> | null)?.ok ?? true);
      const refreshed = await getRecord(db, record.slug);
      if (refreshed) setRecord(refreshed);
      if (ok) {
        setStatusMessage("Local file SHA-256 verified cleanly.");
      } else {
        setStatusError("Integrity check failed: local file hash did not match.");
      }
    } catch {
      setStatusError("Could not verify local file integrity.");
    }
  };

  const handleDeleteOffline = async () => {
    if (!record) return;
    const db = await getAppDb();
    await deleteOfflineRecord(db, record.slug);
    const refreshed = await getRecord(db, record.slug);
    if (refreshed) setRecord(refreshed);
    setStatusMessage("Offline copy removed from device.");
  };

  useEffect(() => {
    let active = true;
    if (!slug) return;
    void (async () => {
      try {
        const db = await getAppDb();
        const fav = await isFavorite(db, slug);
        if (active) setFavorite(fav);
      } catch {
        // Non-fatal: the toggle starts off.
      }
    })();
    return () => {
      active = false;
    };
  }, [slug]);

  const handleToggleFavorite = async () => {
    if (!record) return;
    const db = await getAppDb();
    const next = await toggleFavorite(db, record.slug);
    setFavorite(next);
    setStatusMessage(next ? "Added to Favorites." : "Removed from Favorites.");
  };

  const handleBookmarkPage = async () => {
    if (!record) return;
    const db = await getAppDb();
    await setLastReadPage(db, record.slug, currentPage);
    setStatusMessage(`Bookmarked page ${currentPage}.`);
  };

  const openDossierModal = async () => {
    const db = await getAppDb();
    const list = await listDossiers(db);
    setDossiers(Array.isArray(list) ? list : []);
    setDossierModalOpen(true);
  };

  const saveRecordToDossier = async (dossierId: string, dossierName: string) => {
    if (!record) return;
    const db = await getAppDb();
    await addToDossier(db, {
      dossierId,
      kind: "record",
      targetKey: record.slug,
      titleSnapshot: record.title,
      pageN: currentPage,
    });
    setDossierModalOpen(false);
    setStatusMessage(`Saved to "${dossierName}" (p. ${currentPage}).`);
  };

  const invokeReadAloud = (methodName: string, ...args: unknown[]) => {
    const ctrl = readAloudController as unknown as Record<string, unknown>;
    const fn = ctrl?.[methodName];
    if (typeof fn === "function") {
      return (fn as (...a: unknown[]) => unknown).apply(ctrl, args);
    }
    return undefined;
  };

  const handleTogglePlay = () => {
    if (pages.length === 0 || !record) return;
    const ctrl = readAloudController as unknown as {
      getState?: () => ReadAloudState;
      loadDocument?: (opts: {
        slug: string;
        title: string;
        pages: PageTextEntry[];
        startPage?: number;
      }) => boolean;
      play?: (startPage?: number) => Promise<void>;
      pause?: () => Promise<void>;
      resume?: () => Promise<void>;
    };
    const st = ctrl.getState?.();

    if (st && st.slug === record.slug && st.status === "playing") {
      void ctrl.pause?.();
      return;
    }

    if (
      st &&
      st.slug === record.slug &&
      st.status === "paused" &&
      st.currentPage === currentPage
    ) {
      void ctrl.resume?.();
      return;
    }

    if (!st || st.slug !== record.slug || st.totalPages !== pages.length) {
      ctrl.loadDocument?.({
        slug: record.slug,
        title: record.title,
        pages,
        startPage: currentPage,
      });
    }
    void ctrl.play?.(currentPage);
  };

  // Start Listen at a chosen page and paragraph; `onlyThisPage` stops after it.
  const startListening = (pageN: number, paragraph: number, onlyThisPage: boolean) => {
    if (pages.length === 0 || !record) return;
    const ctrl = readAloudController as unknown as {
      loadDocument?: (opts: { slug: string; title: string; pages: PageTextEntry[]; startPage?: number; endPage?: number }) => boolean;
      play?: (startPage?: number) => Promise<void>;
    };
    const ok = ctrl.loadDocument?.({
      slug: record.slug,
      title: record.title,
      pages: pagesStartingAt(pages, pageN, paragraph),
      startPage: pageN,
      ...(onlyThisPage ? { endPage: pageN } : {}),
    });
    if (ok === false) return;
    setPickParagraph(false);
    setMode("listen");
    void ctrl.play?.(pageN);
  };

  const handlePrevAudioPage = () => {
    const next = Math.max(1, currentPage - 1);
    const ctrl = readAloudController as unknown as {
      getState?: () => ReadAloudState;
      prevPage?: () => Promise<void>;
    };
    const st = ctrl.getState?.();
    if (record && st && st.slug === record.slug && st.totalPages > 0) {
      void ctrl.prevPage?.();
      void setLastReadPageSafe(next);
      return;
    }
    void updatePage(next);
  };

  const handleNextAudioPage = () => {
    const next = totalPages > 0 ? Math.min(totalPages, currentPage + 1) : currentPage + 1;
    const ctrl = readAloudController as unknown as {
      getState?: () => ReadAloudState;
      nextPage?: () => Promise<void>;
    };
    const st = ctrl.getState?.();
    if (record && st && st.slug === record.slug && st.totalPages > 0) {
      void ctrl.nextPage?.();
      void setLastReadPageSafe(next);
      return;
    }
    void updatePage(next);
  };

  const setLastReadPageSafe = async (nextPage: number) => {
    if (!slug) return;
    try {
      const db = await getAppDb();
      await setLastReadPage(db, slug, nextPage);
    } catch {
      // Non-fatal
    }
  };

  const handleSelectRate = (rate: number) => {
    setTtsRate(rate);
    const ctrl = readAloudController as unknown as Record<string, unknown>;
    if (typeof ctrl?.setRate === "function") {
      invokeReadAloud("setRate", rate);
    } else if (typeof ctrl?.setSpeed === "function") {
      invokeReadAloud("setSpeed", rate);
    }
  };

  const handleSelectVoice = (identifier: string) => {
    const found = ttsVoices.find((v) => v.identifier === identifier);
    if (found) setTtsVoiceName(found.name);
    invokeReadAloud("setVoice", identifier);
  };

  if (loading) {
    return (
      <View style={[styles.center, { backgroundColor: colors["page-bg"] }]}>
        <ActivityIndicator color={colors.ink} />
      </View>
    );
  }

  if (!record) {
    return (
      <View style={[styles.screen, { backgroundColor: colors["page-bg"] }]}>
        <View style={styles.content}>
          <GapBanner
            kind="unavailable"
            subject="Record"
            reason="This record could not be found in the local catalog."
          />
        </View>
      </View>
    );
  }

  const PdfComponent = getSafePdfComponent();
  // Only a verified saved file or verified gg-preview copy reaches the viewer.
  const viewerSource = resolveViewerSource(record, previewPath);

  const isDownloaded = record.download_state === "verified";
  const hasOcrText = pages.length > 0;
  const savedCopyLine =
    record.file !== null && !record.file.snapshot ? savedCopyCheckLine(record) : null;
  const framing = recordNotice(record.display.notice, record.display.notes || record.notes || "");
  const cleanSummary = tidyRecordSummary(record.summary);
  const summaryLinesCollapsed = 3;
  const canToggleSummary = cleanSummary.length > (layout.isCompact ? 140 : 200);

  const metaColumn = (
    <>
      <ProvenanceHeader
        part="top"
        slug={record.slug}
        title={record.title}
        agency={record.agency}
        date={record.date}
        collection={record.group}
        verified={record.verified}
        badge={record.badge}
        citation={record.citation}
        citations={record.citations}
        archiveUrl={record.archive_url}
        file={record.file}
      />

      {cleanSummary || framing.notes ? (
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
          {cleanSummary ? (
            <>
              <Text
                testID="record-summary-text"
                numberOfLines={canToggleSummary && !summaryExpanded ? summaryLinesCollapsed : undefined}
                style={[
                  styles.summaryText,
                  { color: colors.ink, fontFamily: fontFamilies.body },
                ]}
              >
                {cleanSummary}
              </Text>
              {canToggleSummary ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={summaryExpanded ? "Show less of the summary" : "Show more of the summary"}
                  accessibilityState={{ expanded: summaryExpanded }}
                  onPress={() => setSummaryExpanded((prev) => !prev)}
                  style={[styles.summaryToggleBtn, minTouchTargetStyle]}
                >
                  <Text
                    style={[
                      styles.summaryToggleText,
                      { color: colors.link, fontFamily: fontFamilies.display },
                    ]}
                  >
                    {summaryExpanded ? "Less" : "More"}
                  </Text>
                </Pressable>
              ) : null}
            </>
          ) : null}
          {framing.notes ? (
            <View style={styles.archiveNotesBox}>
              <Text
                style={[
                  styles.archiveNotesHeading,
                  { color: colors["ink-soft"], fontFamily: fontFamilies.display },
                ]}
              >
                Archive notes
              </Text>
              <Text
                style={[
                  styles.notesText,
                  { color: colors["ink-soft"], fontFamily: fontFamilies.body },
                ]}
              >
                {framing.notes}
              </Text>
            </View>
          ) : null}
        </View>
      ) : null}

      {savedCopyLine ? (
        <Text
          testID="saved-copy-check"
          style={[styles.notesText, { color: colors["ink-soft"], fontFamily: fontFamilies.body }]}
        >
          {savedCopyLine}
        </Text>
      ) : null}

      {/* Action Bar */}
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
        <View style={styles.actionRow}>
            {record.file !== null && !record.file.snapshot ? (
              !isDownloaded ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={downloadBusy ? "Downloading…" : `Save Offline (${formatMb(record.file.bytes)})`}
                  disabled={downloadBusy}
                  onPress={handleSaveOfflinePress}
                  style={[
                    styles.actionBtn,
                    minTouchTargetStyle,
                    activeButtonStyle.container,
                    { borderRadius: radii.radius },
                  ]}
                >
                  <Text
                    style={[
                      styles.actionBtnText,
                      activeButtonStyle.text,
                      { fontFamily: fontFamilies.display },
                    ]}
                  >
                    {downloadBusy
                      ? "Downloading…"
                      : `Save Offline (${formatMb(record.file.bytes)})`}
                  </Text>
                </Pressable>
              ) : (
                <>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Verify integrity now"
                    onPress={() => {
                      void handleVerifyNow();
                    }}
                    style={[
                      styles.actionBtn,
                      minTouchTargetStyle,
                      {
                        borderColor: status["ok-border"],
                        backgroundColor: status["ok-bg"],
                        borderRadius: radii.radius,
                      },
                    ]}
                  >
                    <Text
                      style={[
                        styles.actionBtnText,
                        { color: status["ok-ink"], fontFamily: fontFamilies.display },
                      ]}
                    >
                      Verify integrity now
                    </Text>
                  </Pressable>

                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Remove offline copy"
                    onPress={() => {
                      void handleDeleteOffline();
                    }}
                    style={[
                      styles.actionBtn,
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
                        styles.actionBtnText,
                        { color: status["bad-ink"], fontFamily: fontFamilies.display },
                      ]}
                    >
                      Remove offline
                    </Text>
                  </Pressable>
                </>
              )
            ) : null}

            <Pressable
              focusable
              accessibilityRole="switch"
              accessibilityLabel="Favorite"
              accessibilityHint={
                favorite ? "Removes this record from Favorites" : "Adds this record to Favorites"
              }
              accessibilityState={{ checked: favorite }}
              onPress={() => {
                void handleToggleFavorite();
              }}
              style={(state) => {
                const { hovered, focused } = state as { hovered?: boolean; focused?: boolean };
                return [
                  styles.actionBtn,
                  minTouchTargetStyle,
                  {
                    flexDirection: "row",
                    gap: 6,
                    borderColor: focused ? colors.ink : favorite ? starColor : colors.rule,
                    backgroundColor: hovered ? colors.surface : colors["surface-sunk"],
                    borderRadius: radii.radius,
                  },
                ];
              }}
            >
              {renderNavIcon(
                favorite ? "star" : "star-outline",
                favorite ? starColor : colors["ink-soft"],
                18,
              )}
              <Text
                style={[
                  styles.actionBtnText,
                  { color: colors.ink, fontFamily: fontFamilies.display },
                ]}
              >
                {favorite ? "Favorited" : "Favorite"}
              </Text>
            </Pressable>

            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Save to Dossier"
              onPress={() => {
                void openDossierModal();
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
                Save to Dossier
              </Text>
            </Pressable>

            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Bookmark p. ${currentPage}`}
              onPress={() => {
                void handleBookmarkPage();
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
                Bookmark p. {currentPage}
              </Text>
            </Pressable>
          </View>

          {statusMessage ? (
            <StatusText
              style={[
                styles.feedback,
                { color: status["ok-ink"], fontFamily: fontFamilies.display },
              ]}
            >
              {statusMessage}
            </StatusText>
          ) : null}
          {statusError ? (
            <StatusText
              style={[
                styles.feedback,
                { color: status["bad-ink"], fontFamily: fontFamilies.display },
              ]}
            >
              {statusError}
            </StatusText>
          ) : null}
        </View>

      {/* Source, share, file check and cite sit under the actions, so Read
          and Save stay on the first screen. */}
      <ProvenanceHeader
        part="details"
        slug={record.slug}
        title={record.title}
        agency={record.agency}
        date={record.date}
        collection={record.group}
        verified={record.verified}
        badge={record.badge}
        citation={record.citation}
        citations={record.citations}
        archiveUrl={record.archive_url}
        file={record.file}
      />
      </>
  );

  const viewerColumn = (
    <ContentGate gate={record.display.gate} notice={framing.notice}>
          {/* 3-mode switcher */}
          <View
            style={styles.modeRow}
            accessibilityRole="tablist"
            accessibilityLabel="Record view mode"
          >
            {(
              [
                { key: "document" as const, label: "Document" },
                ...(hasOcrText
                  ? [
                      { key: "text" as const, label: "Text" },
                      { key: "listen" as const, label: "Listen" },
                    ]
                  : []),
              ] as const
            ).map((tab) => {
              const active = mode === tab.key;
              return (
                <Pressable
                  key={tab.key}
                  accessibilityRole="tab"
                  accessibilityLabel={`${tab.label} view`}
                  accessibilityState={{ selected: active }}
                  onPress={() => setMode(tab.key)}
                  style={[
                    styles.modeBtn,
                    minTouchTargetStyle,
                    active
                      ? activeButtonStyle.container
                      : {
                          backgroundColor: colors.surface,
                          borderColor: colors.rule,
                        },
                    { borderRadius: radii.radius },
                  ]}
                >
                  <Text
                    style={[
                      styles.modeText,
                      active ? activeButtonStyle.text : { color: colors.ink },
                      { fontFamily: fontFamilies.display },
                    ]}
                  >
                    {tab.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          {/* Document Mode */}
          {mode === "document" ? (
            record.file === null ? (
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
                    styles.noFileText,
                    { color: colors["ink-soft"], fontFamily: fontFamilies.body },
                  ]}
                >
                  {record.display.no_file || "No file is attached to this record yet."}
                </Text>
              </View>
            ) : (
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
                    styles.pageBanner,
                    { color: colors["ink-soft"], fontFamily: fontFamilies.display },
                  ]}
                >
                  Page {currentPage}
                  {totalPages > 0 ? ` of ${totalPages}` : ""}
                </Text>

                <Pressable
                  ref={readerOpenerRef}
                  accessibilityRole="button"
                  accessibilityLabel="Open full screen"
                  accessibilityHint="Page controls, zoom and page text for this record."
                  onPress={() => {
                    returnFocusToOpener.current = true;
                    openReader(record.slug, currentPage);
                  }}
                  style={[
                    styles.readerOpener,
                    minTouchTargetStyle,
                    { borderColor: colors.rule, backgroundColor: colors["page-bg"], borderRadius: radii.radius },
                  ]}
                >
                  <Text style={{ color: colors.ink, fontFamily: fontFamilies.display, fontSize: 15 * textScale, fontWeight: "700" }}>
                    Open full screen
                  </Text>
                </Pressable>

                {viewerSource.kind === "pdf" && PdfComponent && !pdfLoadError ? (
                  <>
                    {viewerSource.isPreview && !previewBannerDismissed ? (
                      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                        <StatusText
                          style={[
                            styles.feedback,
                            { color: status["ok-ink"], fontFamily: fontFamilies.display, flex: 1 },
                          ]}
                        >
                          Temporary preview: matches published SHA-256. Save Offline to keep it on this device.
                        </StatusText>
                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel="Hide temporary preview notice"
                          onPress={() => setPreviewBannerDismissed(true)}
                          style={[minTouchTargetStyle, { alignItems: "center", justifyContent: "center", paddingHorizontal: 8 }]}
                        >
                          <Text style={{ color: status["ok-ink"], fontSize: 16 * textScale, fontWeight: "700" }}>✕</Text>
                        </Pressable>
                      </View>
                    ) : null}
                    <View
                      style={[
                        styles.pdfFrame,
                        {
                          height: layout.allowSplit
                            ? Math.max(460, Math.round(windowHeight * 0.8))
                            : Math.max(420, Math.round(windowHeight * 0.72)),
                        },
                      ]}
                    >
                      <RecordPdfPreview
                        key={viewerSource.uri}
                        Pdf={PdfComponent}
                        uri={viewerSource.uri}
                        startPage={currentPage}
                        onLoadComplete={(numPages: number) => setPdfPageCount(numPages)}
                        onPageChanged={(pageNum: number) => {
                          void updatePage(pageNum);
                        }}
                        onError={() => setPdfLoadError(true)}
                        style={styles.pdfView}
                      />
                    </View>
                  </>
                ) : record.file.snapshot ? (
                  <GapBanner
                    kind="unavailable"
                    subject="Archived web page"
                    reason={`This record is an archived web page${record.file.snapshot.captured ? ` (captured ${record.file.snapshot.captured})` : ""}. The app does not replay web pages; use the browser link above to open it on Glass Government.`}
                  />
                ) : previewBusy ? (
                  <View style={styles.previewLoadingBox}>
                    <ActivityIndicator color={colors.ink} />
                    <Text style={[styles.notesText, { color: colors["ink-soft"], fontFamily: fontFamilies.display }]}>
                      Loading and verifying preview…
                    </Text>
                  </View>
                ) : viewerSource.kind === "needs-save" ? (
                  <View style={styles.previewPromptWrap}>
                    <GapBanner
                      kind="unavailable"
                      subject="Document"
                      reason={
                        previewError
                          ? `${previewError} Save Offline or try Text mode while offline.`
                          : !shouldAutoPreview(record.file.bytes)
                            ? `This file is ${formatMb(record.file.bytes)}. Tap Load preview or Save Offline to verify and open it, or use Text mode.`
                            : "Save this document offline or retry preview to verify its published SHA-256 before opening."
                      }
                    />
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`Load preview (${formatMb(record.file.bytes)})`}
                      onPress={() => {
                        void loadPreviewNow(record);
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
                      <Text style={[styles.actionBtnText, { color: colors.ink, fontFamily: fontFamilies.display }]}>
                        {`Load preview (${formatMb(record.file.bytes)})`}
                      </Text>
                    </Pressable>
                  </View>
                ) : viewerSource.kind === "unsupported" ? (
                  <GapBanner
                    kind="unavailable"
                    subject="Document"
                    reason={`This record is a ${viewerSource.ext.toUpperCase()} file, which the app can't show yet. Open the official source link above to view it.`}
                  />
                ) : pdfLoadError ? (
                  <View style={{ gap: 10 }}>
                    <GapBanner
                      kind="unavailable"
                      subject="Document"
                      reason={
                        hasOcrText
                          ? "This PDF could not be opened right now (device may be offline). Cached OCR text is available."
                          : "This PDF could not be opened on this device. Try Text mode, or open the official source link above."
                      }
                    />
                    {hasOcrText ? (
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel="Read cached OCR text"
                        onPress={() => setMode("text")}
                        style={[
                          styles.actionBtn,
                          minTouchTargetStyle,
                          activeButtonStyle.container,
                          { borderRadius: radii.radius },
                        ]}
                      >
                        <Text style={[styles.actionBtnText, activeButtonStyle.text, { fontFamily: fontFamilies.display }]}>
                          Read cached OCR text
                        </Text>
                      </Pressable>
                    ) : null}
                  </View>
                ) : (
                  <GapBanner
                    kind="unavailable"
                    subject="PDF viewer"
                    reason="Native PDF rendering is unavailable in this environment. Switch to Text mode or open the official source link above."
                  />
                )}
              </View>
            )
          ) : null}

          {/* Text Mode */}
          {mode === "text" ? (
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
              {!hasOcrText ? (
                <GapBanner
                  kind="unavailable"
                  subject="OCR page text"
                  reason={
                    pagesUnavailableReason ||
                    "Extracted page text is unavailable for this document."
                  }
                />
              ) : (
                <>
                  <View
                    style={[
                      styles.ocrDisclaimer,
                      {
                        backgroundColor: status["warn-bg"],
                        borderColor: status["warn-border"],
                        borderRadius: radii.radius,
                      },
                    ]}
                  >
                    <Text
                      style={[
                        styles.ocrDisclaimerText,
                        { color: status["warn-ink"], fontFamily: fontFamilies.display },
                      ]}
                    >
                      Machine-read text. Verify quotes against the original document.
                    </Text>
                  </View>

                  <View style={styles.aidsRow}>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel="A-, smaller text"
                      onPress={() => setTextFontSize((s) => Math.max(13, s - 2))}
                      style={[
                        styles.aidBtn,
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
                          styles.aidText,
                          { color: colors.ink, fontFamily: fontFamilies.display },
                        ]}
                      >
                        A-
                      </Text>
                    </Pressable>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel="A+, larger text"
                      onPress={() => setTextFontSize((s) => Math.min(26, s + 2))}
                      style={[
                        styles.aidBtn,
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
                          styles.aidText,
                          { color: colors.ink, fontFamily: fontFamilies.display },
                        ]}
                      >
                        A+
                      </Text>
                    </Pressable>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel="Toggle wider line spacing"
                      onPress={() =>
                        setLineHeightScale((lh) => (lh < 1.7 ? 1.85 : 1.5))
                      }
                      style={[
                        styles.aidBtn,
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
                          styles.aidText,
                          { color: colors.ink, fontFamily: fontFamilies.display },
                        ]}
                      >
                        Spacing
                      </Text>
                    </Pressable>
                  </View>

                  <View style={styles.pageNavRow}>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel="Previous text page"
                      disabled={currentPage <= 1}
                      onPress={() => {
                        void updatePage(currentPage - 1);
                      }}
                      style={[
                        styles.aidBtn,
                        minTouchTargetStyle,
                        {
                          borderColor: colors.rule,
                          backgroundColor: colors["surface-sunk"],
                          borderRadius: radii.radius,
                          opacity: currentPage <= 1 ? 0.45 : 1,
                        },
                      ]}
                    >
                      <Text
                        style={[
                          styles.aidText,
                          { color: colors.ink, fontFamily: fontFamilies.display },
                        ]}
                      >
                        Previous
                      </Text>
                    </Pressable>

                    <Text
                      style={[
                        styles.pageBanner,
                        { color: colors["ink-soft"], fontFamily: fontFamilies.display },
                      ]}
                    >
                      Page {currentPage} of {pages.length}
                    </Text>

                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel="Next text page"
                      disabled={currentPage >= pages.length}
                      onPress={() => {
                        void updatePage(currentPage + 1);
                      }}
                      style={[
                        styles.aidBtn,
                        minTouchTargetStyle,
                        {
                          borderColor: colors.rule,
                          backgroundColor: colors["surface-sunk"],
                          borderRadius: radii.radius,
                          opacity: currentPage >= pages.length ? 0.45 : 1,
                        },
                      ]}
                    >
                      <Text
                        style={[
                          styles.aidText,
                          { color: colors.ink, fontFamily: fontFamilies.display },
                        ]}
                      >
                        Next
                      </Text>
                    </Pressable>
                  </View>

                  <View style={styles.listenRow}>
                    {[
                      { key: "from", label: "Listen from this page", a11y: `Listen from page ${currentPage} to the end`, run: () => startListening(currentPage, 0, false) },
                      { key: "only", label: "This page only", a11y: `Listen to page ${currentPage} only`, run: () => startListening(currentPage, 0, true) },
                      {
                        key: "pick",
                        label: pickParagraph ? "Done picking" : "Pick a paragraph",
                        a11y: pickParagraph ? "Stop picking a paragraph" : "Pick a paragraph to start listening from",
                        run: () => setPickParagraph((v) => !v),
                      },
                    ].map((b) => (
                      <Pressable
                        key={b.key}
                        accessibilityRole="button"
                        accessibilityLabel={b.a11y}
                        accessibilityState={b.key === "pick" ? { selected: pickParagraph } : undefined}
                        disabled={!currentPageEntry?.text?.trim()}
                        onPress={b.run}
                        style={[
                          styles.aidBtn,
                          minTouchTargetStyle,
                          {
                            borderColor: colors.rule,
                            backgroundColor: colors["surface-sunk"],
                            borderRadius: radii.radius,
                            opacity: currentPageEntry?.text?.trim() ? 1 : 0.45,
                          },
                        ]}
                      >
                        <Text style={[styles.aidText, { color: colors.ink, fontFamily: fontFamilies.display }]}>{b.label}</Text>
                      </Pressable>
                    ))}
                  </View>

                  {currentPageEntry?.text?.trim() ? (
                    splitParagraphs(currentPageEntry.text).map((para, i) => (
                      <View key={`${currentPage}-${i}`} style={styles.paragraphRow}>
                        {pickParagraph ? (
                          <Pressable
                            accessibilityRole="button"
                            accessibilityLabel={`Listen from paragraph ${i + 1} on page ${currentPage}`}
                            onPress={() => startListening(currentPage, i, false)}
                            style={[
                              styles.paragraphPlay,
                              minTouchTargetStyle,
                              { borderColor: colors.rule, backgroundColor: colors.surface, borderRadius: radii.radius },
                            ]}
                          >
                            <Text style={[styles.aidText, { color: colors.ink, fontFamily: fontFamilies.display }]}>▶</Text>
                          </Pressable>
                        ) : null}
                        <Text
                          selectable
                          style={{
                            flex: 1,
                            color: colors.ink,
                            fontFamily: fontFamilies.body,
                            fontSize: textFontSize * textScale,
                            lineHeight: Math.round(textFontSize * textScale * lineHeightScale),
                          }}
                        >
                          {para}
                        </Text>
                      </View>
                    ))
                  ) : (
                    <Text style={{ color: colors.ink, fontFamily: fontFamilies.body, fontSize: textFontSize * textScale }}>
                      (No text extracted on this page.)
                    </Text>
                  )}
                </>
              )}
            </View>
          ) : null}

          {/* Listen Mode */}
          {mode === "listen" ? (
            <ReadAloudBar
              isPlaying={isPlaying}
              currentPage={currentPage}
              totalPages={pages.length}
              rate={ttsRate}
              voiceName={ttsVoiceName}
              voices={ttsVoices}
              disabled={!hasOcrText}
              disabledReason={
                !hasOcrText
                  ? "Read Aloud is unavailable because this document has no extracted OCR text."
                  : null
              }
              onTogglePlay={handleTogglePlay}
              onPrevPage={handlePrevAudioPage}
              onNextPage={handleNextAudioPage}
              onSelectRate={handleSelectRate}
              onSelectVoice={handleSelectVoice}
            />
          ) : null}
        </ContentGate>
  );

  return (
    <View style={[styles.screen, { backgroundColor: colors["page-bg"] }]}>
      {layout.allowSplit ? (
        <View testID="record-split-layout" style={styles.splitRow}>
          <ScrollView
            style={[styles.splitLeft, { borderRightColor: colors.rule }]}
            contentContainerStyle={styles.content}
          >
            {metaColumn}
          </ScrollView>
          <ScrollView nestedScrollEnabled style={styles.splitRight} contentContainerStyle={styles.content}>
            {viewerColumn}
          </ScrollView>
        </View>
      ) : (
        <ScrollView
          nestedScrollEnabled
          contentContainerStyle={[
            styles.content,
            {
              maxWidth: layout.contentMaxWidth,
              width: "100%",
              alignSelf: "center",
            },
          ]}
        >
          {viewerColumn}
          {metaColumn}
        </ScrollView>
      )}

      {/* Large File (>25MB) Confirmation Modal */}
      <Modal
        visible={largeFileModalOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setLargeFileModalOpen(false)}
      >
        <View style={styles.modalBackdrop}>
          <View
            style={[
              styles.modalCard,
              {
                backgroundColor: colors.surface,
                borderColor: colors.rule,
                borderRadius: radii.radius,
              },
            ]}
          >
            <Text
              style={[
                styles.modalHeading,
                { color: colors.ink, fontFamily: fontFamilies.display },
              ]}
            >
              Large file download ({record.file ? formatMb(record.file.bytes) : ""})
            </Text>
            <Text
              style={[
                styles.modalBody,
                { color: colors["ink-soft"], fontFamily: fontFamilies.body },
              ]}
            >
              This document is larger than 25 MB. Downloading on cellular data may use substantial data. Continue downloading and verifying SHA-256?
            </Text>
            <View style={styles.modalActions}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Cancel large file download"
                onPress={() => setLargeFileModalOpen(false)}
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
                  Cancel
                </Text>
              </Pressable>

              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Download now"
                onPress={() => {
                  void performDownload();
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
                    styles.actionBtnText,
                    activeButtonStyle.text,
                    { fontFamily: fontFamilies.display },
                  ]}
                >
                  Download now
                </Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>

      {/* Save to Dossier Modal */}
      <Modal
        visible={dossierModalOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setDossierModalOpen(false)}
      >
        <View style={styles.modalBackdrop}>
          <View
            style={[
              styles.modalCard,
              {
                backgroundColor: colors.surface,
                borderColor: colors.rule,
                borderRadius: radii.radius,
              },
            ]}
          >
            <Text
              style={[
                styles.modalHeading,
                { color: colors.ink, fontFamily: fontFamilies.display },
              ]}
            >
              Save record to Dossier (p. {currentPage})
            </Text>
            {dossiers.map((d) => (
              <Pressable
                key={d.id}
                accessibilityRole="button"
                accessibilityLabel={`Save to dossier ${d.name}`}
                onPress={() => {
                  void saveRecordToDossier(d.id, d.name);
                }}
                style={[
                  styles.dossierOption,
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
                  {d.name}
                </Text>
              </Pressable>
            ))}

            <View style={styles.newDossierRow}>
              <TextInput
                value={newDossierName}
                onChangeText={setNewDossierName}
                placeholder="Or create new dossier"
                placeholderTextColor={colors["ink-soft"]}
                accessibilityLabel="New dossier name"
                style={[
                  styles.dossierInput,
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
                accessibilityLabel="Create & Save"
                onPress={async () => {
                  const name = newDossierName.trim();
                  if (!name) return;
                  const db = await getAppDb();
                  const created = await createDossier(db, name);
                  setNewDossierName("");
                  await saveRecordToDossier(created.id, created.name);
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
                    styles.actionBtnText,
                    activeButtonStyle.text,
                    { fontFamily: fontFamilies.display },
                  ]}
                >
                  Create & Save
                </Text>
              </Pressable>
            </View>

            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Cancel save to dossier"
              onPress={() => setDossierModalOpen(false)}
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
                Cancel
              </Text>
            </Pressable>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const baseStyles = StyleSheet.create({
  readerOpener: {
    borderWidth: 1,
    alignSelf: "flex-start",
    paddingHorizontal: 14,
    justifyContent: "center",
    alignItems: "center",
    marginBottom: 8,
  },
  screen: {
    flex: 1,
  },
  center: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
  },
  content: {
    paddingHorizontal: 8,
    paddingVertical: 12,
    gap: 10,
  },
  card: {
    borderWidth: 1,
    padding: 12,
    gap: 10,
  },
  summaryText: {
    fontSize: 15,
    lineHeight: 22,
  },
  notesText: {
    fontSize: 14,
    lineHeight: 20,
  },
  actionRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
  },
  actionBtn: {
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 10,
    justifyContent: "center",
    alignItems: "center",
  },
  actionBtnText: {
    fontSize: 13,
    fontWeight: "700",
  },
  feedback: {
    fontSize: 13,
    fontWeight: "600",
  },
  modeRow: {
    flexDirection: "row",
    gap: 8,
  },
  modeBtn: {
    flex: 1,
    borderWidth: 1,
    paddingVertical: 10,
    alignItems: "center",
    justifyContent: "center",
  },
  modeText: {
    fontSize: 14,
    fontWeight: "700",
  },
  noFileText: {
    fontSize: 15,
    lineHeight: 22,
  },
  pageBanner: {
    fontSize: 13,
    textAlign: "center",
  },
  listenRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
  },
  paragraphRow: {
    flexDirection: "row",
    gap: 8,
    alignItems: "flex-start",
    marginBottom: 10,
  },
  paragraphPlay: {
    borderWidth: 1,
    justifyContent: "center",
    alignItems: "center",
  },
  pdfFrame: {
    // Edge to edge inside the card: cancel the card's 12pt padding.
    marginHorizontal: -12,
  },
  pdfView: {
    flex: 1,
    width: "100%",
  },
  ocrDisclaimer: {
    borderWidth: 1,
    padding: 10,
  },
  ocrDisclaimerText: {
    fontSize: 13,
    fontWeight: "700",
  },
  aidsRow: {
    flexDirection: "row",
    gap: 8,
  },
  aidBtn: {
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 8,
    justifyContent: "center",
    alignItems: "center",
  },
  aidText: {
    fontSize: 13,
    fontWeight: "700",
  },
  pageNavRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: "rgba(0, 0, 0, 0.55)",
    justifyContent: "center",
    padding: 20,
  },
  previewLoadingBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingVertical: 14,
  },
  previewPromptWrap: {
    gap: 10,
  },
  modalCard: {
    borderWidth: 1,
    padding: 16,
    gap: 10,
  },
  modalHeading: {
    fontSize: 16,
    fontWeight: "700",
  },
  modalBody: {
    fontSize: 14,
    lineHeight: 20,
  },
  modalActions: {
    flexDirection: "row",
    gap: 10,
    justifyContent: "flex-end",
  },
  dossierOption: {
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 10,
    justifyContent: "center",
  },
  newDossierRow: {
    flexDirection: "row",
    gap: 8,
    alignItems: "center",
  },
  dossierInput: {
    flex: 1,
    borderWidth: 1,
    paddingHorizontal: 10,
    paddingVertical: 8,
    fontSize: 14,
  },
  splitRow: {
    flex: 1,
    flexDirection: "row",
  },
  splitLeft: {
    width: 380,
    flexGrow: 0,
    flexShrink: 0,
    borderRightWidth: 1,
  },
  splitRight: {
    flex: 1,
    minWidth: 0,
  },
  summaryToggleBtn: {
    alignSelf: "flex-start",
    justifyContent: "center",
    paddingVertical: 4,
  },
  summaryToggleText: {
    fontSize: 14,
    fontWeight: "700",
    textDecorationLine: "underline",
  },
  archiveNotesBox: {
    marginTop: 6,
    gap: 2,
  },
  archiveNotesHeading: {
    fontSize: 12,
    fontWeight: "700",
    letterSpacing: 0.6,
    textTransform: "uppercase",
  },
});
