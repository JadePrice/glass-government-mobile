import { maskSensitive } from "../search/fts";
import type {
  DownloadState,
  MobileCatalog,
  MobileCatalogDocument,
  MobileFileSpec,
  MobileManifest,
  PagesDocument,
  PageTextEntry,
  ReadingRoomCollectionMeta,
  RecordDisplay,
  SearchVocab,
  RecordCitations,
  StoredRecord,
} from "../types/contracts";
import { assertAllowedFetchUrl } from "./allowlist";
import type { SqliteAdapter } from "./db";
import { removePreviewForSlug } from "./downloader";
import { migrateFavorite, removeFavorite } from "./favorites";
import { syncPowerMaps } from "./powerMaps";
import { defaultFileStore } from "./files";
import { sha256Text } from "./textHash";

export const MANIFEST_URL =
  "https://glassgovernment.org/library/mobile/manifest.v1.json";

export const RETRACTION_TOMBSTONE =
  "Record retracted or removed from Glass Government";

export interface SyncReadingRoomOptions {
  fetchImpl?: typeof fetch;
  deleteFile?: (path: string) => Promise<void>;
  verifySha256?: (data: string) => Promise<string | null>;
}

export interface SyncReadingRoomResult {
  updated: boolean;
  recordsCount: number;
  purgedSlugs: string[];
  migratedSlugs: Array<{ from: string; to: string }>;
}

interface RawRecordRow {
  slug: string;
  title: string;
  citation: string;
  agency: string;
  date: string;
  summary: string;
  notes: string;
  verified: string;
  archive_url: string;
  group_name: string;
  facets_json: string;
  browse_json: string;
  badge: string;
  badge_kind: string;
  added: string;
  sort_title: string;
  display_json: string;
  file_json: string | null;
  file_sha256: string | null;
  pages_url: string | null;
  thumb_url: string | null;
  download_state: DownloadState;
  local_pdf_path: string | null;
  local_pdf_sha256: string | null;
  verified_at: string | null;
  last_read_page: number;
  citations_json?: string | null;
  catalog_n?: number | null;
}

interface RawPageRow {
  slug: string;
  page_n: number;
  provenance: string;
  text: string;
  image_url: string | null;
  cite_json: string | null;
}

/** Keep only the three known styles, as text, with the same masking the search index gets. */
export function maskCitations(raw: unknown): RecordCitations {
  const out: RecordCitations = {};
  if (!raw || typeof raw !== "object") return out;
  for (const style of ["mla", "chicago", "apa"] as const) {
    const value = (raw as Record<string, unknown>)[style];
    if (typeof value === "string" && value.trim()) out[style] = maskSensitive(value.trim());
  }
  return out;
}

function normalizeSlug(slug: string): string {
  return (slug ?? "").trim().replace(/^\/+|\/+$/g, "");
}

function parseJsonOr<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) {
    return fallback;
  }
  try {
    const parsed = JSON.parse(raw) as T | null | undefined;
    return parsed ?? fallback;
  } catch {
    return fallback;
  }
}

export function rowToStoredRecord(row: RawRecordRow): StoredRecord {
  return {
    slug: row.slug,
    title: row.title,
    citation: row.citation,
    citations: parseJsonOr<RecordCitations>(row.citations_json, {}),
    agency: row.agency,
    date: row.date,
    summary: row.summary,
    notes: row.notes,
    verified: row.verified,
    archive_url: row.archive_url,
    group: row.group_name,
    facets: parseJsonOr<Record<string, string>>(row.facets_json, {}),
    browse: parseJsonOr<Record<string, string[]>>(row.browse_json, {}),
    badge: row.badge,
    badge_kind: row.badge_kind,
    added: row.added,
    sort_title: row.sort_title,
    display: parseJsonOr<RecordDisplay>(row.display_json, {}),
    file: parseJsonOr<MobileFileSpec | null>(row.file_json, null),
    pages_url: row.pages_url,
    thumb_url: row.thumb_url,
    download_state: row.download_state,
    local_pdf_path: row.local_pdf_path,
    local_pdf_sha256: row.local_pdf_sha256,
    verified_at: row.verified_at,
    last_read_page: row.last_read_page ?? 1,
    catalog_n: typeof row.catalog_n === "number" ? row.catalog_n : null,
  };
}

async function defaultDeleteFile(path: string): Promise<void> {
  await defaultFileStore.remove(path);
}

async function safeDeleteFile(
  path: string | null | undefined,
  deleteFile?: (p: string) => Promise<void>,
): Promise<void> {
  if (!path) {
    return;
  }
  const deleter = deleteFile ?? defaultDeleteFile;
  await deleter(path);
}

async function computeSha256Hex(
  data: string,
  verifySha256?: (text: string) => Promise<string | null>,
): Promise<string | null> {
  if (verifySha256) {
    const got = await verifySha256(data);
    return got ? got.trim().toLowerCase() : null;
  }
  return sha256Text(data);
}

async function setSyncMeta(
  db: SqliteAdapter,
  key: string,
  value: string,
  nowIso: string,
): Promise<void> {
  await db.runAsync(
    `INSERT INTO sync_meta (key, value, updated_at)
     VALUES (?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
    [key, value, nowIso],
  );
}

async function purgeSlugInTx(
  db: SqliteAdapter,
  slug: string,
  deleteFile?: (p: string) => Promise<void>,
): Promise<void> {
  const existing = await db.getFirstAsync<{ local_pdf_path: string | null }>(
    "SELECT local_pdf_path FROM records WHERE slug = ?",
    [slug],
  );
  if (existing?.local_pdf_path) {
    await safeDeleteFile(existing.local_pdf_path, deleteFile);
  }
  await removePreviewForSlug(db, slug, deleteFile).catch(() => undefined);

  await db.runAsync("DELETE FROM record_pages WHERE slug = ?", [slug]);
  await db.runAsync("DELETE FROM records_fts WHERE slug = ?", [slug]);
  await db.runAsync("DELETE FROM records WHERE slug = ?", [slug]);
  await db.runAsync(
    "UPDATE dossier_items SET tombstone = ? WHERE kind = 'record' AND target_key = ?",
    [RETRACTION_TOMBSTONE, slug],
  );
  await removeFavorite(db, slug);
}

async function upsertRecordFts(
  db: SqliteAdapter,
  doc: {
    slug: string;
    title: string;
    summary: string;
    citation: string;
    notes: string;
    agency: string;
    group: string;
  },
  bodyText: string,
): Promise<void> {
  await db.runAsync("DELETE FROM records_fts WHERE slug = ?", [doc.slug]);
  await db.runAsync(
    `INSERT INTO records_fts (slug, title, summary, citation, notes, agency, group_name, body_text)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      doc.slug,
      maskSensitive(doc.title),
      maskSensitive(doc.summary),
      maskSensitive(doc.citation),
      maskSensitive(doc.notes),
      maskSensitive(doc.agency),
      maskSensitive(doc.group),
      maskSensitive(bodyText),
    ],
  );
}

/**
 * Synchronize the offline Reading Room catalog from `manifest.v1.json`,
 * verifying SHA-256 integrity, migrating redirected dossier bookmarks,
 * and purging retracted or removed slugs.
 */
export async function syncReadingRoom(
  db: SqliteAdapter,
  opts?: SyncReadingRoomOptions,
): Promise<SyncReadingRoomResult> {
  const fetcher = opts?.fetchImpl ?? fetch;
  const manifestUrl = assertAllowedFetchUrl(MANIFEST_URL);

  const manifestRes = await fetcher(manifestUrl.toString(), {
    cache: "no-store",
  });
  if (!manifestRes.ok) {
    throw new Error(
      `Failed to fetch Reading Room manifest (${manifestRes.status})`,
    );
  }
  const manifest = (await manifestRes.json()) as MobileManifest;
  if (manifest.schema_version !== 1 || !manifest.catalog_url) {
    throw new Error("Invalid Reading Room manifest payload.");
  }

  // Power maps ride on the same manifest but never block the records: a map
  // feed that fails to fetch or verify leaves the last good copy in place.
  try {
    await syncPowerMaps(db, manifest, {
      fetchImpl: fetcher,
      verifySha256: opts?.verifySha256,
    });
  } catch (err) {
    if (typeof __DEV__ !== "undefined" && __DEV__) {
      console.warn("Power maps sync failed", err);
    }
  }

  const storedSha = await db.getFirstAsync<{ value: string }>(
    "SELECT value FROM sync_meta WHERE key = ?",
    ["room_catalog_sha256"],
  );
  const countRow = await db.getFirstAsync<{ cnt: number }>(
    "SELECT COUNT(*) AS cnt FROM records",
  );
  const existingCount = Number(countRow?.cnt ?? 0);
  const missingCitationsRow = await db.getFirstAsync<{ cnt: number }>(
    "SELECT COUNT(*) AS cnt FROM records WHERE citations_json IS NULL",
  );
  const missingCitations = Number(missingCitationsRow?.cnt ?? 0);

  if (
    storedSha?.value === manifest.catalog_sha256 &&
    existingCount > 0 &&
    missingCitations === 0
  ) {
    return {
      updated: false,
      recordsCount: existingCount,
      purgedSlugs: [],
      migratedSlugs: [],
    };
  }

  const catalogUrl = assertAllowedFetchUrl(manifest.catalog_url);
  const catalogRes = await fetcher(catalogUrl.toString());
  if (!catalogRes.ok) {
    throw new Error(
      `Failed to fetch Reading Room catalog (${catalogRes.status})`,
    );
  }
  const catalogText = await catalogRes.text();

  const actualSha = await computeSha256Hex(catalogText, opts?.verifySha256);
  if (manifest.catalog_sha256 && !actualSha) {
    // Fail closed: a catalog the app cannot check is not trusted. This used
    // to skip the check silently on phones (no crypto.subtle in Hermes).
    throw new Error(
      "Reading Room catalog could not be verified: no SHA-256 available on this device.",
    );
  }
  if (
    actualSha &&
    manifest.catalog_sha256 &&
    actualSha !== manifest.catalog_sha256.trim().toLowerCase()
  ) {
    throw new Error(
      `Reading Room catalog SHA-256 mismatch: expected ${manifest.catalog_sha256}, got ${actualSha}`,
    );
  }

  const catalog = JSON.parse(catalogText) as MobileCatalog;
  if (catalog.schema_version !== 1 || !Array.isArray(catalog.documents)) {
    throw new Error("Invalid Reading Room catalog payload.");
  }

  const redirects = (manifest.redirects ?? [])
    .map((r) => ({ from: normalizeSlug(r.from), to: normalizeSlug(r.to) }))
    .filter((r) => r.from && r.to && r.from !== r.to);

  const redirectSourceSlugs = new Set(redirects.map((r) => r.from));
  const excludedSlugs = new Set(
    (manifest.excluded_slugs ?? []).map(normalizeSlug).filter(Boolean),
  );
  const docsBySlug = new Map<string, MobileCatalogDocument>();
  // Each document's position in the catalog: the website's list order.
  const catalogN = new Map<string, number>();
  catalog.documents.forEach((doc, i) => {
    const cleanSlug = normalizeSlug(doc.slug);
    docsBySlug.set(cleanSlug, { ...doc, slug: cleanSlug });
    if (!catalogN.has(cleanSlug)) catalogN.set(cleanSlug, i);
  });
  const newSlugs = new Set(docsBySlug.keys());

  const purgedSlugs: string[] = [];
  const migratedSlugs: Array<{ from: string; to: string }> = [];
  const nowIso = new Date().toISOString();

  await db.withTransactionAsync(async () => {
    const existingRows = await db.getAllAsync<{
      slug: string;
      file_sha256: string | null;
      file_json: string | null;
      download_state: DownloadState;
      local_pdf_path: string | null;
      local_pdf_sha256: string | null;
      verified_at: string | null;
      last_read_page: number;
    }>(
      "SELECT slug, file_sha256, file_json, download_state, local_pdf_path, local_pdf_sha256, verified_at, last_read_page FROM records",
    );

    const existingMap = new Map(existingRows.map((r) => [r.slug, r]));
    const localSlugs = new Set(existingMap.keys());

    for (const { from, to } of redirects) {
      await migrateFavorite(db, from, to);
      const matchingItems = await db.getAllAsync<{
        id: string;
        dossier_id: string;
        page_n: number | null;
      }>(
        "SELECT id, dossier_id, page_n FROM dossier_items WHERE kind = 'record' AND target_key = ?",
        [from],
      );

      if (matchingItems.length > 0) {
        const targetDoc = docsBySlug.get(to);
        for (const item of matchingItems) {
          const dup = await db.getFirstAsync<{ id: string }>(
            `SELECT id FROM dossier_items
             WHERE dossier_id = ? AND kind = 'record' AND target_key = ?
               AND COALESCE(page_n, -1) = COALESCE(?, -1)`,
            [item.dossier_id, to, item.page_n ?? null],
          );
          if (dup) {
            await db.runAsync("DELETE FROM dossier_items WHERE id = ?", [item.id]);
          } else if (targetDoc) {
            await db.runAsync(
              "UPDATE dossier_items SET target_key = ?, title_snapshot = ?, tombstone = NULL WHERE id = ?",
              [to, targetDoc.title, item.id],
            );
          } else {
            await db.runAsync(
              "UPDATE dossier_items SET target_key = ?, tombstone = NULL WHERE id = ?",
              [to, item.id],
            );
          }
        }
        migratedSlugs.push({ from, to });
      }

      if (localSlugs.has(from) && !newSlugs.has(from)) {
        const oldRec = existingMap.get(from);
        if (oldRec?.local_pdf_path) {
          await safeDeleteFile(oldRec.local_pdf_path, opts?.deleteFile);
        }
        await db.runAsync("DELETE FROM record_pages WHERE slug = ?", [from]);
        await db.runAsync("DELETE FROM records_fts WHERE slug = ?", [from]);
        await db.runAsync("DELETE FROM records WHERE slug = ?", [from]);
      }
    }

    const removed = new Set<string>();
    for (const slug of localSlugs) {
      if (!newSlugs.has(slug) && !redirectSourceSlugs.has(slug)) {
        removed.add(slug);
      }
    }
    for (const slug of excludedSlugs) {
      removed.add(slug);
    }

    for (const slug of Array.from(removed).sort()) {
      await purgeSlugInTx(db, slug, opts?.deleteFile);
      purgedSlugs.push(slug);
    }

    for (const doc of docsBySlug.values()) {
      const existing = existingMap.get(doc.slug);
      const newFileSha = doc.file?.sha256 ?? null;
      const newViewSha = doc.file?.view_sha256 ?? null;
      const oldFile = parseJsonOr<MobileFileSpec | null>(
        existing?.file_json,
        null,
      );

      let downloadState: DownloadState = "none";
      let localPdfPath: string | null = null;
      let localPdfSha256: string | null = null;
      let verifiedAt: string | null = null;
      let lastReadPage = 1;
      let fileChanged = false;

      if (existing) {
        const canonicalUnchanged =
          (existing.file_sha256 ?? null) === newFileSha;
        const usingViewCopy =
          Boolean(oldFile?.view_sha256) &&
          existing.local_pdf_sha256?.toLowerCase() ===
            oldFile?.view_sha256?.toLowerCase();
        const viewUnchanged =
          !usingViewCopy ||
          (oldFile?.view_sha256 ?? null) === newViewSha;

        if (canonicalUnchanged && viewUnchanged) {
          downloadState = existing.download_state;
          localPdfPath = existing.local_pdf_path;
          localPdfSha256 = existing.local_pdf_sha256;
          verifiedAt = existing.verified_at;
          lastReadPage = existing.last_read_page ?? 1;
        } else {
          fileChanged = true;
          if (existing.local_pdf_path) {
            await safeDeleteFile(existing.local_pdf_path, opts?.deleteFile);
          }
          await db.runAsync("DELETE FROM record_pages WHERE slug = ?", [
            doc.slug,
          ]);
        }
      }

      await db.runAsync(
        `INSERT INTO records (
          slug, title, citation, agency, date, summary, notes, verified,
          archive_url, group_name, facets_json, browse_json, badge, badge_kind,
          added, sort_title, display_json, file_json, file_sha256, pages_url,
          thumb_url, download_state, local_pdf_path, local_pdf_sha256,
          verified_at, last_read_page, citations_json, catalog_n
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(slug) DO UPDATE SET
          title = excluded.title,
          citation = excluded.citation,
          agency = excluded.agency,
          date = excluded.date,
          summary = excluded.summary,
          notes = excluded.notes,
          verified = excluded.verified,
          archive_url = excluded.archive_url,
          group_name = excluded.group_name,
          facets_json = excluded.facets_json,
          browse_json = excluded.browse_json,
          badge = excluded.badge,
          badge_kind = excluded.badge_kind,
          added = excluded.added,
          sort_title = excluded.sort_title,
          display_json = excluded.display_json,
          file_json = excluded.file_json,
          file_sha256 = excluded.file_sha256,
          pages_url = excluded.pages_url,
          thumb_url = excluded.thumb_url,
          download_state = excluded.download_state,
          local_pdf_path = excluded.local_pdf_path,
          local_pdf_sha256 = excluded.local_pdf_sha256,
          verified_at = excluded.verified_at,
          last_read_page = excluded.last_read_page,
          citations_json = excluded.citations_json,
          catalog_n = excluded.catalog_n`,
        [
          doc.slug,
          doc.title,
          doc.citation ?? "",
          doc.agency ?? "",
          doc.date ?? "",
          doc.summary ?? "",
          doc.notes ?? "",
          doc.verified ?? "",
          doc.archive_url ?? "",
          doc.group ?? "",
          JSON.stringify(doc.facets ?? {}),
          JSON.stringify(doc.browse ?? {}),
          doc.badge ?? "",
          doc.badge_kind ?? "",
          doc.added ?? "",
          doc.sort_title ?? doc.title,
          JSON.stringify(doc.display ?? {}),
          doc.file ? JSON.stringify(doc.file) : null,
          newFileSha,
          doc.pages_url ?? null,
          doc.thumb_url ?? null,
          downloadState,
          localPdfPath,
          localPdfSha256,
          verifiedAt,
          lastReadPage,
          JSON.stringify(maskCitations(doc.citations)),
          catalogN.get(doc.slug) ?? null,
        ],
      );

      let bodyText = "";
      if (!fileChanged) {
        const pageRows = await db.getAllAsync<{ text: string }>(
          "SELECT text FROM record_pages WHERE slug = ? ORDER BY page_n ASC",
          [doc.slug],
        );
        bodyText = pageRows.map((p) => p.text).join("\n");
      }

      await upsertRecordFts(
        db,
        {
          slug: doc.slug,
          title: doc.title,
          summary: doc.summary ?? "",
          citation: doc.citation ?? "",
          notes: doc.notes ?? "",
          agency: doc.agency ?? "",
          group: doc.group ?? "",
        },
        bodyText,
      );
    }

    await setSyncMeta(db, "room_catalog_sha256", manifest.catalog_sha256, nowIso);
    await setSyncMeta(db, "room_pack_hash", manifest.pack_hash, nowIso);
    await setSyncMeta(db, "room_manifest_json", JSON.stringify(manifest), nowIso);
    await setSyncMeta(
      db,
      "room_collections_json",
      JSON.stringify(catalog.collections ?? []),
      nowIso,
    );
    await setSyncMeta(
      db,
      "room_entities_json",
      JSON.stringify(catalog.entities ?? []),
      nowIso,
    );
    await setSyncMeta(
      db,
      "room_facets_json",
      JSON.stringify(catalog.facets ?? []),
      nowIso,
    );
    await setSyncMeta(db, "room_last_sync_at", nowIso, nowIso);
  });

  if (manifest.vocab_url) {
    try {
      const vocabUrl = assertAllowedFetchUrl(manifest.vocab_url);
      const vocabRes = await fetcher(vocabUrl.toString());
      if (vocabRes.ok) {
        const vocab = (await vocabRes.json()) as SearchVocab;
        if (vocab && vocab.v === 1) {
          await setSyncMeta(
            db,
            "search_vocab_json",
            JSON.stringify(vocab),
            new Date().toISOString(),
          );
        }
      }
    } catch {
      // Optional search-vocab fetch failures do not abort catalog sync.
    }
  }

  return {
    updated: true,
    recordsCount: docsBySlug.size,
    purgedSlugs,
    migratedSlugs,
  };
}

/**
 * Purge a single record from local SQLite, FTS5, and offline PDF storage
 * (for example after an online 404 or 410 retraction response).
 */
export async function purgeSingleSlug(
  db: SqliteAdapter,
  slug: string,
  deleteFile?: (p: string) => Promise<void>,
): Promise<void> {
  const cleanSlug = normalizeSlug(slug);
  if (!cleanSlug) {
    return;
  }
  await db.withTransactionAsync(async () => {
    await purgeSlugInTx(db, cleanSlug, deleteFile);
  });
}

/**
 * Fetch and cache OCR page text (`pages.json`) for a record and index it
 * into `records_fts`. Purges the record if the server returns 404 or 410.
 */
export async function fetchRecordPages(
  db: SqliteAdapter,
  slug: string,
  pagesUrl: string,
  fetchImpl?: typeof fetch,
  deleteFile?: (p: string) => Promise<void>,
): Promise<PagesDocument | null> {
  const cleanSlug = normalizeSlug(slug);
  const fetcher = fetchImpl ?? fetch;
  const resolved = assertAllowedFetchUrl(pagesUrl);

  const res = await fetcher(resolved.toString());
  if (res.status === 404 || res.status === 410) {
    await purgeSingleSlug(db, cleanSlug, deleteFile);
    return null;
  }
  if (!res.ok) {
    throw new Error(`Failed to fetch pages for ${cleanSlug} (${res.status})`);
  }

  const pagesDoc = (await res.json()) as PagesDocument;
  const pages = Array.isArray(pagesDoc.pages) ? pagesDoc.pages : [];

  await db.withTransactionAsync(async () => {
    await db.runAsync("DELETE FROM record_pages WHERE slug = ?", [cleanSlug]);
    for (const p of pages) {
      await db.runAsync(
        `INSERT INTO record_pages (slug, page_n, provenance, text, image_url, cite_json)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [
          cleanSlug,
          p.n,
          p.provenance ?? "",
          maskSensitive(p.text ?? ""),
          p.image_url ?? null,
          p.cite ? JSON.stringify(p.cite) : null,
        ],
      );
    }

    const rec = await db.getFirstAsync<RawRecordRow>(
      "SELECT * FROM records WHERE slug = ?",
      [cleanSlug],
    );
    if (rec) {
      const bodyText = pages.map((p) => p.text ?? "").join("\n");
      await upsertRecordFts(
        db,
        {
          slug: rec.slug,
          title: rec.title,
          summary: rec.summary,
          citation: rec.citation,
          notes: rec.notes,
          agency: rec.agency,
          group: rec.group_name,
        },
        bodyText,
      );
    }
  });

  return pagesDoc;
}

export async function getStoredCollections(
  db: SqliteAdapter,
): Promise<ReadingRoomCollectionMeta[]> {
  const row = await db.getFirstAsync<{ value: string }>(
    "SELECT value FROM sync_meta WHERE key = ?",
    ["room_collections_json"],
  );
  if (!row?.value) return [];
  const parsed = parseJsonOr<ReadingRoomCollectionMeta[]>(row.value, []);
  return Array.isArray(parsed)
    ? parsed.filter((c) => Boolean(c && (c.slug || c.title)))
    : [];
}

export async function listRecords(
  db: SqliteAdapter,
  opts?: { group?: string; agency?: string; limit?: number },
): Promise<StoredRecord[]> {
  const where: string[] = [];
  const params: unknown[] = [];

  if (opts?.group) {
    where.push("group_name = ?");
    params.push(opts.group);
  }
  if (opts?.agency) {
    where.push("agency = ?");
    params.push(opts.agency);
  }

  const whereSql = where.length > 0 ? `WHERE ${where.join(" AND ")}` : "";
  const limit = opts?.limit;
  const limitSql = typeof limit === "number" && limit > 0 ? "LIMIT ?" : "";
  if (limitSql && typeof limit === "number") {
    params.push(limit);
  }

  const rows = await db.getAllAsync<RawRecordRow>(
    `SELECT * FROM records ${whereSql} ORDER BY sort_title ASC, slug ASC ${limitSql}`,
    params,
  );
  return rows.map(rowToStoredRecord);
}

export async function getRecord(
  db: SqliteAdapter,
  slug: string,
): Promise<StoredRecord | null> {
  const row = await db.getFirstAsync<RawRecordRow>(
    "SELECT * FROM records WHERE slug = ?",
    [normalizeSlug(slug)],
  );
  return row ? rowToStoredRecord(row) : null;
}

export async function getRecordPages(
  db: SqliteAdapter,
  slug: string,
): Promise<PageTextEntry[]> {
  const rows = await db.getAllAsync<RawPageRow>(
    "SELECT * FROM record_pages WHERE slug = ? ORDER BY page_n ASC",
    [normalizeSlug(slug)],
  );
  return rows.map((r) => ({
    n: r.page_n,
    provenance: r.provenance,
    text: r.text,
    ...(r.image_url ? { image_url: r.image_url } : {}),
    ...(r.cite_json
      ? { cite: parseJsonOr<Record<string, unknown>>(r.cite_json, {}) }
      : {}),
  }));
}

export async function setLastReadPage(
  db: SqliteAdapter,
  slug: string,
  page: number,
): Promise<void> {
  const safePage = Math.max(1, Math.floor(page));
  await db.runAsync("UPDATE records SET last_read_page = ? WHERE slug = ?", [
    safePage,
    normalizeSlug(slug),
  ]);
}
