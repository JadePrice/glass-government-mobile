import type { SqliteAdapter } from "../data/db";
import { getAppDb } from "../data/db";

/**
 * The last few app errors, kept only on this device so a person can choose to
 * include them in a problem report. Nothing here sends anything.
 * Kept in sync_meta, so "Wipe all local data" removes them.
 */
export interface LoggedError {
  at: string;
  message: string;
  where: string;
}

const KEY = "diagnostics_recent_errors";
export const MAX_ERRORS = 10;
const MAX_MESSAGE = 300;

/** Takes out what could identify a person or show what they were reading. */
export function scrub(text: string): string {
  return text
    .replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, "[email]")
    .replace(/\b(?:file|content):\/\/\S+/gi, "[file]")
    .replace(/\bhttps?:\/\/([^\s/?#"')]+)[^\s"')]*/gi, "https://$1/[path]")
    .replace(/(?:\/[\w.@%+-]+){3,}/g, "[path]")
    .replace(/"[^"]*"|`[^`]*`|“[^”]*”/g, "[text]")
    // Single quotes hold code names in JavaScript errors ('foo.bar'); keep only those.
    .replace(/(^|[^\w])'(?![\w$.()[\]]{1,60}')[^']*'/g, "$1[text]")
    .replace(/\d{4,}/g, "[number]")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, MAX_MESSAGE);
}

/** Function names only: file paths and positions in the bundle are left out. */
function stackNames(stack: string | undefined): string {
  return (stack ?? "")
    .split("\n")
    .map((line) => /^\s*at ([\w$.<>]+)/.exec(line)?.[1] ?? /^([\w$.<>]+)@/.exec(line)?.[1] ?? "")
    .filter((name) => name && name !== "anonymous" && name !== "<anonymous>")
    .slice(0, 5)
    .join(" < ");
}

export async function recentErrors(db: SqliteAdapter): Promise<LoggedError[]> {
  try {
    const row = await db.getFirstAsync<{ value: string }>("SELECT value FROM sync_meta WHERE key = ?", [KEY]);
    const list: unknown = row?.value ? JSON.parse(row.value) : [];
    return Array.isArray(list) ? (list as LoggedError[]) : [];
  } catch {
    return [];
  }
}

let queue: Promise<void> = Promise.resolve();

/** Never throws: a failure to log must not cause a second error. */
export function logError(error: unknown, openDb: () => Promise<SqliteAdapter> = getAppDb): Promise<void> {
  const at = new Date().toISOString();
  const err = error instanceof Error ? error : new Error(String(error));
  const entry: LoggedError = {
    at,
    message: scrub(`${err.name}: ${err.message}`),
    where: stackNames(err.stack),
  };
  queue = queue.then(async () => {
    try {
      const db = await openDb();
      const next = [entry, ...(await recentErrors(db))].slice(0, MAX_ERRORS);
      await db.runAsync("INSERT INTO sync_meta (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at", [
        KEY,
        JSON.stringify(next),
        at,
      ]);
    } catch {
      // Best effort.
    }
  });
  return queue;
}

interface ErrorUtilsLike {
  getGlobalHandler?: () => ((error: unknown, isFatal?: boolean) => void) | undefined;
  setGlobalHandler?: (handler: (error: unknown, isFatal?: boolean) => void) => void;
}

let installed = false;

/** Records uncaught errors, then lets React Native handle them as before. */
export function installErrorLog(
  utils: ErrorUtilsLike | undefined = (globalThis as { ErrorUtils?: ErrorUtilsLike }).ErrorUtils,
  log: (error: unknown) => unknown = logError,
): void {
  if (installed || typeof utils?.setGlobalHandler !== "function") return;
  installed = true;
  const previous = utils.getGlobalHandler?.();
  utils.setGlobalHandler((error, isFatal) => {
    void log(error);
    previous?.(error, isFatal);
  });
}
