import type { SqliteAdapter } from "./db";
import { NOTIFY_WATCHED_KEY } from "./onboarding";

export interface SavedSearch {
  query: string;
  scope: "all" | "library" | "meetings";
  last_checked_at: string;
  last_count: number;
  new_count: number;
  /** Matches that arrived in the check that returned this row. Not stored. */
  arrived?: number;
}

/** A search just watched has no count yet: the next check sets it, and nothing is "new" before then. */
export const NOT_COUNTED = -1;

const COUNTED_CATALOGS_KEY = "watched_counted_catalogs";
/** The sync_meta key each catalog writes once it has been downloaded. */
const CATALOG_KEYS = ["room_catalog_sha256", "legis_as_of"];

/**
 * True when a catalog has arrived since the last check. Everything in it was
 * already published, so its matches are a starting count, not news.
 */
async function catalogArrived(db: SqliteAdapter, nowIso: string): Promise<boolean> {
  const read = async (key: string) =>
    (await db.getFirstAsync<{ value: string }>("SELECT value FROM sync_meta WHERE key = ?", [key]))
      ?.value;
  const counted = ((await read(COUNTED_CATALOGS_KEY)) ?? "").split(",").filter(Boolean);
  const arrived: string[] = [];
  for (const key of CATALOG_KEYS) {
    if (!counted.includes(key) && (await read(key))) arrived.push(key);
  }
  if (arrived.length === 0) return false;
  await db.runAsync(
    "INSERT INTO sync_meta (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at",
    [COUNTED_CATALOGS_KEY, [...counted, ...arrived].join(","), nowIso],
  );
  return true;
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
  currentCount = NOT_COUNTED,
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
  if (list.length === 0) return updated;
  const startOver = await catalogArrived(db, now);
  for (const item of list) {
    const count = await searchCount(item.query, item.scope);
    const starting = startOver || item.last_count === NOT_COUNTED;
    const delta = starting ? 0 : Math.max(0, count - item.last_count);
    const nextNew = item.new_count + delta; // on top of any not opened yet
    await db.runAsync(
      "UPDATE saved_searches SET last_checked_at = ?, last_count = ?, new_count = ? WHERE query = ?",
      [now, count, nextNew, item.query],
    );
    updated.push({
      ...item,
      last_checked_at: now,
      last_count: count,
      new_count: nextNew,
      arrived: delta,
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
  // Only what this check found: a badge left unopened must not notify again on every refresh.
  const matches = updated.filter((item) => (item.arrived ?? item.new_count) > 0);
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
  const body = matches.map((m) => `${m.query} (${m.arrived ?? m.new_count})`).join(", ");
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
