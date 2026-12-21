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
    `INSERT INTO sync_meta (key, value) VALUES (?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
    [key, value],
  );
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

  const chosen = ONBOARDING_TOPICS.filter((t) => opts.topicIds.includes(t.id));
  for (const topic of chosen) {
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
