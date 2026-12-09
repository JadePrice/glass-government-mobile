import type { LiveMeetingDetail, StaticMeetingEvent } from "../types/contracts";

export interface SqliteAdapter {
  execAsync?(sql: string): Promise<void>;
  runAsync(sql: string, params?: unknown[]): Promise<unknown>;
  getFirstAsync<T = Record<string, unknown>>(
    sql: string,
    params?: unknown[]
  ): Promise<T | null>;
  getAllAsync<T = Record<string, unknown>>(
    sql: string,
    params?: unknown[]
  ): Promise<T[]>;
  withTransactionAsync?<T>(fn: () => Promise<T>): Promise<T>;
}

export interface NotificationsAdapter {
  getPermissionsAsync(): Promise<{ status: string }>;
  requestPermissionsAsync(): Promise<{ status: string }>;
  scheduleNotificationAsync(request: {
    content: {
      title: string;
      body: string;
      data?: Record<string, unknown>;
    };
    trigger: {
      type: unknown;
      date: Date;
    };
  }): Promise<string>;
  cancelScheduledNotificationAsync(identifier: string): Promise<void>;
  SchedulableTriggerInputTypes?: {
    DATE: unknown;
  };
}

export interface CalendarInfo {
  id: string;
  title?: string;
  isPrimary?: boolean;
  allowsModifications?: boolean;
}

export interface CalendarEventDetails {
  title: string;
  startDate: Date;
  endDate: Date;
  location?: string;
  notes?: string;
  url?: string;
  timeZone?: string;
}

export interface CalendarAdapter {
  requestCalendarPermissionsAsync(): Promise<{ status: string }>;
  getCalendarsAsync(entityType?: unknown): Promise<CalendarInfo[]>;
  createEventAsync(
    calendarId: string,
    details: CalendarEventDetails
  ): Promise<string>;
  EntityTypes?: {
    EVENT: unknown;
  };
}

export interface ReminderDeps {
  notifications?: NotificationsAdapter;
  calendar?: CalendarAdapter;
  now?: () => number;
}

export type ScheduleMeetingReminderOpts =
  | {
      jurisdiction: string;
      event: StaticMeetingEvent;
      leadMinutes?: number;
      jurisdictionName?: string;
    }
  | {
      jurisdiction: string;
      eventId: string;
      body: string;
      date: string;
      time?: string;
      sourceUrl?: string;
      leadMinutes?: number;
      jurisdictionName?: string;
    };

export interface MeetingReminderContent {
  title: string;
  body: string;
  data: {
    eventId: string;
    jurisdiction: string | null;
    body: string;
    date: string;
    time: string | null;
    officialUrl: string | null;
  };
}

export interface ScheduleReminderResult {
  scheduled: boolean;
  notificationId: string | null;
  triggerAt: string | null;
  reason?: "past-meeting" | "invalid-date" | "permission-denied";
}

export interface SyncRemindersResult {
  scheduled: number;
  skipped: number;
}

export interface CalendarAddResult {
  added: boolean;
  calendarEventId: string | null;
  reason?: "permission-denied" | "invalid-date" | "no-calendar";
}

interface NormalizedMeetingFields {
  eventId: string;
  jurisdiction: string | null;
  bodyName: string;
  date: string;
  time: string | null;
  location: string | null;
  officialUrl: string | null;
  agendaUrl: string | null;
  registrationUrl: string | null;
}

interface ScheduledReminderRow {
  id: string;
  jurisdiction: string;
  event_id: string;
  notification_id: string | null;
  fire_at: string;
}

interface StarredBodyRow {
  jurisdiction?: string | null;
  body_name?: string;
  body?: string;
}

const DEFAULT_LEAD_MINUTES = 30;
const DEFAULT_DURATION_MINUTES = 90;
const MIN_FUTURE_DELAY_MS = 5_000;

function isStaticMeetingEvent(
  event: StaticMeetingEvent | LiveMeetingDetail
): event is StaticMeetingEvent {
  return "event_id" in event;
}

function normalizeMeeting(
  event: StaticMeetingEvent | LiveMeetingDetail
): NormalizedMeetingFields {
  if (isStaticMeetingEvent(event)) {
    return {
      eventId: event.event_id,
      jurisdiction: event.jurisdiction,
      bodyName: event.body,
      date: event.date,
      time: event.time?.trim() ? event.time.trim() : null,
      location: null,
      officialUrl: event.source_url?.trim() ? event.source_url.trim() : null,
      agendaUrl: event.agenda_url?.trim() ? event.agenda_url.trim() : null,
      registrationUrl: null,
    };
  }

  return {
    eventId: String(event.id),
    jurisdiction: null,
    bodyName: event.body_name,
    date: event.date,
    time: event.time?.trim() ? event.time.trim() : null,
    location: event.location?.trim() ? event.location.trim() : null,
    officialUrl: event.official_url?.trim() ? event.official_url.trim() : null,
    agendaUrl: event.agenda_url?.trim() ? event.agenda_url.trim() : null,
    registrationUrl: event.registration?.form_url?.trim()
      ? event.registration.form_url.trim()
      : null,
  };
}

function normalizeScheduleOpts(opts: ScheduleMeetingReminderOpts): {
  jurisdiction: string;
  event: StaticMeetingEvent;
  leadMinutes: number;
  jurisdictionName: string;
} {
  if ("event" in opts) {
    return {
      jurisdiction: opts.jurisdiction,
      event: opts.event,
      leadMinutes: opts.leadMinutes ?? DEFAULT_LEAD_MINUTES,
      jurisdictionName: opts.jurisdictionName ?? opts.jurisdiction,
    };
  }

  return {
    jurisdiction: opts.jurisdiction,
    event: {
      jurisdiction: opts.jurisdiction,
      event_id: opts.eventId,
      body: opts.body,
      date: opts.date,
      time: opts.time ?? "",
      agenda_status: "",
      minutes_status: "",
      agenda_url: "",
      minutes_url: "",
      source_url: opts.sourceUrl ?? "",
      as_of: "",
      scheduled_only: false,
    },
    leadMinutes: opts.leadMinutes ?? DEFAULT_LEAD_MINUTES,
    jurisdictionName: opts.jurisdictionName ?? opts.jurisdiction,
  };
}

function buildReminderId(jurisdiction: string, eventId: string): string {
  return `${jurisdiction}:${eventId}`;
}

export function parseMeetingStartDate(
  dateStr: string,
  timeStr?: string | null
): Date | null {
  const dateMatch = /^(\d{4})-(\d{2})-(\d{2})/.exec(dateStr.trim());
  if (!dateMatch) {
    return null;
  }

  const year = Number(dateMatch[1]);
  const month = Number(dateMatch[2]);
  const day = Number(dateMatch[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) {
    return null;
  }

  let hours = 9;
  let minutes = 0;

  if (timeStr && timeStr.trim().length > 0) {
    const trimmedTime = timeStr.trim();
    const twelveHour = /^(\d{1,2}):(\d{2})\s*(AM|PM)$/i.exec(trimmedTime);
    const twentyFourHour = /^(\d{1,2}):(\d{2})(?::\d{2})?$/.exec(trimmedTime);

    if (twelveHour) {
      const parsedHours = Number(twelveHour[1]);
      const parsedMinutes = Number(twelveHour[2]);
      const meridiem = twelveHour[3].toUpperCase();
      if (
        parsedHours < 1 ||
        parsedHours > 12 ||
        parsedMinutes < 0 ||
        parsedMinutes > 59
      ) {
        return null;
      }
      hours = parsedHours % 12;
      if (meridiem === "PM") {
        hours += 12;
      }
      minutes = parsedMinutes;
    } else if (twentyFourHour) {
      const parsedHours = Number(twentyFourHour[1]);
      const parsedMinutes = Number(twentyFourHour[2]);
      if (
        parsedHours < 0 ||
        parsedHours > 23 ||
        parsedMinutes < 0 ||
        parsedMinutes > 59
      ) {
        return null;
      }
      hours = parsedHours;
      minutes = parsedMinutes;
    }
  }

  const parsed = new Date(year, month - 1, day, hours, minutes, 0, 0);
  if (
    parsed.getFullYear() !== year ||
    parsed.getMonth() !== month - 1 ||
    parsed.getDate() !== day
  ) {
    return null;
  }
  return parsed;
}

function getNotificationsAdapter(deps?: ReminderDeps): NotificationsAdapter {
  if (deps?.notifications) {
    return deps.notifications;
  }
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  return require("expo-notifications") as NotificationsAdapter;
}

function getCalendarAdapter(deps?: ReminderDeps): CalendarAdapter {
  if (deps?.calendar) {
    return deps.calendar;
  }
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  return require("expo-calendar") as CalendarAdapter;
}

async function ensureScheduledRemindersTable(db: SqliteAdapter): Promise<void> {
  await db.runAsync(
    `CREATE TABLE IF NOT EXISTS scheduled_reminders (
      id TEXT PRIMARY KEY,
      jurisdiction TEXT NOT NULL,
      event_id TEXT NOT NULL,
      body TEXT NOT NULL,
      event_date TEXT NOT NULL,
      event_time TEXT NOT NULL DEFAULT '',
      notification_id TEXT,
      fire_at TEXT NOT NULL,
      created_at TEXT NOT NULL
    )`,
    []
  );
}

export function buildMeetingReminderContent(
  event: StaticMeetingEvent | LiveMeetingDetail,
  jurisdictionName: string,
  leadMinutes: number
): MeetingReminderContent {
  const info = normalizeMeeting(event);
  const title = `${jurisdictionName}: ${info.bodyName}`;
  const whenText = info.time ? `${info.date} at ${info.time}` : info.date;
  const leadLabel =
    leadMinutes > 0
      ? `Starts in ${leadMinutes} minutes (${whenText}).`
      : `Starting (${whenText}).`;

  return {
    title,
    body: leadLabel,
    data: {
      eventId: info.eventId,
      jurisdiction: info.jurisdiction,
      body: info.bodyName,
      date: info.date,
      time: info.time,
      officialUrl: info.officialUrl,
    },
  };
}

export async function cancelMeetingReminder(
  db: SqliteAdapter,
  jurisdiction: string,
  eventId: string,
  deps?: ReminderDeps
): Promise<boolean> {
  await ensureScheduledRemindersTable(db);

  const existing = await db.getFirstAsync<ScheduledReminderRow>(
    `SELECT id, jurisdiction, event_id, notification_id, fire_at
     FROM scheduled_reminders
     WHERE jurisdiction = ? AND event_id = ?`,
    [jurisdiction, eventId]
  );

  if (!existing) {
    return false;
  }

  if (existing.notification_id) {
    const notifications = getNotificationsAdapter(deps);
    try {
      await notifications.cancelScheduledNotificationAsync(
        existing.notification_id
      );
    } catch {
      // Ignore errors if the OS already dismissed or fired the notification.
    }
  }

  await db.runAsync(
    `DELETE FROM scheduled_reminders WHERE jurisdiction = ? AND event_id = ?`,
    [jurisdiction, eventId]
  );

  return true;
}

/**
 * Cancel every scheduled meeting reminder this app knows about. Run before
 * "Wipe all local data": once `scheduled_reminders` is cleared, the app has
 * no notification ids left to cancel and the reminders would still fire.
 */
export async function cancelAllMeetingReminders(
  db: SqliteAdapter,
  deps?: ReminderDeps
): Promise<number> {
  // initDatabase creates scheduled_reminders; a missing table means nothing to cancel.
  const rows = await db
    .getAllAsync<{ notification_id: string | null }>(
      "SELECT notification_id FROM scheduled_reminders"
    )
    .catch(() => [] as { notification_id: string | null }[]);
  const ids = rows.map((r) => r.notification_id).filter((id): id is string => !!id);
  if (ids.length === 0) return 0;
  const notifications = getNotificationsAdapter(deps);
  let cancelled = 0;
  for (const id of ids) {
    try {
      await notifications.cancelScheduledNotificationAsync(id);
      cancelled++;
    } catch {
      // Already fired or dismissed by the OS.
    }
  }
  return cancelled;
}

export async function scheduleMeetingReminder(
  db: SqliteAdapter,
  opts: ScheduleMeetingReminderOpts,
  deps?: ReminderDeps
): Promise<ScheduleReminderResult> {
  const normalized = normalizeScheduleOpts(opts);
  const { jurisdiction, event, leadMinutes, jurisdictionName } = normalized;
  const nowMs = deps?.now ? deps.now() : Date.now();

  const startDate = parseMeetingStartDate(event.date, event.time);
  if (!startDate) {
    return {
      scheduled: false,
      notificationId: null,
      triggerAt: null,
      reason: "invalid-date",
    };
  }

  if (startDate.getTime() <= nowMs) {
    await cancelMeetingReminder(db, jurisdiction, event.event_id, deps);
    return {
      scheduled: false,
      notificationId: null,
      triggerAt: null,
      reason: "past-meeting",
    };
  }

  const notifications = getNotificationsAdapter(deps);
  let { status } = await notifications.getPermissionsAsync();
  if (status !== "granted") {
    const req = await notifications.requestPermissionsAsync();
    status = req.status;
  }
  if (status !== "granted") {
    return {
      scheduled: false,
      notificationId: null,
      triggerAt: null,
      reason: "permission-denied",
    };
  }

  await ensureScheduledRemindersTable(db);

  const existing = await db.getFirstAsync<ScheduledReminderRow>(
    `SELECT id, jurisdiction, event_id, notification_id, fire_at
     FROM scheduled_reminders
     WHERE jurisdiction = ? AND event_id = ?`,
    [jurisdiction, event.event_id]
  );
  if (existing?.notification_id) {
    try {
      await notifications.cancelScheduledNotificationAsync(
        existing.notification_id
      );
    } catch {
      // Ignore stale notification cancellation errors.
    }
  }

  const triggerMs = Math.max(
    nowMs + MIN_FUTURE_DELAY_MS,
    startDate.getTime() - leadMinutes * 60_000
  );
  const triggerDate = new Date(triggerMs);

  const content = buildMeetingReminderContent(
    event,
    jurisdictionName,
    leadMinutes
  );

  const dateTriggerType =
    notifications.SchedulableTriggerInputTypes?.DATE ?? "date";

  const notificationId = await notifications.scheduleNotificationAsync({
    content,
    trigger: {
      type: dateTriggerType,
      date: triggerDate,
    },
  });

  const fireAt = triggerDate.toISOString();
  const createdAt = new Date(nowMs).toISOString();
  const reminderId = buildReminderId(jurisdiction, event.event_id);

  await db.runAsync(
    `INSERT OR REPLACE INTO scheduled_reminders
      (id, jurisdiction, event_id, body, event_date, event_time, notification_id, fire_at, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      reminderId,
      jurisdiction,
      event.event_id,
      event.body,
      event.date,
      event.time ?? "",
      notificationId,
      fireAt,
      createdAt,
    ]
  );

  return {
    scheduled: true,
    notificationId,
    triggerAt: fireAt,
  };
}

export async function syncStarredBodyReminders(
  db: SqliteAdapter,
  leadMinutes = DEFAULT_LEAD_MINUTES,
  deps?: ReminderDeps
): Promise<SyncRemindersResult> {
  await ensureScheduledRemindersTable(db);

  let starredRows: StarredBodyRow[] = [];
  try {
    starredRows = await db.getAllAsync<StarredBodyRow>(
      `SELECT * FROM starred_bodies`,
      []
    );
  } catch {
    return { scheduled: 0, skipped: 0 };
  }

  if (starredRows.length === 0) {
    return { scheduled: 0, skipped: 0 };
  }

  const existingRows = await db.getAllAsync<ScheduledReminderRow>(
    `SELECT id, jurisdiction, event_id, notification_id, fire_at
     FROM scheduled_reminders`,
    []
  );
  const scheduledKeys = new Set(
    existingRows.map((row) => buildReminderId(row.jurisdiction, row.event_id))
  );

  let meetings: StaticMeetingEvent[] = [];
  try {
    meetings = await db.getAllAsync<StaticMeetingEvent>(
      `SELECT * FROM meetings`,
      []
    );
  } catch {
    return { scheduled: 0, skipped: 0 };
  }

  let scheduled = 0;
  let skipped = 0;

  for (const event of meetings) {
    const eventBody = event.body.trim().toLowerCase();
    const isStarred = starredRows.some((star) => {
      const rawStarBody = star.body_name ?? star.body ?? "";
      const starBody = rawStarBody.trim().toLowerCase();
      if (!starBody || starBody !== eventBody) {
        return false;
      }
      if (star.jurisdiction && star.jurisdiction.trim().length > 0) {
        return (
          star.jurisdiction.trim().toLowerCase() ===
          event.jurisdiction.trim().toLowerCase()
        );
      }
      return true;
    });

    if (!isStarred) {
      continue;
    }

    const key = buildReminderId(event.jurisdiction, event.event_id);
    if (scheduledKeys.has(key)) {
      skipped += 1;
      continue;
    }

    const result = await scheduleMeetingReminder(
      db,
      {
        jurisdiction: event.jurisdiction,
        event,
        leadMinutes,
      },
      deps
    );

    if (result.scheduled) {
      scheduledKeys.add(key);
      scheduled += 1;
    } else {
      skipped += 1;
    }
  }

  return { scheduled, skipped };
}

export async function addMeetingToCalendar(
  event: StaticMeetingEvent | LiveMeetingDetail,
  jurisdictionName: string,
  registrationUrl?: string | null,
  deps?: ReminderDeps
): Promise<CalendarAddResult> {
  const calendar = getCalendarAdapter(deps);
  const { status } = await calendar.requestCalendarPermissionsAsync();
  if (status !== "granted") {
    return {
      added: false,
      calendarEventId: null,
      reason: "permission-denied",
    };
  }

  const info = normalizeMeeting(event);
  const startDate = parseMeetingStartDate(info.date, info.time);
  if (!startDate) {
    return {
      added: false,
      calendarEventId: null,
      reason: "invalid-date",
    };
  }

  const entityType = calendar.EntityTypes?.EVENT ?? "event";
  const calendars = await calendar.getCalendarsAsync(entityType);
  const targetCalendar =
    calendars.find((c) => c.allowsModifications !== false && c.isPrimary) ??
    calendars.find((c) => c.allowsModifications !== false) ??
    calendars[0];

  if (!targetCalendar) {
    return {
      added: false,
      calendarEventId: null,
      reason: "no-calendar",
    };
  }

  const endDate = new Date(
    startDate.getTime() + DEFAULT_DURATION_MINUTES * 60_000
  );

  const effectiveRegistrationUrl =
    registrationUrl?.trim() || info.registrationUrl || null;

  const noteLines = [
    `Jurisdiction: ${jurisdictionName}`,
    `Body: ${info.bodyName}`,
  ];
  if (info.officialUrl) {
    noteLines.push(`Official record: ${info.officialUrl}`);
  }
  if (info.agendaUrl) {
    noteLines.push(`Agenda: ${info.agendaUrl}`);
  }
  if (effectiveRegistrationUrl) {
    noteLines.push(`Public comment / registration: ${effectiveRegistrationUrl}`);
  }
  noteLines.push(
    "Verify meeting time, location, and registration deadlines against the linked official record."
  );

  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const calendarEventId = await calendar.createEventAsync(targetCalendar.id, {
    title: `${jurisdictionName}: ${info.bodyName}`,
    startDate,
    endDate,
    location: info.location ?? undefined,
    notes: noteLines.join("\n"),
    url: info.officialUrl ?? undefined,
    timeZone,
  });

  return {
    added: true,
    calendarEventId,
  };
}
