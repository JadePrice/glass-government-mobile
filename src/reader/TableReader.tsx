import React, { useEffect, useMemo, useState } from "react";
import { ActivityIndicator, FlatList, Pressable, ScrollView, Share, StyleSheet, Text, TextInput, View } from "react-native";
import { readText } from "../data/files";
import { minTouchTargetStyle, useTheme, useScaledStyles } from "../theme/ThemeContext";
import { parseDelimited } from "./contracts/delimited";
import {
  cellLabel,
  filterRows,
  MAX_TABLE_BYTES,
  nextSort,
  rowCitation,
  sortRows,
  TABLE_TOO_LARGE,
  toTable,
  type SortDir,
  type TableRow,
} from "./contracts/tableOps";
import { StatusText } from "../components/StatusText";

/**
 * A saved, verified csv/tsv parsed with the engine's parser (ported, checked
 * against its vectors). Rows are virtualized; the filter field and header
 * sort buttons follow the web's rules. Each cell is labeled with its column
 * header and row number; tapping a cell selects it for citation, shared
 * through the system share sheet (which offers Copy). Over 5 MB the table is
 * not shown, with the web's message.
 */
export interface TableReaderProps {
  uri: string;
  title: string;
  ext: string;
  bytes?: number | null;
  read?: (uri: string) => Promise<string>;
  share?: (message: string) => Promise<unknown>;
  onTooLarge?: () => void;
}

const CELL_WIDTH = 150;

export function TableReader({ uri, title, ext, bytes, read = readText, share, onTooLarge }: TableReaderProps) {
  const styles = useScaledStyles(baseStyles);
  const { colors, status, radii, fontFamilies } = useTheme();
  const tooLarge = typeof bytes === "number" && bytes > MAX_TABLE_BYTES;
  const [data, setData] = useState<{ headers: string[]; rows: TableRow[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<{ col: number; dir: SortDir }>({ col: -1, dir: "none" });
  const [selected, setSelected] = useState<{ row: TableRow; col: number | null } | null>(null);

  useEffect(() => {
    if (tooLarge) {
      onTooLarge?.();
      return;
    }
    let active = true;
    read(uri)
      .then((t) => {
        if (!active) return;
        if (t.length > MAX_TABLE_BYTES) {
          setError(TABLE_TOO_LARGE);
          onTooLarge?.();
          return;
        }
        setData(toTable(parseDelimited(t, ext.toLowerCase() === "tsv" ? "\t" : null).rows));
      })
      .catch(() => active && setError("This table could not be read on this device."));
    return () => {
      active = false;
    };
  }, [uri, ext, tooLarge, read, onTooLarge]);

  const shown = useMemo(
    () => (data ? sortRows(filterRows(data.rows, query), sort.col, sort.dir) : []),
    [data, query, sort],
  );

  if (tooLarge || error) {
    return (
      <StatusText accessibilityRole="text" style={[styles.message, { color: colors.ink, fontFamily: fontFamilies.body }]}>
        {tooLarge ? TABLE_TOO_LARGE : error}
      </StatusText>
    );
  }
  if (!data) return <ActivityIndicator accessibilityLabel="Loading table" />;

  const headers = data.headers;
  const citation = selected ? rowCitation(title, headers, selected.row, selected.col) : null;
  const doShare = share ?? ((message: string) => Share.share({ message }));
  const width = (headers.length + 1) * CELL_WIDTH;

  return (
    <View style={styles.fill}>
      <View style={[styles.bar, { borderColor: colors.rule }]}>
        <TextInput
          accessibilityLabel="Filter rows"
          value={query}
          onChangeText={setQuery}
          placeholder="Filter rows"
          placeholderTextColor={colors["ink-soft"]}
          style={[styles.input, minTouchTargetStyle, { borderColor: colors.rule, color: colors.ink, borderRadius: radii.radius, fontFamily: fontFamilies.body }]}
        />
        <StatusText accessibilityRole="text" style={{ color: colors["ink-soft"], fontFamily: fontFamilies.body }} testID="row-count">
          {shown.length === data.rows.length ? `${data.rows.length} rows` : `${shown.length} of ${data.rows.length} rows`}
        </StatusText>
      </View>
      {citation ? (
        <View style={[styles.cite, { borderColor: status["warn-border"], backgroundColor: status["warn-bg"] }]}>
          <Text selectable style={{ color: status["warn-ink"], fontFamily: fontFamilies.mono, flex: 1 }} testID="table-citation">
            {citation}
          </Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Share citation for this row"
            accessibilityHint="Opens the share sheet, which can copy it."
            onPress={() => void doShare(citation)}
            style={[styles.button, minTouchTargetStyle, { borderColor: colors.rule, backgroundColor: colors.surface, borderRadius: radii.radius }]}
          >
            <Text style={{ color: colors.ink, fontFamily: fontFamilies.display, fontWeight: "700" }}>Share citation</Text>
          </Pressable>
        </View>
      ) : null}
      <ScrollView horizontal>
        <View style={{ width }}>
          <View style={[styles.row, { borderColor: colors.rule, backgroundColor: colors.surface }]} accessibilityRole="header">
            <Text style={[styles.cell, { color: colors.ink, fontFamily: fontFamilies.display }]}>#</Text>
            {headers.map((h, i) => {
              const dir = sort.col === i ? sort.dir : "none";
              const stateWord = dir === "asc" ? "sorted ascending" : dir === "desc" ? "sorted descending" : "not sorted";
              return (
                <Pressable
                  key={i}
                  accessibilityRole="button"
                  accessibilityLabel={`${h || `Column ${i + 1}`}, ${stateWord}. Sort`}
                  onPress={() => setSort((s) => nextSort(s, i))}
                  style={[styles.cell, minTouchTargetStyle]}
                >
                  <Text style={{ color: colors.ink, fontFamily: fontFamilies.display, fontWeight: "700" }}>
                    {h}
                    {dir === "asc" ? " ▲" : dir === "desc" ? " ▼" : ""}
                  </Text>
                </Pressable>
              );
            })}
          </View>
          <FlatList
            data={shown}
            keyExtractor={(r) => String(r.n)}
            initialNumToRender={30}
            testID="table-rows"
            renderItem={({ item }) => (
              <View style={[styles.row, { borderColor: colors.rule }]}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Row ${item.n}. Cite this row`}
                  accessibilityState={{ selected: selected?.row.n === item.n && selected.col === null }}
                  onPress={() => setSelected({ row: item, col: null })}
                  style={[styles.cell, minTouchTargetStyle]}
                >
                  <Text style={{ color: colors["ink-soft"], fontFamily: fontFamilies.mono }}>{item.n}</Text>
                </Pressable>
                {headers.map((_h, c) => (
                  <Pressable
                    key={c}
                    accessibilityRole="button"
                    accessibilityLabel={cellLabel(headers, item, c)}
                    accessibilityHint="Selects this cell for citation."
                    accessibilityState={{ selected: selected?.row.n === item.n && selected.col === c }}
                    onPress={() => setSelected({ row: item, col: c })}
                    style={[styles.cell, minTouchTargetStyle]}
                  >
                    <Text selectable style={{ color: colors.ink, fontFamily: fontFamilies.body }}>
                      {item.cells[c] ?? ""}
                    </Text>
                  </Pressable>
                ))}
              </View>
            )}
          />
        </View>
      </ScrollView>
    </View>
  );
}

const baseStyles = StyleSheet.create({
  fill: { flex: 1 },
  bar: { flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 8, padding: 8, borderBottomWidth: 1 },
  input: { borderWidth: 1, paddingHorizontal: 10, fontSize: 16, minWidth: 180, flexGrow: 1 },
  cite: { flexDirection: "row", alignItems: "center", gap: 8, padding: 8, borderWidth: 1, margin: 8 },
  button: { borderWidth: 1, paddingHorizontal: 12, justifyContent: "center", alignItems: "center" },
  row: { flexDirection: "row", borderBottomWidth: 1 },
  cell: { width: CELL_WIDTH, padding: 8, justifyContent: "center" },
  message: { fontSize: 16, lineHeight: 22, padding: 16 },
});
