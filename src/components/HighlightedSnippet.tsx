import React from "react";
import { StyleSheet, Text, type TextStyle, type StyleProp } from "react-native";
import { snippetParts, snippetText } from "../data/librarySearch";
import { useTheme } from "../theme/ThemeContext";

export interface HighlightedSnippetProps {
  snippet: string | null | undefined;
  numberOfLines?: number;
  style?: StyleProp<TextStyle>;
}

/**
 * A search excerpt with the matched words in bold, as the website marks them.
 * The search engine wraps matches in [ and ]; those marks are never shown.
 * Screen readers hear the plain excerpt.
 */
export function HighlightedSnippet({ snippet, numberOfLines = 3, style }: HighlightedSnippetProps) {
  const { colors } = useTheme();
  const parts = snippetParts(snippet);
  if (parts.length === 0) return null;
  return (
    <Text numberOfLines={numberOfLines} style={style} accessibilityLabel={snippetText(snippet)}>
      {parts.map((p, i) =>
        p.hit ? (
          <Text key={i} style={[styles.hit, { color: colors.ink }]}>
            {p.text}
          </Text>
        ) : (
          p.text
        ),
      )}
    </Text>
  );
}

const styles = StyleSheet.create({
  hit: { fontWeight: "700" },
});
