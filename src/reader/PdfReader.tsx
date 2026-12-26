import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AccessibilityInfo, Pressable, StyleSheet, Text, useWindowDimensions, View } from "react-native";
import { minTouchTargetStyle, useTheme } from "../theme/ThemeContext";
import { PageControls } from "./PageControls";
import { clampPage, pageLabel, ZOOM_STEPS, zoomIn, zoomOut } from "./pageNav";
import { SPREAD_MIN_WIDTH, spreadPagesFor } from "./contracts/spread";

/**
 * Full-screen PDF on react-native-pdf. Local verified files only (the caller
 * passes resolveViewerSource's uri; cache stays off so the viewer never makes
 * its own copy).
 *
 * Page state flows one way: the viewer reports the page it shows
 * (onPageChanged) and that is the only writer of `page`. Previous/Next/Go-to
 * call the viewer's setPage and wait for it to report back, so the controls
 * and the viewer can't fight.
 *
 * To a screen reader a rendered page is an image, so the page carries a label
 * saying so and whether the page has text, and a button opens that page's
 * text. No in-page text selection on Android (owner decision D2); Text mode is
 * the selection route.
 */
export interface PdfViewHandle {
  setPage(n: number): void;
}

export interface PdfReaderProps {
  uri: string;
  initialPage?: number | null;
  /** Page numbers that have text in pages.json (OCR or born-digital). */
  pagesWithText: ReadonlySet<number>;
  reduceMotion?: boolean;
  onPageChange?: (page: number, total: number) => void;
  onShowText?: (page: number) => void;
  onLoadError?: () => void;
  /** A page another control asked for (search, citations); seq makes repeats count. */
  jumpTo?: { page: number; seq: number } | null;
  /** Injected in tests; defaults to react-native-pdf. */
  PdfComponent?: React.ComponentType<Record<string, unknown>> | null;
}

function loadPdfComponent(): React.ComponentType<Record<string, unknown>> | null {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const mod = require("react-native-pdf") as { default?: React.ComponentType<Record<string, unknown>> };
    return mod?.default ?? null;
  } catch {
    return null;
  }
}

export function pageA11yLabel(page: number, total: number, hasText: boolean): string {
  return `${pageLabel(page, total)}, page image. ${
    hasText ? "Its text is available: use Read this page as text." : "This page has no text that can be read aloud."
  }`;
}

export function PdfReader({
  uri,
  initialPage,
  pagesWithText,
  reduceMotion = false,
  onPageChange,
  onShowText,
  onLoadError,
  jumpTo,
  PdfComponent,
}: PdfReaderProps) {
  const { colors, radii, fontFamilies, textScale, activeButtonStyle } = useTheme();
  const { width } = useWindowDimensions();
  const canSpread = width >= SPREAD_MIN_WIDTH;
  const Pdf = PdfComponent === undefined ? loadPdfComponent() : PdfComponent;
  const viewRef = useRef<PdfViewHandle | null>(null);
  const rightViewRef = useRef<PdfViewHandle | null>(null);
  const [page, setPage] = useState(initialPage && initialPage > 0 ? initialPage : 1);
  const [total, setTotal] = useState(0);
  const [spread, setSpread] = useState(false);
  // Two zoom values. `shownScale` is what the viewer reports (pinch or buttons);
  // `requestedScale` is the only one handed back to it, and only the + / -
  // buttons change it. Feeding every reported value back in made a loop: iOS
  // reports the scale rounded to 6 places, the prop then differs from the
  // view's own value, and the view snaps to the stale rounded value mid-pinch,
  // which showed as the page flashing while zooming.
  const [shownScale, setShownScale] = useState<number>(ZOOM_STEPS[0]);
  const [requestedScale, setRequestedScale] = useState<number>(ZOOM_STEPS[0]);
  const source = useMemo(() => ({ uri, cache: false }), [uri]);
  const requestZoom = useCallback(
    (next: number) => {
      // A button press must reach the view even when the pinch has since moved
      // it away from the last requested value; equal values send no prop change.
      setRequestedScale((prev) => (next === prev ? next + 1e-6 : next));
      setShownScale(next);
    },
    [],
  );
  const announced = useRef<number | null>(null);

  useEffect(() => {
    if (total <= 0 || announced.current === page) return;
    announced.current = page;
    AccessibilityInfo.announceForAccessibility(pageLabel(page, total));
  }, [page, total]);

  useEffect(() => {
    if (jumpTo && viewRef.current) viewRef.current.setPage(clampPage(jumpTo.page, total || jumpTo.page));
  }, [jumpTo, total]);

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
      const tag = (event?.target?.tagName ?? "").toUpperCase();
      if (tag === "INPUT" || tag === "TEXTAREA") return;
      if (event?.key === "+" || event?.key === "=") {
        event.preventDefault?.();
        requestZoom(zoomIn(shownScale));
      } else if (event?.key === "-") {
        event.preventDefault?.();
        requestZoom(zoomOut(shownScale));
      } else if ((event?.metaKey || event?.ctrlKey) && event?.key === "0") {
        event.preventDefault?.();
        requestZoom(ZOOM_STEPS[0]);
      }
    };
    win.addEventListener("keydown", onKeyDown);
    return () => {
      win.removeEventListener?.("keydown", onKeyDown);
    };
  }, [requestZoom, shownScale]);

  const goTo = useCallback(
    (n: number) => {
      const target = clampPage(n, total);
      if (viewRef.current) viewRef.current.setPage(target);
    },
    [total],
  );

  if (!Pdf) {
    return null;
  }

  const hasText = pagesWithText.has(page);
  const useSpread = spread && canSpread;
  const [leftSpreadPage, rightSpreadPage] = useSpread
    ? spreadPagesFor(page, total || page, "record")
    : [page, null];

  return (
    <View style={styles.fill}>
      <View
        style={[styles.fill, useSpread ? styles.spreadRow : null]}
        accessible
        accessibilityRole="image"
        accessibilityLabel={pageA11yLabel(page, total, hasText)}
        testID="pdf-page"
      >
        <Pdf
          ref={viewRef}
          source={source}
          page={useSpread && leftSpreadPage ? leftSpreadPage : initialPage && initialPage > 0 ? initialPage : 1}
          scale={requestedScale}
          minScale={ZOOM_STEPS[0]}
          maxScale={ZOOM_STEPS[ZOOM_STEPS.length - 1]}
          horizontal={false}
          enablePaging={false}
          fitPolicy={0}
          spacing={8}
          enableDoubleTapZoom={!reduceMotion}
          enableTextSelection={false}
          trustAllCerts={false}
          style={styles.fill}
          onLoadComplete={(n: number) => setTotal(n)}
          onPageChanged={(n: number, of: number) => {
            setPage(n);
            setTotal(of);
            onPageChange?.(n, of);
          }}
          onScaleChanged={(s: number) => setShownScale(s)}
          onError={() => onLoadError?.()}
        />
        {useSpread && rightSpreadPage ? (
          <Pdf
            ref={rightViewRef}
            source={source}
            page={rightSpreadPage}
            scale={requestedScale}
            minScale={ZOOM_STEPS[0]}
            maxScale={ZOOM_STEPS[ZOOM_STEPS.length - 1]}
            horizontal={false}
            enablePaging={false}
            fitPolicy={0}
            spacing={8}
            enableDoubleTapZoom={!reduceMotion}
            enableTextSelection={false}
            trustAllCerts={false}
            style={[styles.fill, { borderLeftWidth: 1, borderLeftColor: colors.rule }]}
            onError={() => onLoadError?.()}
          />
        ) : null}
      </View>
      <View style={styles.actionRow}>
        {onShowText ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={hasText ? `Read this page as text, page ${page}` : `No text on this page, page ${page}`}
            accessibilityState={{ disabled: !hasText }}
            disabled={!hasText}
            onPress={() => onShowText(page)}
            style={[
              styles.textButton,
              minTouchTargetStyle,
              { flex: 1, borderColor: colors.rule, backgroundColor: colors.surface, borderRadius: radii.radius, opacity: hasText ? 1 : 0.6 },
            ]}
          >
            <Text style={{ color: colors.ink, fontFamily: fontFamilies.display, fontSize: 15 * textScale, fontWeight: "700" }}>
              {hasText ? "Read this page as text" : "No text on this page"}
            </Text>
          </Pressable>
        ) : null}
        {canSpread ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={useSpread ? "Spread: On. Switch to single page view" : "Switch to two-page spread view"}
            accessibilityState={{ selected: useSpread }}
            onPress={() => setSpread((v) => !v)}
            style={[
              styles.textButton,
              minTouchTargetStyle,
              useSpread
                ? activeButtonStyle.container
                : { borderColor: colors.rule, backgroundColor: colors.surface },
              { borderRadius: radii.radius },
            ]}
          >
            <Text
              style={[
                { fontFamily: fontFamilies.display, fontSize: 15 * textScale, fontWeight: "700" },
                useSpread ? activeButtonStyle.text : { color: colors.ink },
              ]}
            >
              {useSpread ? "Spread: On" : "Two-page"}
            </Text>
          </Pressable>
        ) : null}
      </View>
      <PageControls
        page={page}
        total={total}
        onGoTo={goTo}
        scale={shownScale}
        onZoomIn={() => requestZoom(zoomIn(shownScale))}
        onZoomOut={() => requestZoom(zoomOut(shownScale))}
        canZoomIn={shownScale < ZOOM_STEPS[ZOOM_STEPS.length - 1]}
        canZoomOut={shownScale > ZOOM_STEPS[0]}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  spreadRow: { flexDirection: "row" },
  actionRow: { flexDirection: "row", gap: 8, marginHorizontal: 8, marginTop: 6 },
  textButton: { borderWidth: 1, paddingHorizontal: 12, justifyContent: "center", alignItems: "center" },
});
