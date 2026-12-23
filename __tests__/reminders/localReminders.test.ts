import { readFileSync } from "fs";
import { join } from "path";
import {
  addMeetingToCalendar,
  buildMeetingReminderContent,
  cancelMeetingReminder,
  scheduleMeetingReminder,
  syncStarredBodyReminders,
  type CalendarEventDetails,
  type NotificationsAdapter,
  type SqliteAdapter,
} from "@/reminders/localReminders";
import type { LiveMeetingDetail, StaticMeetingEvent } from "@/types/contracts";

interface InMemoryReminderRow {
  id: string;
  jurisdiction: string;
  event_id: string;
  body: string;
  event_date: string;
  event_time: string;
  notification_id: string | null;
  fire_at: string;
  created_at: string;
}

interface InMemoryStarRow {
  jurisdiction: string | null;
  body_name: string;
}

function createMockSqlite(seed?: {
  starredBodies?: InMemoryStarRow[];
  meetings?: StaticMeetingEvent[];
  reminders?: InMemoryReminderRow[];
}): SqliteAdapter & {
  getReminders: () => InMemoryReminderRow[];
} {
  const reminders = [...(seed?.reminders ?? [])];
  const starredBodies = [...(seed?.starredBodies ?? [])];
  const meetings = [...(seed?.meetings ?? [])];

  return {
    async runAsync(sql: string, params: unknown[] = []) {
      const normalized = sql.replace(/\s+/g, " ").trim().toUpperCase();
      if (normalized.startsWith("CREATE TABLE")) {
        return;
      }
      if (normalized.startsWith("INSERT OR REPLACE INTO SCHEDULED_REMINDERS")) {
        const [
          id,
          jurisdiction,
          event_id,
          body,
          event_date,
          event_time,
          notification_id,
          fire_at,
          created_at,
        ] = params as [
          string,
          string,
          string,
          string,
          string,
          string,
          string | null,
          string,
          string,
        ];
        const idx = reminders.findIndex(
          (r) => r.jurisdiction === jurisdiction && r.event_id === event_id
        );
        const row: InMemoryReminderRow = {
          id,
          jurisdiction,
          event_id,
          body,
          event_date,
          event_time,
          notification_id,
          fire_at,
          created_at,
        };
        if (idx >= 0) {
          reminders[idx] = row;
        } else {
          reminders.push(row);
        }
        return;
      }
      if (normalized.startsWith("DELETE FROM SCHEDULED_REMINDERS")) {
        const [jurisdiction, event_id] = params as [string, string];
        const idx = reminders.findIndex(
          (r) => r.jurisdiction === jurisdiction && r.event_id === event_id
        );
        if (idx >= 0) {
          reminders.splice(idx, 1);
        }
      }
    },

    async getFirstAsync<T>(sql: string, params: unknown[] = []) {
      const normalized = sql.replace(/\s+/g, " ").trim().toUpperCase();
      if (normalized.includes("FROM SCHEDULED_REMINDERS")) {
        const [jurisdiction, event_id] = params as [string, string];
        const match = reminders.find(
          (r) => r.jurisdiction === jurisdiction && r.event_id === event_id
        );
        return (match as unknown as T) ?? null;
      }
      return null;
    },

    async getAllAsync<T>(sql: string) {
      const normalized = sql.replace(/\s+/g, " ").trim().toUpperCase();
      if (normalized.includes("FROM STARRED_BODIES")) {
        return starredBodies as unknown as T[];
      }
      if (normalized.includes("FROM SCHEDULED_REMINDERS")) {
        return [...reminders] as unknown as T[];
      }
      if (normalized.includes("FROM MEETINGS")) {
        return [...meetings] as unknown as T[];
      }
      return [];
    },

    getReminders: () => [...reminders],
  };
}

function createMockNotifications(permissionStatus = "granted") {
  let seq = 0;
  const scheduled: Array<{
    id: string;
    content: { title: string; body: string; data?: Record<string, unknown> };
    trigger: { type: unknown; date: Date };
  }> = [];
  const cancelledIds: string[] = [];

  const adapter: NotificationsAdapter = {
    SchedulableTriggerInputTypes: { DATE: "date" },
    async getPermissionsAsync() {
      return { status: permissionStatus };
    },
    async requestPermissionsAsync() {
      return { status: permissionStatus };
    },
    async scheduleNotificationAsync(request) {
      seq += 1;
      const id = `notif-${seq}`;
      scheduled.push({ id, ...request });
      return id;
    },
    async cancelScheduledNotificationAsync(identifier) {
      cancelledIds.push(identifier);
    },
  };

  return {
    adapter,
    getScheduled: () => scheduled,
    getCancelledIds: () => cancelledIds,
  };
}

function createMockCalendar(action = "saved", permissionStatus = "granted") {
  const createdEvents: CalendarEventDetails[] = [];
  const adapter = {
    requestCalendarPermissionsAsync: jest.fn(async () => ({ status: permissionStatus })),
    createEventInCalendarAsync: jest.fn(async (details: CalendarEventDetails) => {
      createdEvents.push(details);
      return { action };
    }),
  };
  return { adapter, getCreatedEvents: () => createdEvents };
}

const UPCOMING_MADISON_EVENT: StaticMeetingEvent = {
  jurisdiction: "madison",
  event_id: "28001",
  body: "COMMON COUNCIL",
  date: "2026-12-08",
  time: "6:30 PM",
  agenda_status: "Final",
  minutes_status: "",
  agenda_url: "https://madison.legistar.com/a1.pdf",
  minutes_url: "",
  source_url: "https://madison.legistar.com/MeetingDetail.aspx?ID=28001",
  as_of: "2026-12-04T12:00:00+00:00",
  scheduled_only: false,
};

const PAST_DANE_EVENT: StaticMeetingEvent = {
  jurisdiction: "dane",
  event_id: "4999",
  body: "County Board",
  date: "2026-12-01",
  time: "7:00 PM",
  agenda_status: "Final",
  minutes_status: "Final",
  agenda_url: "https://dane.legistar.com/past.pdf",
  minutes_url: "",
  source_url: "https://dane.legistar.com/MeetingDetail.aspx?ID=4999",
  as_of: "2026-12-04T12:00:00+00:00",
  scheduled_only: false,
};

describe("localReminders", () => {
  const fixedNow = () => new Date(2026, 11, 4, 12, 0, 0, 0).getTime();

  it("builds reminder content from StaticMeetingEvent and LiveMeetingDetail", () => {
    const content = buildMeetingReminderContent(
      UPCOMING_MADISON_EVENT,
      "City of Madison",
      30
    );
    expect(content.title).toBe("City of Madison: COMMON COUNCIL");
    expect(content.body).toContain("30 minutes");
    expect(content.body).toContain("2026-12-08 at 6:30 PM");
    expect(content.data.officialUrl).toBe(UPCOMING_MADISON_EVENT.source_url);
  });

  it("schedules a local date-trigger notification and stores it in SQLite", async () => {
    const db = createMockSqlite();
    const notifications = createMockNotifications();

    const result = await scheduleMeetingReminder(
      db,
      {
        jurisdiction: "madison",
        event: UPCOMING_MADISON_EVENT,
        leadMinutes: 45,
        jurisdictionName: "City of Madison",
      },
      { notifications: notifications.adapter, now: fixedNow }
    );

    expect(result.scheduled).toBe(true);
    expect(result.notificationId).toBe("notif-1");
    expect(notifications.getScheduled()).toHaveLength(1);
    expect(notifications.getScheduled()[0].trigger.type).toBe("date");

    const expectedTrigger = new Date(2026, 11, 8, 17, 45, 0, 0);
    expect(notifications.getScheduled()[0].trigger.date.getTime()).toBe(
      expectedTrigger.getTime()
    );
    expect(db.getReminders()).toHaveLength(1);
    expect(db.getReminders()[0].notification_id).toBe("notif-1");
    expect(db.getReminders()[0].id).toBe("madison:28001");
  });

  it("skips past meetings and cancels any stale reminder", async () => {
    const db = createMockSqlite({
      reminders: [
        {
          id: "dane:4999",
          jurisdiction: "dane",
          event_id: "4999",
          body: "County Board",
          event_date: "2026-12-01",
          event_time: "7:00 PM",
          notification_id: "stale-notif",
          fire_at: "2026-12-01T18:30:00.000Z",
          created_at: "2026-11-30T12:00:00.000Z",
        },
      ],
    });
    const notifications = createMockNotifications();

    const result = await scheduleMeetingReminder(
      db,
      {
        jurisdiction: "dane",
        event: PAST_DANE_EVENT,
        leadMinutes: 30,
      },
      { notifications: notifications.adapter, now: fixedNow }
    );

    expect(result).toEqual({
      scheduled: false,
      notificationId: null,
      triggerAt: null,
      reason: "past-meeting",
    });
    expect(notifications.getScheduled()).toHaveLength(0);
    expect(notifications.getCancelledIds()).toEqual(["stale-notif"]);
    expect(db.getReminders()).toHaveLength(0);
  });

  it("syncs starred bodies without duplicating already-scheduled reminders", async () => {
    const otherEvent: StaticMeetingEvent = {
      ...UPCOMING_MADISON_EVENT,
      event_id: "28002",
      body: "Plan Commission",
    };

    const db = createMockSqlite({
      starredBodies: [{ jurisdiction: "madison", body_name: "COMMON COUNCIL" }],
      meetings: [UPCOMING_MADISON_EVENT, otherEvent, PAST_DANE_EVENT],
    });
    const notifications = createMockNotifications();

    const firstSync = await syncStarredBodyReminders(db, 30, {
      notifications: notifications.adapter,
      now: fixedNow,
    });
    expect(firstSync).toEqual({ scheduled: 1, skipped: 0 });
    expect(notifications.getScheduled()).toHaveLength(1);

    // Second sync must skip the already-scheduled reminder
    const secondSync = await syncStarredBodyReminders(db, 30, {
      notifications: notifications.adapter,
      now: fixedNow,
    });
    expect(secondSync).toEqual({ scheduled: 0, skipped: 1 });
    expect(notifications.getScheduled()).toHaveLength(1);
  });

  it("cancels an existing reminder and removes its database record", async () => {
    const db = createMockSqlite({
      reminders: [
        {
          id: "madison:28001",
          jurisdiction: "madison",
          event_id: "28001",
          body: "COMMON COUNCIL",
          event_date: "2026-12-08",
          event_time: "6:30 PM",
          notification_id: "notif-99",
          fire_at: "2026-12-08T18:00:00.000Z",
          created_at: "2026-12-04T12:00:00.000Z",
        },
      ],
    });
    const notifications = createMockNotifications();

    const cancelled = await cancelMeetingReminder(db, "madison", "28001", {
      notifications: notifications.adapter,
    });
    expect(cancelled).toBe(true);
    expect(notifications.getCancelledIds()).toEqual(["notif-99"]);
    expect(db.getReminders()).toHaveLength(0);

    const cancelledAgain = await cancelMeetingReminder(db, "madison", "28001", {
      notifications: notifications.adapter,
    });
    expect(cancelledAgain).toBe(false);
  });

  it("adds calendar events with official source_url and registration URL in notes", async () => {
    const calendar = createMockCalendar();
    const registrationUrl = "https://www.cityofmadison.com/clerk/register/28001";

    const staticResult = await addMeetingToCalendar(
      UPCOMING_MADISON_EVENT,
      "City of Madison",
      registrationUrl,
      { calendar: calendar.adapter, platform: { OS: "ios", Version: "26.0" } }
    );

    expect(staticResult).toBe("saved");
    expect(calendar.adapter.requestCalendarPermissionsAsync).not.toHaveBeenCalled();

    const created = calendar.getCreatedEvents()[0];
    expect(created.title).toBe("City of Madison: COMMON COUNCIL");
    expect(created.notes).toContain(UPCOMING_MADISON_EVENT.source_url);
    expect(created.notes).toContain(UPCOMING_MADISON_EVENT.agenda_url);
    expect(created.notes).toContain(registrationUrl);

    const liveEvent: LiveMeetingDetail = {
      id: 5001,
      body_name: "Public Protection & Judiciary Committee",
      date: "2026-12-09",
      time: "5:30 PM",
      location: "City-County Building Room 357",
      official_url: "https://dane.legistar.com/MeetingDetail.aspx?ID=5001",
      registration: {
        state: "open",
        form_url: "https://board.danecounty.gov/attend-meeting",
      },
      items: [],
    };

    await addMeetingToCalendar(liveEvent, "Dane County", undefined, {
      calendar: calendar.adapter,
    });

    const liveCreated = calendar.getCreatedEvents()[1];
    expect(liveCreated.location).toBe("City-County Building Room 357");
    expect(liveCreated.notes).toContain(
      "https://dane.legistar.com/MeetingDetail.aspx?ID=5001"
    );
    expect(liveCreated.notes).toContain(
      "https://board.danecounty.gov/attend-meeting"
    );
  });

  it("asks for calendar permission only on iOS 16, and never claims an Android event was saved", async () => {
    const denied = createMockCalendar("saved", "denied");
    expect(
      await addMeetingToCalendar(UPCOMING_MADISON_EVENT, "City of Madison", null, {
        calendar: denied.adapter,
        platform: { OS: "ios", Version: "16.4" },
      }),
    ).toBe("permission-denied");
    expect(denied.getCreatedEvents()).toHaveLength(0);

    const android = createMockCalendar("done", "denied");
    expect(
      await addMeetingToCalendar(UPCOMING_MADISON_EVENT, "City of Madison", null, {
        calendar: android.adapter,
        platform: { OS: "android", Version: 36 },
      }),
    ).toBe("opened");
  });

  it("loads the calendar functions from an entry where they are real, not stubs that throw", () => {
    const root = join(__dirname, "../..");
    const src = readFileSync(join(root, "src/reminders/localReminders.ts"), "utf8");
    expect(src).toContain('require("expo-calendar/legacy")');
    const lib = readFileSync(join(root, "node_modules/expo-calendar/build/legacy/Calendar.js"), "utf8");
    expect(lib).toContain("export async function createEventInCalendarAsync");
    expect(lib).toContain("requestCalendarPermissionsAsync");
    expect(lib).not.toContain("errorOnLegacyMethodUse");
  });
});
