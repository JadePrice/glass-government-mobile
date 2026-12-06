import React, { useState } from "react";
import { Image, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { minTouchTargetStyle, useTheme, useScaledStyles } from "../theme/ThemeContext";
import type { OcrBox, PageTextEntry } from "../types/contracts";
import { MACHINE_TEXT_NOTICE } from "./contracts/messages";
import { ZOOM_STEPS, zoomIn, zoomLabel, zoomOut } from "./pageNav";

/**
 * A saved, verified image (jpg, png, gif, webp). Zoom and rotation have
 * buttons (pinch zoom also works on iOS through the scroll view). The image is
 * labeled for screen readers with a route to its text: the OCR transcript
 * opens below it, under the machine-read notice. OCR boxes from pages.json
 * outline matches when `highlight` is set; they are hidden from screen readers,
 * which get the transcript instead.
 *
 * Multi-image page sets (per-page image_url in pages.json) are not shown: those
 * images carry no SHA-256, and the reader opens only checked files.
 */
export interface ImageReaderProps {
  uri: string;
  title: string;
  /** pages.json entry for the image (page 1), if any. */
  page?: PageTextEntry | null;
  highlight?: string | null;
}

export const ROTATIONS = [0, 90, 180, 270] as const;

export function nextRotation(deg: number): number {
  const i = ROTATIONS.indexOf(deg as (typeof ROTATIONS)[number]);
  return ROTATIONS[(i + 1) % ROTATIONS.length];
}

export function matchingBoxes(boxes: OcrBox[] | undefined, query: string | null | undefined): OcrBox[] {
  const q = (query ?? "").trim().toLowerCase();
  if (!q || !boxes) return [];
  return boxes.filter((b) => (b.text ?? "").toLowerCase().includes(q));
}

export function imageA11yLabel(title: string, hasText: boolean): string {
  return `${title}, scanned image. ${hasText ? "Its text is available: use Show text." : "This image has no machine-read text."}`;
}

export function ImageReader({ uri, title, page, highlight }: ImageReaderProps) {
  const styles = useScaledStyles(baseStyles);
  const { colors, status, radii, fontFamilies, textScale } = useTheme();
  const [scale, setScale] = useState<number>(ZOOM_STEPS[0]);
  const [rotation, setRotation] = useState(0);
  const [showText, setShowText] = useState(false);
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  const [failed, setFailed] = useState(false);

  const text = (page?.text ?? "").trim();
  const hasText = text.length > 0;
  const hits = matchingBoxes(page?.boxes, highlight);
  const baseWidth = 340;
  const aspect = size && size.w > 0 ? size.h / size.w : 1.3;
  const w = baseWidth * scale;
  const h = w * aspect;

  const button = (key: string, label: string, body: string, onPress: () => void, extra: object = {}) => (
    <Pressable
      key={key}
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      {...extra}
      style={[
        styles.button,
        minTouchTargetStyle,
        { borderColor: colors.rule, backgroundColor: colors.surface, borderRadius: radii.radius },
      ]}
    >
      <Text style={[styles.buttonText, { color: colors.ink, fontFamily: fontFamilies.display }]}>{body}</Text>
    </Pressable>
  );

  return (
    <View style={styles.fill}>
      <ScrollView style={styles.fill} contentContainerStyle={styles.center} maximumZoomScale={4} minimumZoomScale={1} horizontal={false}>
        <ScrollView horizontal contentContainerStyle={styles.center}>
          {failed ? (
            <Text accessibilityRole="text" style={{ color: status["warn-ink"], fontFamily: fontFamilies.body, padding: 16 }}>
              This image could not be opened on this device. Its text, if any, is below.
            </Text>
          ) : (
            <View
              accessible
              accessibilityRole="image"
              accessibilityLabel={imageA11yLabel(title, hasText)}
              style={{ width: w, height: h, transform: [{ rotate: `${rotation}deg` }] }}
              testID="image-page"
            >
              <Image
                source={{ uri }}
                style={{ width: w, height: h }}
                resizeMode="contain"
                onLoad={(e: { nativeEvent?: { source?: { width: number; height: number } } }) => {
                  const src = e?.nativeEvent?.source;
                  if (src && src.width > 0) setSize({ w: src.width, h: src.height });
                }}
                onError={() => setFailed(true)}
              />
              {hits.map((b, i) => {
                const [ymin, xmin, ymax, xmax] = b.box;
                return (
                  <View
                    key={i}
                    accessibilityElementsHidden
                    importantForAccessibility="no-hide-descendants"
                    pointerEvents="none"
                    testID="ocr-box"
                    style={{
                      position: "absolute",
                      top: ymin * h,
                      left: xmin * w,
                      height: (ymax - ymin) * h,
                      width: (xmax - xmin) * w,
                      borderWidth: 2,
                      borderColor: status["warn-border"],
                      backgroundColor: "rgba(255, 214, 10, 0.25)",
                    }}
                  />
                );
              })}
            </View>
          )}
        </ScrollView>
      </ScrollView>
      <View style={[styles.bar, { borderColor: colors.rule, backgroundColor: colors["page-bg"] }]}>
        {button("zoom-out", `Zoom out, now ${zoomLabel(scale)}`, "−", () => setScale((s) => zoomOut(s)), {
          disabled: scale <= ZOOM_STEPS[0],
          accessibilityState: { disabled: scale <= ZOOM_STEPS[0] },
        })}
        {button("zoom-in", `Zoom in, now ${zoomLabel(scale)}`, "+", () => setScale((s) => zoomIn(s)), {
          disabled: scale >= ZOOM_STEPS[ZOOM_STEPS.length - 1],
          accessibilityState: { disabled: scale >= ZOOM_STEPS[ZOOM_STEPS.length - 1] },
        })}
        {button("rotate", `Rotate a quarter turn, now ${rotation} degrees`, "Rotate", () => setRotation((r) => nextRotation(r)))}
        {hasText
          ? button("text", showText ? "Hide text" : "Show text", showText ? "Hide text" : "Show text", () => setShowText((v) => !v), {
              accessibilityState: { expanded: showText },
            })
          : null}
      </View>
      {showText && hasText ? (
        <ScrollView style={[styles.transcript, { borderColor: colors.rule }]} testID="image-transcript">
          <Text accessibilityRole="text" style={{ color: status["warn-ink"], fontFamily: fontFamilies.body, fontSize: 14 * textScale, marginBottom: 8 }}>
            {MACHINE_TEXT_NOTICE}
          </Text>
          <Text selectable style={{ color: colors.ink, fontFamily: fontFamilies.body, fontSize: 16 * textScale, lineHeight: 24 * textScale }}>
            {text}
          </Text>
        </ScrollView>
      ) : null}
    </View>
  );
}

const baseStyles = StyleSheet.create({
  fill: { flex: 1 },
  center: { alignItems: "center", justifyContent: "center", flexGrow: 1 },
  bar: { flexDirection: "row", flexWrap: "wrap", gap: 8, padding: 8, borderTopWidth: 1 },
  button: { borderWidth: 1, paddingHorizontal: 12, justifyContent: "center", alignItems: "center" },
  buttonText: { fontSize: 16, fontWeight: "700" },
  transcript: { maxHeight: 260, borderTopWidth: 1, padding: 12 },
});
