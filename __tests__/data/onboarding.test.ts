import { initDatabase } from "../../src/data/db";
import {
  completeOnboarding,
  isOnboardingComplete,
  loadUserScope,
  USER_ZIP_KEY,
} from "../../src/data/onboarding";
import { listSavedSearches } from "../../src/data/savedSearches";
import { InMemorySqliteAdapter } from "../helpers/inMemoryDb";

describe("onboarding", () => {
  it("persists completion, scope, and seeds watched searches without duplicates", async () => {
    const db = new InMemorySqliteAdapter();
    await initDatabase(db);

    expect(await isOnboardingComplete(db)).toBe(false);

    await completeOnboarding(db, {
      scope: "us-other",
      topicIds: ["alpr", "pfas"],
      notifyWatched: true,
      zip: "60601",
    });

    expect(await isOnboardingComplete(db)).toBe(true);
    expect(await loadUserScope(db)).toBe("us-other");
    const zipRow = await db.getFirstAsync<{ value: string }>(
      "SELECT value FROM sync_meta WHERE key = ?",
      [USER_ZIP_KEY],
    );
    expect(zipRow?.value).toBe("60601");

    const watched = await listSavedSearches(db);
    expect(watched.map((w) => w.query).sort()).toEqual(["ALPR", "PFAS"]);

    // Completing again with the same topics does not toggle them off
    await completeOnboarding(db, {
      scope: "madison-dane",
      topicIds: ["alpr", "pfas"],
      notifyWatched: false,
    });
    const watchedAgain = await listSavedSearches(db);
    expect(watchedAgain.map((w) => w.query).sort()).toEqual(["ALPR", "PFAS"]);
  });
});
