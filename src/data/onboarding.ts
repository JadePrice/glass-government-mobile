import type { SqliteAdapter } from "./db";
import { saveSelectedJurisdiction } from "./prefs";
import { toggleSavedSearch } from "./savedSearches";

export type UserScope = "madison-dane" | "us-other" | "national";

export const ONBOARDING_DONE_KEY = "pref_onboarding_done";
export const USER_SCOPE_KEY = "pref_user_scope";
export const USER_ZIP_KEY = "pref_user_zip";
export const NOTIFY_WATCHED_KEY = "pref_notify_watched_enabled";

export interface OnboardingPlaceOption {
  id: UserScope;
  label: string;
  detail: string;
}

export const ONBOARDING_PLACE_OPTIONS: readonly OnboardingPlaceOption[] = [
  {
    id: "madison-dane",
    label: "Madison & Dane County, WI",
    detail: "Full local meeting agendas, ZIP district lookup, and clerk templates.",
  },
  {
    id: "us-other",
    label: "Elsewhere in the U.S.",
    detail: "National archive, Legistar city directory, and state/federal requests.",
  },
  {
    id: "national",
    label: "National / Archive only",
    detail: "Reading Room records, Power Maps, and federal FOIA.",
  },
];

export interface OnboardingTopicOption {
  id: string;
  label: string;
  query: string;
}

export const ONBOARDING_TOPICS: readonly OnboardingTopicOption[] = [
  { id: "alpr", label: "Surveillance & Policing (ALPR)", query: "ALPR" },
  { id: "bwc", label: "Body Cameras & Accountability", query: "BWC" },
  { id: "pfas", label: "Environment & PFAS", query: "PFAS" },
  { id: "contracts", label: "Contracts & Budgets", query: "contract" },
  { id: "cointelpro", label: "Federal & Declassified", query: "COINTELPRO" },
];

async function setMeta(db: SqliteAdapter, key: string, value: string): Promise<void> {
  await db.runAsync(
    `INSERT INTO sync_meta (key, value, updated_at) VALUES (?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
    [key, value, new Date().toISOString()],
  );
}

async function getMeta(db: SqliteAdapter, key: string): Promise<string | null> {
  const row = await db.getFirstAsync<{ value: string }>(
    "SELECT value FROM sync_meta WHERE key = ?",
    [key],
  );
  return row?.value ?? null;
}

export async function isOnboardingComplete(db: SqliteAdapter): Promise<boolean> {
  try {
    const row = await db.getFirstAsync<{ value: string }>(
      "SELECT value FROM sync_meta WHERE key = ?",
      [ONBOARDING_DONE_KEY],
    );
    return row?.value === "1";
  } catch {
    return false;
  }
}

export async function loadUserScope(db: SqliteAdapter): Promise<UserScope> {
  try {
    const row = await db.getFirstAsync<{ value: string }>(
      "SELECT value FROM sync_meta WHERE key = ?",
      [USER_SCOPE_KEY],
    );
    if (row?.value === "madison-dane" || row?.value === "us-other" || row?.value === "national") {
      return row.value;
    }
  } catch {
    // Default below
  }
  return "madison-dane";
}

export interface SetupChoices {
  scope: UserScope;
  topicIds: string[];
  notifyWatched: boolean;
  zip: string;
}

/** The choices saved now, so Settings can open on them. A topic counts as chosen while its search is watched. */
export async function loadSetupChoices(db: SqliteAdapter): Promise<SetupChoices> {
  const [scope, notify, zip, watched] = await Promise.all([
    loadUserScope(db),
    getMeta(db, NOTIFY_WATCHED_KEY),
    getMeta(db, USER_ZIP_KEY),
    db.getAllAsync<{ query: string }>("SELECT query FROM saved_searches"),
  ]);
  const queries = new Set(watched.map((w) => w.query));
  return {
    scope,
    topicIds: ONBOARDING_TOPICS.filter((t) => queries.has(t.query)).map((t) => t.id),
    notifyWatched: notify === "1",
    zip: zip ?? "",
  };
}

/** Skip: don't ask again, and leave every other setting as it is. */
export async function skipOnboarding(db: SqliteAdapter): Promise<void> {
  await setMeta(db, ONBOARDING_DONE_KEY, "1");
}

async function addTopicWatches(db: SqliteAdapter, topicIds: string[]): Promise<void> {
  for (const topic of ONBOARDING_TOPICS.filter((t) => topicIds.includes(t.id))) {
    // Ensure it is saved without toggling an existing watch off
    const existing = await db.getFirstAsync<{ query: string }>(
      "SELECT query FROM saved_searches WHERE query = ?",
      [topic.query],
    );
    if (!existing) {
      await toggleSavedSearch(db, topic.query, "all", 0);
    }
  }
}

/** Save the first-run welcome screen. */
export async function completeOnboarding(
  db: SqliteAdapter,
  opts: {
    scope: UserScope;
    topicIds: string[];
    notifyWatched?: boolean;
    zip?: string;
  },
): Promise<void> {
  await setMeta(db, ONBOARDING_DONE_KEY, "1");
  await setMeta(db, USER_SCOPE_KEY, opts.scope);
  await setMeta(db, NOTIFY_WATCHED_KEY, opts.notifyWatched ? "1" : "0");
  if (opts.zip && /^\d{5}$/.test(opts.zip.trim())) {
    await setMeta(db, USER_ZIP_KEY, opts.zip.trim());
  }

  if (opts.scope === "madison-dane") {
    await saveSelectedJurisdiction(db, "madison").catch(() => {});
  }

  await addTopicWatches(db, opts.topicIds);
}

/**
 * Save changes made later, from Settings. Unlike the first run, this can also
 * remove things: a topic turned off stops being watched, and an emptied ZIP is
 * forgotten. Searches the person added themselves are left alone.
 */
export async function updateSetupChoices(
  db: SqliteAdapter,
  before: SetupChoices,
  after: SetupChoices,
): Promise<void> {
  await setMeta(db, ONBOARDING_DONE_KEY, "1");
  await setMeta(db, USER_SCOPE_KEY, after.scope);
  await setMeta(db, NOTIFY_WATCHED_KEY, after.notifyWatched ? "1" : "0");

  const zip = after.zip.trim();
  if (/^\d{5}$/.test(zip)) {
    await setMeta(db, USER_ZIP_KEY, zip);
  } else if (!zip) {
    await db.runAsync("DELETE FROM sync_meta WHERE key = ?", [USER_ZIP_KEY]);
  }

  // Only when the place changed: someone following Dane County keeps it.
  if (after.scope === "madison-dane" && before.scope !== "madison-dane") {
    await saveSelectedJurisdiction(db, "madison").catch(() => {});
  }

  for (const topic of ONBOARDING_TOPICS) {
    if (before.topicIds.includes(topic.id) && !after.topicIds.includes(topic.id)) {
      await db.runAsync("DELETE FROM saved_searches WHERE query = ?", [topic.query]);
    }
  }
  await addTopicWatches(db, after.topicIds);
}
