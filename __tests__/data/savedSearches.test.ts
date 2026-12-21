import { initDatabase } from "../../src/data/db";
import {
  clearSavedSearchBadge,
  listSavedSearches,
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
});
