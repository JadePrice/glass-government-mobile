import type { SqliteAdapter } from "./db";

/**
 * Notices the reader has closed. Kept on the device so a closed notice stays
 * closed; Settings can bring them all back.
 */
const PREFIX = "hidden_notice:";

export const PREVIEW_NOTICE_KEY = "preview";
export const BRIEFING_NOTICE_KEY = "briefing";
export const recordNoticeKey = (slug: string): string => `record:${slug}`;

/** What was saved when the notice was closed, or null if it has not been closed. */
export async function getHiddenNotice(db: SqliteAdapter, key: string): Promise<string | null> {
  const row = await db.getFirstAsync<{ value: string }>("SELECT value FROM sync_meta WHERE key = ?", [
    PREFIX + key,
  ]);
  return row?.value ?? null;
}

export async function hideNotice(db: SqliteAdapter, key: string, value = "1"): Promise<void> {
  await db.runAsync(
    `INSERT INTO sync_meta (key, value, updated_at) VALUES (?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
    [PREFIX + key, value, new Date().toISOString()],
  );
}

export async function showNoticeAgain(db: SqliteAdapter, key: string): Promise<void> {
  await db.runAsync("DELETE FROM sync_meta WHERE key = ?", [PREFIX + key]);
}

export async function showAllNoticesAgain(db: SqliteAdapter): Promise<void> {
  await db.runAsync("DELETE FROM sync_meta WHERE key LIKE 'hidden_notice:%'");
}

export interface BriefingNews {
  watchedAlerts: readonly { query: string; new_count: number }[];
  pendingFoiaCount: number;
}

/** What the briefing held when it was closed, to tell later whether anything is new. */
export function briefingSnapshot(b: BriefingNews): string {
  return JSON.stringify({
    alerts: Object.fromEntries(b.watchedAlerts.map((a) => [a.query, a.new_count])),
    requests: b.pendingFoiaCount,
  });
}

/** A closed briefing comes back only for new search matches or another open request. */
export function briefingHasNews(closedWith: string, now: BriefingNews): boolean {
  try {
    const old = JSON.parse(closedWith) as { alerts?: Record<string, number>; requests?: number };
    return (
      now.pendingFoiaCount > (old.requests ?? 0) ||
      now.watchedAlerts.some((a) => a.new_count > 0 && a.new_count !== (old.alerts?.[a.query] ?? 0))
    );
  } catch {
    return true;
  }
}
