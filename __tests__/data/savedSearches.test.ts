import { initDatabase } from "../../src/data/db";
import { NOTIFY_WATCHED_KEY } from "../../src/data/onboarding";
import {
  clearSavedSearchBadge,
  listSavedSearches,
  notifyWatchedSearchMatches,
  refreshSavedSearchCounts,
  toggleSavedSearch,
} from "../../src/data/savedSearches";
import { InMemorySqliteAdapter } from "../helpers/inMemoryDb";

describe("savedSearches", () => {
  it("toggles watched searches, updates new_count on refresh, and clears badges", async () => {
    const db = new InMemorySqliteAdapter();
    await initDatabase(db);

    expect(await toggleSavedSearch(db, "ALPR", "all", 4)).toBe(true);
    let list = await listSavedSearches(db);
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ query: "ALPR", scope: "all", last_count: 4, new_count: 0 });

    const refreshed = await refreshSavedSearchCounts(db, async () => 7);
    expect(refreshed[0]).toMatchObject({ last_count: 7, new_count: 3 });

    await clearSavedSearchBadge(db, "ALPR");
    list = await listSavedSearches(db);
    expect(list[0].new_count).toBe(0);

    expect(await toggleSavedSearch(db, "ALPR", "all", 7)).toBe(false);
    expect(await listSavedSearches(db)).toHaveLength(0);
  });

  it("counts existing matches as the starting point, not as new", async () => {
    const db = new InMemorySqliteAdapter();
    await initDatabase(db);
    const catalog = (key: string) =>
      db.runAsync("INSERT INTO sync_meta (key, value, updated_at) VALUES (?, ?, ?)", [key, "x", "2026-12-23T00:00:00Z"]);
    const check = async (count: number) => {
      const [s] = await refreshSavedSearchCounts(db, async () => count);
      return [s.last_count, s.new_count];
    };

    await toggleSavedSearch(db, "contract");
    expect(await check(0)).toEqual([0, 0]); // nothing downloaded yet
    await catalog("room_catalog_sha256");
    expect(await check(25)).toEqual([25, 0]); // first records download
    await catalog("legis_as_of");
    expect(await check(40)).toEqual([40, 0]); // first meetings download
    expect(await check(42)).toEqual([42, 2]); // these are new

    await toggleSavedSearch(db, "contract");
    await toggleSavedSearch(db, "contract"); // watched again, catalogs already here
    expect(await check(42)).toEqual([42, 0]);
    expect(await check(43)).toEqual([43, 1]);
  });

  it("adds new matches to unopened ones and notifies once per arrival", async () => {
    const db = new InMemorySqliteAdapter();
    await initDatabase(db);
    await db.runAsync("INSERT INTO sync_meta (key, value, updated_at) VALUES (?, ?, ?)", [
      NOTIFY_WATCHED_KEY, "1", "2026-12-23T00:00:00Z",
    ]);
    await toggleSavedSearch(db, "ALPR", "all", 4);
    const send = jest.fn().mockResolvedValue("n");

    await notifyWatchedSearchMatches(db, await refreshSavedSearchCounts(db, async () => 7), send);
    const again = await refreshSavedSearchCounts(db, async () => 7);
    expect(await notifyWatchedSearchMatches(db, again, send)).toBe(false); // nothing arrived since
    const more = await refreshSavedSearchCounts(db, async () => 9);
    expect(more[0].new_count).toBe(5); // 3 not opened yet, plus 2
    await notifyWatchedSearchMatches(db, more, send);
    expect(send.mock.calls.map(([n]) => n.content.body)).toEqual(["ALPR (3)", "ALPR (2)"]);
  });

  it("notifies watched search matches only when enabled and new_count > 0", async () => {
    const db = new InMemorySqliteAdapter();
    await initDatabase(db);

    const scheduleFn = jest.fn().mockResolvedValue("notif-1");
    const withNew = [
      {
        query: "ALPR",
        scope: "all" as const,
        last_checked_at: "2026-12-21T00:00:00.000Z",
        last_count: 5,
        new_count: 3,
      },
      {
        query: "PFAS",
        scope: "library" as const,
        last_checked_at: "2026-12-21T00:00:00.000Z",
        last_count: 2,
        new_count: 0,
      },
    ];

    // Disabled by default (no key in sync_meta)
    expect(await notifyWatchedSearchMatches(db, withNew, scheduleFn)).toBe(false);
    expect(scheduleFn).not.toHaveBeenCalled();

    // Explicitly disabled ("0")
    await db.runAsync(
      "INSERT INTO sync_meta (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
      [NOTIFY_WATCHED_KEY, "0", "2026-12-23T00:00:00Z"],
    );
    expect(await notifyWatchedSearchMatches(db, withNew, scheduleFn)).toBe(false);
    expect(scheduleFn).not.toHaveBeenCalled();

    // Enabled ("1") but all new_count === 0
    await db.runAsync(
      "INSERT INTO sync_meta (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
      [NOTIFY_WATCHED_KEY, "1", "2026-12-23T00:00:00Z"],
    );
    const noNew = withNew.map((item) => ({ ...item, new_count: 0 }));
    expect(await notifyWatchedSearchMatches(db, noNew, scheduleFn)).toBe(false);
    expect(scheduleFn).not.toHaveBeenCalled();

    // Enabled ("1") and new_count > 0
    expect(await notifyWatchedSearchMatches(db, withNew, scheduleFn)).toBe(true);
    expect(scheduleFn).toHaveBeenCalledTimes(1);
    expect(scheduleFn).toHaveBeenCalledWith({
      content: {
        title: "New matches for watched searches",
        body: "ALPR (3)",
      },
      trigger: null,
    });
  });
});
