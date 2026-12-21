export interface SqliteAdapter {
  execAsync(sql: string): Promise<void>;
  runAsync(sql: string, params?: unknown[]): Promise<{ changes?: number }>;
  getAllAsync<T>(sql: string, params?: unknown[]): Promise<T[]>;
  getFirstAsync<T>(sql: string, params?: unknown[]): Promise<T | null>;
  withTransactionAsync<T>(fn: () => Promise<T>): Promise<T>;
}

const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS records (
  slug TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  citation TEXT NOT NULL DEFAULT '',
  agency TEXT NOT NULL DEFAULT '',
  date TEXT NOT NULL DEFAULT '',
  summary TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  verified TEXT NOT NULL DEFAULT '',
  archive_url TEXT NOT NULL DEFAULT '',
  group_name TEXT NOT NULL DEFAULT '',
  facets_json TEXT NOT NULL DEFAULT '{}',
  browse_json TEXT NOT NULL DEFAULT '{}',
  badge TEXT NOT NULL DEFAULT '',
  badge_kind TEXT NOT NULL DEFAULT '',
  added TEXT NOT NULL DEFAULT '',
  sort_title TEXT NOT NULL DEFAULT '',
  display_json TEXT NOT NULL DEFAULT '{}',
  file_json TEXT,
  file_sha256 TEXT,
  pages_url TEXT,
  thumb_url TEXT,
  download_state TEXT NOT NULL DEFAULT 'none',
  local_pdf_path TEXT,
  local_pdf_sha256 TEXT,
  verified_at TEXT,
  last_read_page INTEGER NOT NULL DEFAULT 1,
  citations_json TEXT,
  catalog_n INTEGER
);

CREATE TABLE IF NOT EXISTS record_pages (
  slug TEXT NOT NULL,
  page_n INTEGER NOT NULL,
  provenance TEXT NOT NULL DEFAULT '',
  text TEXT NOT NULL DEFAULT '',
  image_url TEXT,
  cite_json TEXT,
  PRIMARY KEY (slug, page_n)
);

CREATE VIRTUAL TABLE IF NOT EXISTS records_fts USING fts5(
  slug UNINDEXED,
  title,
  summary,
  citation,
  notes,
  agency,
  group_name,
  body_text,
  tokenize='porter unicode61'
);

CREATE TABLE IF NOT EXISTS meetings (
  jurisdiction TEXT NOT NULL,
  event_id TEXT NOT NULL,
  body TEXT NOT NULL DEFAULT '',
  date TEXT NOT NULL DEFAULT '',
  time TEXT NOT NULL DEFAULT '',
  agenda_status TEXT NOT NULL DEFAULT '',
  minutes_status TEXT NOT NULL DEFAULT '',
  agenda_url TEXT NOT NULL DEFAULT '',
  minutes_url TEXT NOT NULL DEFAULT '',
  source_url TEXT NOT NULL DEFAULT '',
  as_of TEXT NOT NULL DEFAULT '',
  scheduled_only INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (jurisdiction, event_id)
);

CREATE TABLE IF NOT EXISTS meeting_items (
  jurisdiction TEXT NOT NULL,
  event_id TEXT NOT NULL,
  item_id TEXT NOT NULL,
  sequence INTEGER,
  matter_file TEXT NOT NULL DEFAULT '',
  matter_type TEXT NOT NULL DEFAULT '',
  title TEXT NOT NULL DEFAULT '',
  action_taken TEXT NOT NULL DEFAULT '',
  source_url TEXT NOT NULL DEFAULT '',
  as_of TEXT NOT NULL DEFAULT '',
  PRIMARY KEY (jurisdiction, event_id, item_id)
);

CREATE VIRTUAL TABLE IF NOT EXISTS meetings_fts USING fts5(
  jurisdiction UNINDEXED,
  event_id UNINDEXED,
  body,
  item_title,
  matter_file,
  matter_type,
  action_taken,
  tokenize='porter unicode61'
);

CREATE TABLE IF NOT EXISTS dossiers (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS dossier_items (
  id TEXT PRIMARY KEY,
  dossier_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  target_key TEXT NOT NULL,
  jurisdiction TEXT,
  title_snapshot TEXT NOT NULL DEFAULT '',
  page_n INTEGER,
  tombstone TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS starred_bodies (
  jurisdiction TEXT NOT NULL,
  body_name TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (jurisdiction, body_name)
);

CREATE TABLE IF NOT EXISTS power_maps (
  slug TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  position INTEGER NOT NULL,
  body_json TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS favorite_records (
  slug TEXT PRIMARY KEY,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS scheduled_reminders (
  id TEXT PRIMARY KEY,
  jurisdiction TEXT NOT NULL,
  event_id TEXT NOT NULL,
  body TEXT NOT NULL,
  event_date TEXT NOT NULL,
  event_time TEXT NOT NULL DEFAULT '',
  notification_id TEXT,
  fire_at TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sync_meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS api_cache (
  cache_key TEXT PRIMARY KEY,
  payload_json TEXT NOT NULL,
  retrieved_at TEXT NOT NULL,
  expires_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS saved_searches (
  query TEXT PRIMARY KEY,
  scope TEXT NOT NULL DEFAULT 'all',
  last_checked_at TEXT NOT NULL,
  last_count INTEGER NOT NULL DEFAULT 0,
  new_count INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS meeting_notes (
  jurisdiction TEXT NOT NULL,
  event_id TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL,
  PRIMARY KEY (jurisdiction, event_id)
);

CREATE TABLE IF NOT EXISTS foia_requests (
  id TEXT PRIMARY KEY,
  dossier_id TEXT,
  jurisdiction TEXT NOT NULL,
  agency_name TEXT NOT NULL,
  custodian_email TEXT NOT NULL DEFAULT '',
  subject TEXT NOT NULL,
  body TEXT NOT NULL,
  source_context TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'draft',
  sent_at TEXT,
  follow_up_at TEXT,
  notification_id TEXT,
  attached_pdf_uri TEXT,
  created_at TEXT NOT NULL
);
`;

/**
 * Initialize all tables and FTS5 virtual tables on the provided SQLite adapter.
 */
export async function initDatabase(adapter: SqliteAdapter): Promise<void> {
  await adapter.execAsync(SCHEMA_SQL);
  await migrateSchema(adapter);
}

/**
 * Bring a database created by an older app version up to the current schema.
 * CREATE TABLE IF NOT EXISTS does not add columns to an existing table, so
 * each column added after the first release is added here when it is missing.
 * Safe to run on every open.
 */
export async function migrateSchema(adapter: SqliteAdapter): Promise<void> {
  const columns = await adapter.getAllAsync<{ name: string }>("PRAGMA table_info(records)");
  if (!columns.some((c) => c.name === "citations_json")) {
    // Citation text per style (MLA, Chicago, APA); null until the next catalog sync.
    await adapter.execAsync("ALTER TABLE records ADD COLUMN citations_json TEXT");
  }
  if (!columns.some((c) => c.name === "catalog_n")) {
    // The catalog's document order, for the website's sort. Forget the stored
    // catalog hash so the next sync rewrites every record with its position.
    await adapter.execAsync("ALTER TABLE records ADD COLUMN catalog_n INTEGER");
    await adapter
      .runAsync("DELETE FROM sync_meta WHERE key = ?", ["room_catalog_sha256"])
      .catch(() => undefined);
  }
}

let appDb: SqliteAdapter | null = null;
let initPromise: Promise<SqliteAdapter> | null = null;

/**
 * Override or reset the singleton database adapter for unit tests.
 */
export function setAppDbForTesting(adapter: SqliteAdapter | null): void {
  appDb = adapter;
  initPromise = null;
}

/**
 * Run transactions one at a time. expo-sqlite's `withTransactionAsync` is not
 * exclusive: a second BEGIN on the same connection fails, and its statements
 * would join (and roll back with) the first. Screens start syncs without
 * waiting (Meetings runs the static feed, ICS and live upserts together), so
 * every transaction goes through this queue. Never start a transaction inside
 * another: it would wait on itself.
 */
export function createTransactionQueue(): <T>(run: () => Promise<T>) => Promise<T> {
  let tail: Promise<unknown> = Promise.resolve();
  return <T>(run: () => Promise<T>): Promise<T> => {
    const next = tail.then(run, run);
    tail = next.then(
      () => undefined,
      () => undefined,
    );
    return next;
  };
}

/**
 * Lazily open and initialize the on-device Expo SQLite database.
 */
export async function getAppDb(): Promise<SqliteAdapter> {
  if (appDb) {
    return appDb;
  }
  if (initPromise) {
    return initPromise;
  }

  initPromise = (async () => {
    const SQLite = await import("expo-sqlite");
    const raw = await SQLite.openDatabaseAsync("glass-government.db");
    const inQueue = createTransactionQueue();
    const adapter: SqliteAdapter = {
      execAsync: (sql) => raw.execAsync(sql),
      runAsync: (sql, params) =>
        params ? raw.runAsync(sql, params as never) : raw.runAsync(sql),
      getAllAsync: <T>(sql: string, params?: unknown[]) =>
        params ? raw.getAllAsync<T>(sql, params as never) : raw.getAllAsync<T>(sql),
      getFirstAsync: <T>(sql: string, params?: unknown[]) =>
        params ? raw.getFirstAsync<T>(sql, params as never) : raw.getFirstAsync<T>(sql),
      withTransactionAsync: <T>(fn: () => Promise<T>): Promise<T> =>
        inQueue(async () => {
          let result!: T;
          await raw.withTransactionAsync(async () => {
            result = await fn();
          });
          return result;
        }),
    };
    await initDatabase(adapter);
    try {
      // Before any screen can start a download (see startupFileCleanup).
      const files = await import("./files");
      await files.startupFileCleanup(adapter);
    } catch {
      // Cleanup is best effort; the app still opens.
    }
    appDb = adapter;
    return adapter;
  })();

  try {
    return await initPromise;
  } catch (err) {
    initPromise = null;
    throw err;
  }
}
