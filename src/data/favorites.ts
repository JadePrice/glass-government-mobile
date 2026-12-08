import type { SqliteAdapter } from "./db";

/**
 * Favorite records: a per-device list of record slugs the reader marked to
 * come back to. Separate from page bookmarks (last-read page) and dossiers
 * (named, exportable research folders). Kept only on this device; cleared by
 * "Wipe all local data"; follows catalog redirects; dropped when a record is
 * retracted or removed from Glass Government.
 */

export interface FavoriteRow {
  slug: string;
  created_at: string;
}

export async function listFavorites(db: SqliteAdapter): Promise<FavoriteRow[]> {
  const rows = await db.getAllAsync<FavoriteRow>(
    "SELECT slug, created_at FROM favorite_records ORDER BY created_at DESC",
  );
  return Array.isArray(rows) ? rows : [];
}

export async function listFavoriteSlugs(db: SqliteAdapter): Promise<Set<string>> {
  return new Set((await listFavorites(db)).map((r) => r.slug));
}

export async function isFavorite(db: SqliteAdapter, slug: string): Promise<boolean> {
  const row = await db.getFirstAsync<{ slug: string }>(
    "SELECT slug FROM favorite_records WHERE slug = ?",
    [slug],
  );
  return Boolean(row);
}

/** Toggle a record's favorite state; returns the new state. */
export async function toggleFavorite(db: SqliteAdapter, slug: string): Promise<boolean> {
  const clean = slug.trim();
  if (!clean) throw new Error("A record slug is required.");
  if (await isFavorite(db, clean)) {
    await db.runAsync("DELETE FROM favorite_records WHERE slug = ?", [clean]);
    return false;
  }
  await db.runAsync(
    "INSERT INTO favorite_records (slug, created_at) VALUES (?, ?)",
    [clean, new Date().toISOString()],
  );
  return true;
}

/** Catalog redirect: move a favorite from the old slug to the new one. */
export async function migrateFavorite(
  db: SqliteAdapter,
  from: string,
  to: string,
): Promise<void> {
  const old = await db.getFirstAsync<FavoriteRow>(
    "SELECT slug, created_at FROM favorite_records WHERE slug = ?",
    [from],
  );
  if (!old) return;
  await db.runAsync("DELETE FROM favorite_records WHERE slug = ?", [from]);
  if (!(await isFavorite(db, to))) {
    await db.runAsync(
      "INSERT INTO favorite_records (slug, created_at) VALUES (?, ?)",
      [to, old.created_at],
    );
  }
}

/** Retraction or removal: the record is gone, so is the favorite. */
export async function removeFavorite(db: SqliteAdapter, slug: string): Promise<void> {
  await db.runAsync("DELETE FROM favorite_records WHERE slug = ?", [slug]);
}
