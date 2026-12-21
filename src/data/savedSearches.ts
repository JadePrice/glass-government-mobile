import type { SqliteAdapter } from "./db";
import { NOTIFY_WATCHED_KEY } from "./onboarding";

export interface SavedSearch {
  query: string;
  scope: "all" | "library" | "meetings";
  last_checked_at: string;
  last_count: number;
  new_count: number;
}

export async function listSavedSearches(db: SqliteAdapter): Promise<SavedSearch[]> {
  try {
    const rows = await db.getAllAsync<SavedSearch>(
      "SELECT query, scope, last_checked_at, last_count, new_count FROM saved_searches ORDER BY last_checked_at DESC",
    );
    return Array.isArray(rows) ? rows : [];
  } catch {
    return [];
  }
}

export async function toggleSavedSearch(
  db: SqliteAdapter,
  query: string,
  scope: "all" | "library" | "meetings" = "all",
  currentCount = 0,
): Promise<boolean> {
  const clean = query.trim();
  if (!clean) return false;
  const existing = await db.getFirstAsync<{ query: string }>(
    "SELECT query FROM saved_searches WHERE query = ?",
    [clean],
  );
  if (existing) {
    await db.runAsync("DELETE FROM saved_searches WHERE query = ?", [clean]);
    return false;
  }
  const now = new Date().toISOString();
  await db.runAsync(
    `INSERT INTO saved_searches (query, scope, last_checked_at, last_count, new_count)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(query) DO UPDATE SET scope = excluded.scope, last_checked_at = excluded.last_checked_at, last_count = excluded.last_count, new_count = excluded.new_count`,
    [clean, scope, now, currentCount, 0],
  );
  return true;
}

export async function refreshSavedSearchCounts(
  db: SqliteAdapter,
  searchCount: (query: string, scope: "all" | "library" | "meetings") => Promise<number>,
): Promise<SavedSearch[]> {
  const list = await listSavedSearches(db);
  const now = new Date().toISOString();
  const updated: SavedSearch[] = [];
  for (const item of list) {
    const count = await searchCount(item.query, item.scope);
    const delta = Math.max(0, count - item.last_count);
    const nextNew = delta > 0 ? delta : item.new_count;
    await db.runAsync(
      "UPDATE saved_searches SET last_checked_at = ?, last_count = ?, new_count = ? WHERE query = ?",
      [now, count, nextNew, item.query],
    );
    updated.push({
      ...item,
      last_checked_at: now,
      last_count: count,
      new_count: nextNew,
    });
  }
  return updated;
}

export async function clearSavedSearchBadge(db: SqliteAdapter, query: string): Promise<void> {
  await db
    .runAsync("UPDATE saved_searches SET new_count = 0 WHERE query = ?", [query.trim()])
    .catch(() => {});
}

export interface WatchedNotificationPayload {
  content: {
    title: string;
    body: string;
  };
  trigger: null;
}

export async function notifyWatchedSearchMatches(
  db: SqliteAdapter,
  updated: SavedSearch[],
  scheduleFn?: (input: WatchedNotificationPayload) => Promise<unknown>,
): Promise<boolean> {
  const matches = updated.filter((item) => item.new_count > 0);
  if (matches.length === 0) return false;

  let enabled = false;
  try {
    const row = await db.getFirstAsync<{ value: string }>(
      "SELECT value FROM sync_meta WHERE key = ?",
      [NOTIFY_WATCHED_KEY],
    );
    enabled = row?.value === "1";
  } catch {
    return false;
  }
  if (!enabled) return false;

  const title = "New matches for watched searches";
  const body = matches.map((m) => `${m.query} (${m.new_count})`).join(", ");
  const payload: WatchedNotificationPayload = {
    content: { title, body },
    trigger: null,
  };

  if (scheduleFn) {
    try {
      await scheduleFn(payload);
      return true;
    } catch {
      return false;
    }
  }

  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const Notifications = require("expo-notifications") as {
      getPermissionsAsync?: () => Promise<{ status: string }>;
      scheduleNotificationAsync?: (input: WatchedNotificationPayload) => Promise<string>;
    };
    if (typeof Notifications?.scheduleNotificationAsync !== "function") {
      return false;
    }
    if (typeof Notifications.getPermissionsAsync === "function") {
      const perm = await Notifications.getPermissionsAsync();
      if (perm?.status !== "granted") {
        return false;
      }
    }
    await Notifications.scheduleNotificationAsync(payload);
    return true;
  } catch {
    return false;
  }
}
