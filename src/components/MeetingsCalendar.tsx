import React, { useEffect, useMemo, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import type { StaticMeetingEvent } from "../types/contracts";
import { minTouchTargetStyle, TOUCH_TARGET_MIN, useScaledStyles, useTheme } from "../theme/ThemeContext";
import { useLayout } from "../theme/useLayout";

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;
const MONTH_NAMES = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
] as const;

export interface MeetingsCalendarProps {
  events: StaticMeetingEvent[];
  selectedDate: string | null;
  onSelectDate: (isoDate: string) => void;
}

export function isoDateParts(date: Date): { year: number; month: number; iso: string } {
  const year = date.getFullYear();
  const month = date.getMonth();
  const day = date.getDate();
  const iso = `${year}-${String(month + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
  return { year, month, iso };
}

export function buildMonthCells(
  year: number,
  month: number,
): Array<{ iso: string | null; day: number | null }> {
  const firstDow = new Date(year, month, 1).getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const cells: Array<{ iso: string | null; day: number | null }> = [];
  for (let i = 0; i < firstDow; i++) {
    cells.push({ iso: null, day: null });
  }
  for (let d = 1; d <= daysInMonth; d++) {
    const iso = `${year}-${String(month + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
    cells.push({ iso, day: d });
  }
  while (cells.length % 7 !== 0) {
    cells.push({ iso: null, day: null });
  }
  return cells;
}

export function buildWeekCells(
  anchorIso: string,
): Array<{ iso: string; day: number }> {
  const parts = anchorIso.slice(0, 10).split("-").map(Number);
  const base =
    parts.length === 3 && parts.every((n) => Number.isFinite(n))
      ? new Date(parts[0], parts[1] - 1, parts[2])
      : new Date();
  const sunday = new Date(base.getFullYear(), base.getMonth(), base.getDate() - base.getDay());
  const out: Array<{ iso: string; day: number }> = [];
  for (let i = 0; i < 7; i++) {
    const d = new Date(sunday.getFullYear(), sunday.getMonth(), sunday.getDate() + i);
    const { iso } = isoDateParts(d);
    out.push({ iso, day: d.getDate() });
  }
  return out;
}

export function MeetingsCalendar({
  events,
  selectedDate,
  onSelectDate,
}: MeetingsCalendarProps) {
  const styles = useScaledStyles(baseStyles);
  const { colors, status, radii, fontFamilies, activeButtonStyle } = useTheme();
  const layout = useLayout();
  const todayIso = useMemo(() => isoDateParts(new Date()).iso, []);

  const initialAnchor = useMemo(() => {
    if (selectedDate && /^\d{4}-\d{2}/.test(selectedDate)) {
      const [y, m] = selectedDate.split("-").map(Number);
      return { year: y, month: m - 1 };
    }
    const firstDated = events.find((e) => /^\d{4}-\d{2}-\d{2}/.test(e.date));
    if (firstDated) {
      const [y, m] = firstDated.date.split("-").map(Number);
      return { year: y, month: m - 1 };
    }
    const now = isoDateParts(new Date());
    return { year: now.year, month: now.month };
  }, [selectedDate, events]);

  const [cursor, setCursor] = useState(initialAnchor);
  // Follow a day chosen outside the calendar, such as the next meeting once it loads.
  useEffect(() => {
    if (!selectedDate || !/^\d{4}-\d{2}/.test(selectedDate)) return;
    const [year, m] = selectedDate.split("-").map(Number);
    setCursor({ year, month: m - 1 });
  }, [selectedDate]);
  const [calMode, setCalMode] = useState<"month" | "week">("month");

  const countByDate = useMemo(() => {
    const map = new Map<string, number>();
    for (const ev of events) {
      const key = (ev.date ?? "").slice(0, 10);
      if (/^\d{4}-\d{2}-\d{2}$/.test(key)) {
        map.set(key, (map.get(key) ?? 0) + 1);
      }
    }
    return map;
  }, [events]);

  const cells = useMemo(() => buildMonthCells(cursor.year, cursor.month), [cursor]);
  const weekCells = useMemo(
    () => buildWeekCells(selectedDate || todayIso),
    [selectedDate, todayIso],
  );
  const rows = useMemo(() => {
    if (calMode === "week") {
      return [weekCells];
    }
    const out: Array<Array<{ iso: string | null; day: number | null }>> = [];
    for (let i = 0; i < cells.length; i += 7) {
      out.push(cells.slice(i, i + 7));
    }
    return out;
  }, [calMode, cells, weekCells]);

  const stepMonth = (delta: number) => {
    if (calMode === "week") {
      const anchor = (selectedDate || todayIso).slice(0, 10).split("-").map(Number);
      const base =
        anchor.length === 3 && anchor.every((n) => Number.isFinite(n))
          ? new Date(anchor[0], anchor[1] - 1, anchor[2] + delta * 7)
          : new Date();
      const { year, month, iso } = isoDateParts(base);
      setCursor({ year, month });
      onSelectDate(iso);
      return;
    }
    const next = new Date(cursor.year, cursor.month + delta, 1);
    setCursor({ year: next.getFullYear(), month: next.getMonth() });
  };

  const monthTitle = `${MONTH_NAMES[cursor.month]} ${cursor.year}`;

  return (
    <View
      style={[
        styles.wrap,
        {
          backgroundColor: colors.surface,
          borderColor: colors.rule,
          borderRadius: radii.radius,
        },
      ]}
    >
      <View style={styles.navRow}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={calMode === "week" ? "Previous week" : "Previous month"}
          onPress={() => stepMonth(-1)}
          style={[
            styles.navBtn,
            minTouchTargetStyle,
            {
              borderColor: colors.rule,
              backgroundColor: colors["surface-sunk"],
              borderRadius: radii.radius,
            },
          ]}
        >
          <Text style={[styles.navText, { color: colors.ink, fontFamily: fontFamilies.display }]}>
            Prev
          </Text>
        </Pressable>

        <Text
          accessibilityRole="header"
          style={[styles.monthTitle, { color: colors.ink, fontFamily: fontFamilies.display }]}
        >
          {monthTitle}
        </Text>

        <View style={styles.navRight}>
          {!layout.isCompact ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={calMode === "month" ? "Switch to week view" : "Switch to month view"}
              onPress={() => setCalMode((m) => (m === "month" ? "week" : "month"))}
              style={[
                styles.navBtn,
                minTouchTargetStyle,
                {
                  borderColor: colors.rule,
                  backgroundColor: colors["surface-sunk"],
                  borderRadius: radii.radius,
                },
              ]}
            >
              <Text style={[styles.navText, { color: colors.ink, fontFamily: fontFamilies.display }]}>
                {calMode === "month" ? "Week" : "Month"}
              </Text>
            </Pressable>
          ) : null}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Jump to current month"
            onPress={() => {
              const now = isoDateParts(new Date());
              setCursor({ year: now.year, month: now.month });
              onSelectDate(now.iso);
            }}
            style={[
              styles.navBtn,
              minTouchTargetStyle,
              {
                borderColor: colors.rule,
                backgroundColor: colors["surface-sunk"],
                borderRadius: radii.radius,
              },
            ]}
          >
            <Text style={[styles.navText, { color: colors.ink, fontFamily: fontFamilies.display }]}>
              Today
            </Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={calMode === "week" ? "Next week" : "Next month"}
            onPress={() => stepMonth(1)}
            style={[
              styles.navBtn,
              minTouchTargetStyle,
              {
                borderColor: colors.rule,
                backgroundColor: colors["surface-sunk"],
                borderRadius: radii.radius,
              },
            ]}
          >
            <Text style={[styles.navText, { color: colors.ink, fontFamily: fontFamilies.display }]}>
              Next
            </Text>
          </Pressable>
        </View>
      </View>

      <View style={styles.weekRow}>
        {WEEKDAYS.map((dayName) => (
          <Text
            key={dayName}
            style={[styles.weekCell, { color: colors["ink-soft"], fontFamily: fontFamilies.display }]}
          >
            {dayName}
          </Text>
        ))}
      </View>

      <View style={styles.grid}>
        {rows.map((row, rowIdx) => (
          <View key={`row-${rowIdx}`} style={styles.weekRow}>
            {row.map((cell, cellIdx) => {
              if (!cell.iso || cell.day === null) {
                return <View key={`empty-${rowIdx}-${cellIdx}`} style={[styles.dayCellSpacer, minTouchTargetStyle]} />;
              }
              const count = countByDate.get(cell.iso) ?? 0;
              const isSelected = selectedDate === cell.iso;
              const isToday = cell.iso === todayIso;
              // A week can span two months, so read the date from the cell, not the title.
              const [cy, cm] = cell.iso.split("-").map(Number);
              const label = `${MONTH_NAMES[cm - 1]} ${cell.day}, ${cy}, ${count} ${count === 1 ? "meeting" : "meetings"}`;
              return (
                <Pressable
                  key={cell.iso}
                  focusable
                  accessibilityRole="button"
                  accessibilityLabel={label}
                  accessibilityState={{ selected: isSelected }}
                  onPress={() => onSelectDate(cell.iso!)}
                  style={[
                    styles.dayCell,
                    minTouchTargetStyle,
                    {
                      minHeight: layout.isWide ? 72 : layout.isMedium ? 60 : TOUCH_TARGET_MIN,
                      borderWidth: isToday || isSelected ? 2 : 1,
                      borderColor: isSelected
                        ? colors.accent
                        : isToday
                          ? colors.focus
                          : colors.rule,
                      backgroundColor: isSelected
                        ? activeButtonStyle.container.backgroundColor
                        : count > 0
                          ? status["ok-bg"]
                          : colors["page-bg"],
                      borderRadius: radii.radius,
                    },
                  ]}
                >
                  <Text
                    style={[
                      styles.dayNum,
                      isSelected ? activeButtonStyle.text : { color: colors.ink },
                      { fontFamily: fontFamilies.display },
                    ]}
                  >
                    {cell.day}
                  </Text>
                  {count > 0 ? (
                    <Text
                      style={[
                        styles.dayCount,
                        isSelected ? activeButtonStyle.text : { color: status["ok-ink"] },
                        { fontFamily: fontFamilies.mono },
                      ]}
                    >
                      {!layout.isCompact ? `${count} ${count === 1 ? "mtg" : "mtgs"}` : count}
                    </Text>
                  ) : null}
                </Pressable>
              );
            })}
          </View>
        ))}
      </View>
    </View>
  );
}

const baseStyles = StyleSheet.create({
  wrap: {
    borderWidth: 1,
    padding: 10,
    gap: 8,
  },
  navRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    flexWrap: "wrap",
    gap: 8,
  },
  navRight: {
    flexDirection: "row",
    gap: 8,
  },
  navBtn: {
    borderWidth: 1,
    paddingHorizontal: 10,
    paddingVertical: 8,
    alignItems: "center",
    justifyContent: "center",
  },
  navText: { fontSize: 13, fontWeight: "700" },
  monthTitle: { fontSize: 16, fontWeight: "700" },
  weekRow: {
    flexDirection: "row",
    gap: 4,
  },
  weekCell: {
    flex: 1,
    minWidth: TOUCH_TARGET_MIN, // as wide as a day, so the columns line up
    textAlign: "center",
    fontSize: 12,
    fontWeight: "700",
  },
  grid: {
    gap: 4,
  },
  dayCellSpacer: {
    flex: 1,
    minHeight: TOUCH_TARGET_MIN,
  },
  dayCell: {
    flex: 1,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 4,
    gap: 1,
  },
  dayNum: { fontSize: 13, fontWeight: "700" },
  dayCount: { fontSize: 11, fontWeight: "700" },
});
