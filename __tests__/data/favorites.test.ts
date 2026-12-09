import { initDatabase } from "../../src/data/db";
import { wipeAllLocalData } from "../../src/data/dossiers";
import {
  isFavorite,
  listFavoriteSlugs,
  listFavorites,
  migrateFavorite,
  removeFavorite,
  toggleFavorite,
} from "../../src/data/favorites";
import { InMemorySqliteAdapter } from "../helpers/inMemoryDb";

describe("favorites", () => {
  let db: InMemorySqliteAdapter;

  beforeEach(async () => {
    db = new InMemorySqliteAdapter();
    await initDatabase(db);
  });

  it("toggles a record on and off", async () => {
    expect(await isFavorite(db, "aclu-draft-one")).toBe(false);
    expect(await toggleFavorite(db, "aclu-draft-one")).toBe(true);
    expect(await isFavorite(db, "aclu-draft-one")).toBe(true);
    expect(await toggleFavorite(db, "aclu-draft-one")).toBe(false);
    expect(await isFavorite(db, "aclu-draft-one")).toBe(false);
  });

  it("rejects a blank slug", async () => {
    await expect(toggleFavorite(db, "   ")).rejects.toThrow();
  });

  it("lists favorites with their slugs", async () => {
    await toggleFavorite(db, "a");
    await toggleFavorite(db, "b");
    const rows = await listFavorites(db);
    expect(rows.map((r) => r.slug).sort()).toEqual(["a", "b"]);
    expect(await listFavoriteSlugs(db)).toEqual(new Set(["a", "b"]));
  });

  it("follows a catalog redirect and does not duplicate", async () => {
    await toggleFavorite(db, "old");
    await migrateFavorite(db, "old", "new");
    expect(await isFavorite(db, "old")).toBe(false);
    expect(await isFavorite(db, "new")).toBe(true);

    await toggleFavorite(db, "old");
    await migrateFavorite(db, "old", "new");
    expect([...(await listFavoriteSlugs(db))]).toEqual(["new"]);
  });

  it("ignores a redirect for a record that is not a favorite", async () => {
    await migrateFavorite(db, "x", "y");
    expect(await listFavorites(db)).toEqual([]);
  });

  it("drops a retracted record", async () => {
    await toggleFavorite(db, "gone");
    await removeFavorite(db, "gone");
    expect(await isFavorite(db, "gone")).toBe(false);
  });

  it("is cleared by Wipe all local data", async () => {
    await toggleFavorite(db, "a");
    await wipeAllLocalData(db, async () => undefined);
    expect(await listFavorites(db)).toEqual([]);
  });
});
