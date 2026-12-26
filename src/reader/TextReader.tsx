import React, { useEffect, useMemo, useState } from "react";
import { ActivityIndicator, FlatList, Pressable, StyleSheet, Text, View } from "react-native";
import { readText } from "../data/files";
import { minTouchTargetStyle, useTheme, useScaledStyles } from "../theme/ThemeContext";
import { StatusText } from "../components/StatusText";

/**
 * A saved, verified text file (txt, md, json, xml, html) shown verbatim:
 * selectable, never rendered as HTML or Markdown. Over 1 MB it is not shown,
 * with the web's message. A-/A+ scale the text on top of the system size.
 */
export const MAX_TEXT_BYTES = 1024 * 1024;
export const TEXT_TOO_LARGE = "This text file is too large to show here.";

/** Split into blocks for a virtualized list, keeping every character. */
export function textBlocks(text: string, maxChars = 4000): string[] {
  const out: string[] = [];
  const pieces = text.split("\n\n");
  const parts = pieces.map((p, i) => (i < pieces.length - 1 ? `${p}\n\n` : p));
  for (const part of parts) {
    for (let i = 0; i < part.length; i += maxChars) out.push(part.slice(i, i + maxChars));
  }
  return out.length ? out : [""];
}

export interface TextReaderProps {
  uri: string;
  bytes?: number | null;
  /** Injected in tests. */
  read?: (uri: string) => Promise<string>;
  onTooLarge?: () => void;
}

const SIZES = [14, 16, 18, 21, 24, 28];

export function TextReader({ uri, bytes, read = readText, onTooLarge }: TextReaderProps) {
  const styles = useScaledStyles(baseStyles);
  const { colors, radii, fontFamilies, textScale } = useTheme();
  const tooLarge = typeof bytes === "number" && bytes > MAX_TEXT_BYTES;
  const [text, setText] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [sizeIdx, setSizeIdx] = useState(1);

  useEffect(() => {
    if (tooLarge) {
      onTooLarge?.();
      return;
    }
    let active = true;
    read(uri)
      .then((t) => {
        if (!active) return;
        if (t.length > MAX_TEXT_BYTES) {
          setError(TEXT_TOO_LARGE);
          onTooLarge?.();
        } else setText(t);
      })
      .catch(() => active && setError("This text file could not be read on this device."));
    return () => {
      active = false;
    };
  }, [uri, tooLarge, read, onTooLarge]);

  const blocks = useMemo(() => (text === null ? [] : textBlocks(text)), [text]);
  const size = SIZES[sizeIdx];

  if (tooLarge || error) {
    return (
      <StatusText accessibilityRole="text" style={[styles.message, { color: colors.ink, fontFamily: fontFamilies.body }]}>
        {tooLarge ? TEXT_TOO_LARGE : error}
      </StatusText>
    );
  }
  if (text === null) return <ActivityIndicator accessibilityLabel="Loading text" />;

  const sizeButton = (label: string, body: string, delta: number) => {
    const disabled = sizeIdx + delta < 0 || sizeIdx + delta >= SIZES.length;
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityState={{ disabled }}
        disabled={disabled}
        onPress={() => setSizeIdx((i) => i + delta)}
        style={[styles.button, minTouchTargetStyle, { borderColor: colors.rule, backgroundColor: colors.surface, borderRadius: radii.radius, opacity: disabled ? 0.5 : 1 }]}
      >
        <Text style={{ color: colors.ink, fontFamily: fontFamilies.display, fontSize: 16 * textScale, fontWeight: "700" }}>{body}</Text>
      </Pressable>
    );
  };

  return (
    <View style={styles.fill}>
      <View style={[styles.bar, { borderColor: colors.rule }]}>
        {sizeButton("Smaller text", "A−", -1)}
        {sizeButton("Larger text", "A+", 1)}
      </View>
      <FlatList
        data={blocks}
        keyExtractor={(_b, i) => String(i)}
        renderItem={({ item }) => (
          <Text selectable style={{ color: colors.ink, fontFamily: fontFamilies.mono, fontSize: size * textScale, lineHeight: Math.round(size * textScale * 1.5) }}>
            {item}
          </Text>
        )}
        contentContainerStyle={styles.content}
        testID="text-reader"
      />
    </View>
  );
}

const baseStyles = StyleSheet.create({
  fill: { flex: 1 },
  content: { paddingHorizontal: 10, paddingVertical: 14 },
  bar: { flexDirection: "row", gap: 8, padding: 8, borderBottomWidth: 1 },
  button: { borderWidth: 1, paddingHorizontal: 12, justifyContent: "center", alignItems: "center" },
  message: { fontSize: 16, lineHeight: 22, padding: 16 },
});
