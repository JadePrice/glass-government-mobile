import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AccessibilityInfo,
  ActivityIndicator,
  findNodeHandle,
  Linking,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { isAllowedExternalUrl } from "../../src/data/allowlist";
import { getAppDb } from "../../src/data/db";
import {
  fetchVerifiedPreview,
  getExistingVerifiedPreview,
  shouldAutoPreview,
} from "../../src/data/downloader";
import { getRecord, getRecordPages, setLastReadPage } from "../../src/data/roomSync";
import { CitePanel } from "../../src/reader/CitePanel";
import { citePage, type PageCite } from "../../src/reader/contracts/cite";
import { Fallback, type FallbackAction } from "../../src/reader/Fallback";
import { readAloudController, type ReadAloudState } from "../../src/audio/readAloudController";
import { ReadAloudBar, type ReadAloudVoiceOption } from "../../src/components/ReadAloudBar";
import { SearchPanel } from "../../src/reader/SearchPanel";
import { goBack, recordPath, useRouteParams } from "../../src/reader/nav";
import { parsePageTarget } from "../../src/reader/pageNav";
import { FileHandoff, formatBytes } from "../../src/reader/FileHandoff";
import { ImageReader } from "../../src/reader/ImageReader";
import { MediaReader } from "../../src/reader/MediaReader";
import { PdfReader } from "../../src/reader/PdfReader";
import { TableReader } from "../../src/reader/TableReader";
import { TextReader } from "../../src/reader/TextReader";
import { articleFor, describeFileType, pickRenderer, type RendererKind } from "../../src/reader/registry";
import { resolveLocalFile, resolveViewerSource } from "../../src/reader/viewerSource";
import { minTouchTargetStyle, useTheme, useScaledStyles } from "../../src/theme/ThemeContext";
import { useLayout } from "../../src/theme/useLayout";
import type { PageTextEntry, PagesDocument, StoredRecord } from "../../src/types/contracts";

/**
 * The full-screen reader. Picks a renderer from the registry for the record's
 * file; when none can show it, the fallback says why and offers actions that
 * work. Opening moves screen-reader focus to the title; the record screen
 * puts it back on the control that opened the reader.
 *
 * Route: /read/<slug>?page=N (also accepts page-N, the web's #page-N).
 */

function pagesOf(raw: unknown): PageTextEntry[] {
  if (Array.isArray(raw)) return raw as PageTextEntry[];
  if (raw && typeof raw === "object" && Array.isArray((raw as PagesDocument).pages)) return (raw as PagesDocument).pages;
  return [];
}

function openRecordScreen(slug: string, page: number | null, mode?: "text" | "listen"): void {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { router } = require("expo-router") as { router?: { push: (p: string) => void } };
    router?.push(recordPath(slug, { page, mode }));
  } catch {
    // No router (tests).
  }
}

export interface ReaderScreenProps {
  /** Tests pass these instead of route params and the database. */
  slug?: string;
  page?: number | null;
  insets?: { top: number; bottom: number };
  loadRecord?: (slug: string) => Promise<{ record: StoredRecord | null; pages: PageTextEntry[] }>;
  loadPreview?: (record: StoredRecord) => Promise<string | null>;
}

function useSafeInsetsSafe(): { top: number; bottom: number } {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const mod = require("react-native-safe-area-context") as {
      useSafeAreaInsets?: () => { top?: number; bottom?: number };
    };
    const insets = typeof mod?.useSafeAreaInsets === "function" ? mod.useSafeAreaInsets() : null;
    return { top: insets?.top ?? 0, bottom: insets?.bottom ?? 0 };
  } catch {
    return { top: 0, bottom: 0 };
  }
}

async function defaultLoad(slug: string) {
  const db = await getAppDb();
  const record = await getRecord(db, slug);
  const pages = record ? pagesOf(await getRecordPages(db, slug)) : [];
  return { record, pages };
}

export function fallbackMessage(kind: RendererKind | null, record: StoredRecord, reason: string | null): string {
  if (reason) return reason;
  if (!record.file) return record.display?.no_file || "No file is attached to this record. Its text, if any, is in Text mode.";
  const type = describeFileType(record.file);
  switch (kind) {
    case "archive": {
      const captured = record.file.snapshot?.captured;
      return `This record is an archived web page${captured ? ` captured ${captured}` : ""}. The app does not replay web pages; it opens on Glass Government in your browser.`;
    }
    case "download-only": {
      const size = formatBytes(record.file.bytes);
      return `This is ${articleFor(type)} ${type} file${size ? ` (${size})` : ""}. Save it on the record screen, then open it in another app.`;
    }
    default:
      return `This ${type} file can't be shown in the reader. Open the official source instead.`;
  }
}

export default function ReaderScreen(props: ReaderScreenProps) {
  const styles = useScaledStyles(baseStyles);
  const params = useRouteParams();
  const slug = props.slug ?? params.slug ?? "";
  const startPage = props.page !== undefined ? props.page : parsePageTarget(params.page);
  const { colors, radii, fontFamilies, reduceMotion, textScale } = useTheme();
  const layout = useLayout();
  const safeInsets = useSafeInsetsSafe();
  const insets = props.insets ?? safeInsets;
  const load = props.loadRecord ?? defaultLoad;

  const [loading, setLoading] = useState(true);
  const [record, setRecord] = useState<StoredRecord | null>(null);
  const [pages, setPages] = useState<PageTextEntry[]>([]);
  const [previewPath, setPreviewPath] = useState<string | null>(null);
  const [previewBusy, setPreviewBusy] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [pdfFailed, setPdfFailed] = useState(false);
  const [pdfTotalPages, setPdfTotalPages] = useState<number | null>(null);
  const [currentPage, setCurrentPage] = useState<number>(startPage ?? 1);
  const [searchOpen, setSearchOpen] = useState(false);
  const [listenOpen, setListenOpen] = useState(false);
  const [fullScreen, setFullScreen] = useState(false);
  const [isPlaying, setIsPlaying] = useState(false);
  const [ttsRate, setTtsRate] = useState(1.0);
  const [ttsVoices, setTtsVoices] = useState<ReadAloudVoiceOption[]>([]);
  const [ttsVoiceId, setTtsVoiceId] = useState<string | null>(null);
  const ttsVoiceName = ttsVoices.find((v) => v.identifier === ttsVoiceId)?.name ?? null;
  const [highlight, setHighlight] = useState<string | null>(null);
  const [jumpTo, setJumpTo] = useState<{ page: number; seq: number } | null>(null);
  const [cite, setCite] = useState<PageCite | null>(null);
  const titleRef = useRef<React.ComponentRef<typeof Text> | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setLoadError(null);
    setPreviewPath(null);
    setPreviewBusy(false);
    setPdfFailed(false);
    setPdfTotalPages(null);
    setCurrentPage(startPage ?? 1);
    setSearchOpen(false);
    setListenOpen(false);
    setFullScreen(false);
    setHighlight(null);
    setJumpTo(null);
    setCite(null);
    load(slug)
      .then(async (r) => {
        if (!active) return;
        setRecord(r.record);
        setPages(r.pages);
        const rec = r.record;
        if (
          rec &&
          rec.file &&
          !rec.file.snapshot &&
          rec.download_state !== "verified" &&
          rec.file.sha256 &&
          (rec.file.download_url || rec.file.url)
        ) {
          if (props.loadPreview) {
            setPreviewBusy(true);
            const path = await props.loadPreview(rec).catch(() => null);
            if (active && path) setPreviewPath(path);
            if (active) setPreviewBusy(false);
          } else if (!props.loadRecord) {
            try {
              const db = await getAppDb();
              const cached = await getExistingVerifiedPreview(db, rec);
              if (active && cached) {
                setPreviewPath(cached);
              } else if (shouldAutoPreview(rec.file.bytes)) {
                if (active) setPreviewBusy(true);
                const fetched = await fetchVerifiedPreview(db, rec);
                if (active && fetched.ok && fetched.path) {
                  setPreviewPath(fetched.path);
                }
                if (active) setPreviewBusy(false);
              }
            } catch {
              if (active) setPreviewBusy(false);
            }
          }
        }
      })
      .catch(() => {
        if (active) setLoadError("This record could not be loaded from the device.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [slug, load, props.loadPreview, props.loadRecord]);

  // Focus management: the title is the first thing a screen reader hears.
  useEffect(() => {
    if (loading || !titleRef.current) return;
    try {
      const node = typeof findNodeHandle === "function" ? findNodeHandle(titleRef.current) : null;
      if (node && typeof AccessibilityInfo.setAccessibilityFocus === "function") {
        AccessibilityInfo.setAccessibilityFocus(node);
      }
    } catch {
      // Not available (tests).
    }
  }, [loading]);

  const pagesWithText = useMemo(
    () => new Set(pages.filter((p) => (p.text ?? "").trim().length > 0).map((p) => p.n)),
    [pages],
  );

  const onPageChange = useCallback(
    (n: number, of?: number) => {
      setCurrentPage(n);
      if (typeof of === "number" && of > 0) {
        setPdfTotalPages(of);
      }
      void (async () => {
        try {
          await setLastReadPage(await getAppDb(), slug, n);
        } catch {
          // Reading position is a convenience; never block the reader on it.
        }
      })();
    },
    [slug],
  );

  const pageEntry = useCallback((n: number) => pages.find((p) => p.n === n), [pages]);

  useEffect(() => {
    const sync = (snap: ReadAloudState) => {
      // Another record may be the one playing.
      setIsPlaying(snap.status === "playing" && (!snap.slug || snap.slug === slug));
      setTtsRate(snap.rate);
      setTtsVoiceId(snap.voiceId);
    };
    sync(readAloudController.getState()); // it may already be playing from the record screen
    return readAloudController.subscribe(sync);
  }, [slug]);

  useEffect(() => {
    void readAloudController
      .getVoices()
      .then((list) =>
        setTtsVoices(list.map((v) => ({ identifier: v.id, name: v.name }))),
      )
      .catch(() => {});
  }, []);

  const pausedOnPage = useRef<number | null>(null);
  const skipToPage = (n: number) => {
    setJumpTo((j) => ({ page: n, seq: (j?.seq ?? 0) + 1 }));
    if (isPlaying) void readAloudController.goToPage(n);
  };

  const handleTogglePlay = useCallback(async () => {
    if (!record || pages.length === 0) return;
    if (isPlaying) {
      pausedOnPage.current = currentPage;
      await readAloudController.pause();
      return;
    }
    // Pick up where it paused, unless the reader has moved to another page since.
    const st = readAloudController.getState();
    const moved = pausedOnPage.current !== null && pausedOnPage.current !== currentPage;
    pausedOnPage.current = null;
    if (st.status === "paused" && st.slug === record.slug && !moved) {
      await readAloudController.resume();
      return;
    }
    readAloudController.loadDocument({
      slug: record.slug,
      title: record.title,
      pages,
      startPage: currentPage,
    });
    await readAloudController.play(currentPage);
  }, [record, pages, isPlaying, currentPage]);

  // Non-intrusive hardware keyboard shortcuts (iPadOS / macOS / Chromebook).
  // Every action still has a visible >= 44dp button equivalent.
  const knownTotalPages = pages.length > 0 ? pages.length : pdfTotalPages;
  useEffect(() => {
    const win =
      typeof globalThis !== "undefined"
        ? (globalThis as {
            addEventListener?: (type: string, fn: (e: unknown) => void) => void;
            removeEventListener?: (type: string, fn: (e: unknown) => void) => void;
          })
        : null;
    if (!win || typeof win.addEventListener !== "function") return;
    const onKeyDown = (raw: unknown) => {
      const event = raw as {
        key?: string;
        metaKey?: boolean;
        ctrlKey?: boolean;
        preventDefault?: () => void;
        target?: { tagName?: string };
      } | null;
      if ((event?.metaKey || event?.ctrlKey) && event?.key?.toLowerCase() === "f") {
        event.preventDefault?.();
        setSearchOpen(true);
        return;
      }
      const tag = (event?.target?.tagName ?? "").toUpperCase();
      if (tag === "INPUT" || tag === "TEXTAREA") return;
      if (event?.key === "Escape") {
        if (cite) setCite(null);
        else if (searchOpen) setSearchOpen(false);
        else if (listenOpen) setListenOpen(false);
        else if (fullScreen) setFullScreen(false);
        else goBack();
      } else if (event?.key === "ArrowLeft" && currentPage > 1) {
        setJumpTo((j) => ({ page: currentPage - 1, seq: (j?.seq ?? 0) + 1 }));
      } else if (event?.key === "ArrowRight" && (!knownTotalPages || currentPage < knownTotalPages)) {
        setJumpTo((j) => ({ page: currentPage + 1, seq: (j?.seq ?? 0) + 1 }));
      }
    };
    win.addEventListener("keydown", onKeyDown);
    return () => {
      win.removeEventListener?.("keydown", onKeyDown);
    };
  }, [cite, searchOpen, listenOpen, fullScreen, goBack, currentPage, knownTotalPages]);

  const header = (
    <View testID="reader-header" style={[styles.header, { borderColor: colors.rule, backgroundColor: colors.surface, paddingTop: 8 + insets.top }]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Close reader"
        onPress={goBack}
        style={[styles.close, minTouchTargetStyle, { borderColor: colors.rule, borderRadius: radii.radius }]}
      >
        <Text style={{ color: colors.ink, fontFamily: fontFamilies.display, fontSize: 16 * textScale, fontWeight: "700" }}>Close</Text>
      </Pressable>
      <Text
        ref={titleRef}
        accessibilityRole="header"
        style={[styles.title, { color: colors.ink, fontFamily: fontFamilies.display }]}
        testID="reader-title"
      >
        {record?.title ?? "Reader"}
      </Text>
    </View>
  );

  if (loading) {
    return (
      <View style={[styles.screen, { backgroundColor: colors["page-bg"], paddingBottom: insets.bottom }]}>
        {header}
        <ActivityIndicator accessibilityLabel="Loading record" />
      </View>
    );
  }

  if (!record) {
    return (
      <View style={[styles.screen, { backgroundColor: colors["page-bg"], paddingBottom: insets.bottom }]}>
        {header}
        <Fallback
          message={loadError ?? "This record is not on this device. It may have been removed from Glass Government."}
          actions={[{ key: "back", label: "Go back", onPress: goBack }]}
        />
      </View>
    );
  }

  const kind = pickRenderer(record.file);
  const source = resolveViewerSource(record, previewPath);
  const local = resolveLocalFile(record, previewPath);
  const officialUrl = record.archive_url && isAllowedExternalUrl(record.archive_url) ? record.archive_url : null;

  const actions: FallbackAction[] = [];
  if (pages.length > 0) {
    actions.push({
      key: "text",
      label: "Read in Text mode",
      hint: "Shows the document's text, which a screen reader can read.",
      onPress: () => openRecordScreen(slug, startPage, "text"),
    });
  }
  if (officialUrl) {
    actions.push({
      key: "source",
      label: "Open the official source",
      hint: "Opens in your browser.",
      onPress: () => void Linking.openURL(officialUrl),
    });
  }

  const needsSave = (k: RendererKind | null) => {
    actions.unshift({ key: "save", label: "Back to the record to save it", onPress: goBack });
    return k === "pdf" || k === "image" || k === "audio" || k === "video" || k === "text" || k === "table"
      ? "Save this record on the record screen to read it here. The reader opens only saved, checked files."
      : null;
  };

  let body: React.ReactNode = null;
  let reason: string | null = null;
  if (kind === "pdf") {
    if (source.kind === "pdf" && !pdfFailed) {
      body = (
        <PdfReader
          uri={source.uri}
          initialPage={startPage}
          pagesWithText={pagesWithText}
          reduceMotion={reduceMotion}
          onPageChange={onPageChange}
          onShowText={pages.length > 0 ? (n) => openRecordScreen(slug, n, "text") : undefined}
          onLoadError={() => setPdfFailed(true)}
          jumpTo={jumpTo}
        />
      );
    } else if (pdfFailed) {
      reason = "The saved PDF could not be opened. It may be damaged; delete it and save it again from the record screen.";
    } else {
      reason = needsSave(kind);
    }
  } else if (kind === "image") {
    if (local.kind === "local") {
      body = <ImageReader uri={local.uri} title={record.title} page={pages.find((p) => p.n === 1) ?? null} highlight={highlight} />;
    } else {
      reason = needsSave(kind);
    }
  } else if (kind === "audio" || kind === "video") {
    if (local.kind === "local") {
      body = (
        <MediaReader
          uri={local.uri}
          title={record.title}
          kind={kind}
          ext={record.file?.ext ?? ""}
          mime={record.file?.mime ?? ""}
          bytes={record.file?.bytes ?? 0}
          pages={pages}
        />
      );
    } else {
      reason = needsSave(kind);
    }
  } else if (kind === "text" || kind === "table") {
    if (local.kind === "local") {
      body =
        kind === "text" ? (
          <TextReader uri={local.uri} bytes={record.file?.bytes} />
        ) : (
          <TableReader uri={local.uri} title={record.title} ext={local.ext} bytes={record.file?.bytes} />
        );
    } else {
      reason = needsSave(kind);
    }
  } else if (kind === "download-only") {
    if (local.kind === "local" && record.file) {
      body = (
        <FileHandoff
          uri={local.uri}
          title={record.title}
          ext={local.ext}
          mime={record.file.mime}
          bytes={record.file.bytes}
          extraActions={actions}
        />
      );
    } else {
      actions.unshift({ key: "save", label: "Back to the record to save it", onPress: goBack });
    }
  } else if (kind === "archive") {
    const pageUrl = record.file?.snapshot?.page_url;
    const browserUrl = pageUrl && isAllowedExternalUrl(pageUrl) ? pageUrl : officialUrl;
    if (browserUrl) {
      actions.unshift({
        key: "browser",
        label: "Open in your browser",
        hint: "Opens the archived page on Glass Government.",
        onPress: () => void Linking.openURL(browserUrl),
      });
    }
  }
  if (previewBusy && !body && !loadError) {
    body = (
      <View style={{ padding: 20, alignItems: "center", gap: 8 }}>
        <ActivityIndicator accessibilityLabel="Loading preview" />
        <Text style={{ color: colors["ink-soft"], fontFamily: fontFamilies.display }}>
          Loading and verifying preview…
        </Text>
      </View>
    );
  }
  if (!body) {
    body = <Fallback message={fallbackMessage(kind, record, reason)} actions={actions} />;
  }

  // Search, cite and listen work wherever a renderer shows pages.json pages.
  const paged = (kind === "pdf" && source.kind === "pdf" && !pdfFailed) || (kind === "image" && local.kind === "local");
  const toolButton = (key: string, label: string, onPress: () => void, extra: object = {}) => (
    <Pressable
      key={key}
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      {...extra}
      style={[styles.tool, minTouchTargetStyle, { borderColor: colors.rule, backgroundColor: colors.surface, borderRadius: radii.radius }]}
    >
      <Text style={{ color: colors.ink, fontFamily: fontFamilies.display, fontSize: 15 * textScale, fontWeight: "700" }}>{label}</Text>
    </Pressable>
  );
  const totalPages = pages.length > 0 ? pages.length : pdfTotalPages;
  const tools = paged ? (
    <View style={[styles.tools, { borderColor: colors.rule }]}>
      {toolButton("search", "Search", () => setSearchOpen((v) => !v), { accessibilityState: { expanded: searchOpen } })}
      {toolButton("cite", "Cite this page", () => setCite(citePage(currentPage, pageEntry(currentPage), false, record, totalPages)))}
      {pages.length > 0
        ? toolButton("listen", listenOpen ? "Hide Read aloud" : "Read aloud", () => setListenOpen((v) => !v), {
            accessibilityState: { expanded: listenOpen },
            accessibilityHint: "Shows or hides the Read Aloud player inside the reader.",
          })
        : null}
      {toolButton("fullscreen", fullScreen ? "Exit full screen" : "Full screen", () => setFullScreen((v) => !v), {
        accessibilityState: { expanded: fullScreen },
      })}
    </View>
  ) : null;

  const hasDrawerPanels = Boolean((paged && searchOpen) || cite);
  const drawerContent = (
    <>
      {paged && searchOpen ? (
        <SearchPanel
          pages={pages}
          onQueryChange={(q) => setHighlight(q || null)}
          onJump={(n) => setJumpTo((j) => ({ page: n, seq: (j?.seq ?? 0) + 1 }))}
          onCite={(n) => setCite(citePage(n, pageEntry(n), true, record, totalPages))}
        />
      ) : null}
      {cite ? <CitePanel cite={cite} onClose={() => setCite(null)} /> : null}
    </>
  );

  return (
    <View testID="reader-screen" style={[styles.screen, { backgroundColor: colors["page-bg"], paddingBottom: insets.bottom }]}>
      {!fullScreen ? header : null}
      {!fullScreen ? tools : (
        <View style={[styles.tools, { borderColor: colors.rule, justifyContent: "flex-end", paddingTop: Math.max(8, insets.top) }]}>
          {toolButton("exit-fullscreen", "Show controls", () => setFullScreen(false))}
        </View>
      )}
      {!fullScreen && listenOpen && pages.length > 0 ? (
        <ReadAloudBar
          compact
          isPlaying={isPlaying}
          currentPage={currentPage}
          totalPages={pages.length}
          rate={ttsRate}
          voiceName={ttsVoiceName}
          voices={ttsVoices}
          disabled={pages.length === 0}
          onTogglePlay={() => void handleTogglePlay()}
          onPrevPage={() => skipToPage(Math.max(1, currentPage - 1))}
          onNextPage={() => skipToPage(Math.min(pages.length, currentPage + 1))}
          onSelectRate={(r) => {
            setTtsRate(r);
            void readAloudController.setRate(r);
          }}
          onSelectVoice={(identifier) => {
            setTtsVoiceId(identifier);
            void readAloudController.setVoice(identifier);
          }}
        />
      ) : null}
      {layout.allowSplit && hasDrawerPanels ? (
        <View style={styles.wideBody}>
          <View style={styles.wideViewer}>{body}</View>
          <View
            testID="reader-side-drawer"
            style={[styles.sideDrawer, { borderLeftColor: colors.rule, backgroundColor: colors.surface }]}
          >
            {drawerContent}
          </View>
        </View>
      ) : (
        <>
          {drawerContent}
          {body}
        </>
      )}
    </View>
  );
}

const baseStyles = StyleSheet.create({
  screen: { flex: 1 },
  header: { flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 10, paddingVertical: 8, borderBottomWidth: 1 },
  close: { borderWidth: 1, paddingHorizontal: 12, justifyContent: "center", alignItems: "center" },
  title: { flex: 1, fontSize: 18, fontWeight: "700" },
  tools: { flexDirection: "row", flexWrap: "wrap", gap: 8, padding: 8, borderBottomWidth: 1 },
  tool: { borderWidth: 1, paddingHorizontal: 12, justifyContent: "center", alignItems: "center" },
  wideBody: { flex: 1, flexDirection: "row" },
  wideViewer: { flex: 1, minWidth: 0 },
  sideDrawer: { width: 340, borderLeftWidth: 1 },
});
