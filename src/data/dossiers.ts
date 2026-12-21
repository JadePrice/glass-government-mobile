import type {
  Dossier,
  DossierExportV1,
  DossierItem,
  DossierItemKind,
} from "../types/contracts";
import { cancelAllMeetingReminders } from "../reminders/localReminders";
import { defaultFileStore } from "./files";
import type { SqliteAdapter } from "./db";

function generateId(prefix: string): string {
  const randomUuid = globalThis.crypto?.randomUUID?.();
  if (randomUuid) {
    return `${prefix}_${randomUuid}`;
  }
  const rand = Math.random().toString(16).slice(2, 10);
  return `${prefix}_${Date.now().toString(36)}_${rand}`;
}

export async function listDossiers(db: SqliteAdapter): Promise<Dossier[]> {
  return db.getAllAsync<Dossier>(
    "SELECT id, name, description, created_at, updated_at FROM dossiers ORDER BY updated_at DESC, name ASC",
  );
}

export async function createDossier(
  db: SqliteAdapter,
  name: string,
  description = "",
): Promise<Dossier> {
  const trimmed = (name ?? "").trim();
  if (!trimmed) {
    throw new Error("Dossier name must not be empty.");
  }
  const now = new Date().toISOString();
  const dossier: Dossier = {
    id: generateId("dos"),
    name: trimmed,
    description: (description ?? "").trim(),
    created_at: now,
    updated_at: now,
  };
  await db.runAsync(
    `INSERT INTO dossiers (id, name, description, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?)`,
    [
      dossier.id,
      dossier.name,
      dossier.description,
      dossier.created_at,
      dossier.updated_at,
    ],
  );
  return dossier;
}

export async function renameDossier(
  db: SqliteAdapter,
  id: string,
  name: string,
  description?: string,
): Promise<void> {
  const trimmed = (name ?? "").trim();
  if (!trimmed) {
    throw new Error("Dossier name must not be empty.");
  }
  const now = new Date().toISOString();
  if (description !== undefined) {
    await db.runAsync(
      "UPDATE dossiers SET name = ?, description = ?, updated_at = ? WHERE id = ?",
      [trimmed, description.trim(), now, id],
    );
  } else {
    await db.runAsync(
      "UPDATE dossiers SET name = ?, updated_at = ? WHERE id = ?",
      [trimmed, now, id],
    );
  }
}

export async function deleteDossier(
  db: SqliteAdapter,
  id: string,
): Promise<void> {
  await db.withTransactionAsync(async () => {
    await db.runAsync("DELETE FROM dossier_items WHERE dossier_id = ?", [id]);
    await db.runAsync("DELETE FROM dossiers WHERE id = ?", [id]);
  });
}

export async function listDossierItems(
  db: SqliteAdapter,
  dossierId: string,
): Promise<DossierItem[]> {
  return db.getAllAsync<DossierItem>(
    `SELECT id, dossier_id, kind, target_key, jurisdiction, title_snapshot, page_n, tombstone, created_at
     FROM dossier_items
     WHERE dossier_id = ?
     ORDER BY created_at DESC`,
    [dossierId],
  );
}

export interface AddToDossierInput {
  dossierId: string;
  kind: DossierItemKind;
  targetKey: string;
  jurisdiction?: string | null;
  titleSnapshot: string;
  pageN?: number | null;
}

export async function addToDossier(
  db: SqliteAdapter,
  input: AddToDossierInput,
): Promise<DossierItem> {
  const jurisdiction = input.jurisdiction ?? null;
  const pageN = input.pageN ?? null;

  const existing = await db.getFirstAsync<DossierItem>(
    `SELECT id, dossier_id, kind, target_key, jurisdiction, title_snapshot, page_n, tombstone, created_at
     FROM dossier_items
     WHERE dossier_id = ?
       AND kind = ?
       AND target_key = ?
       AND COALESCE(jurisdiction, '') = COALESCE(?, '')
       AND COALESCE(page_n, -1) = COALESCE(?, -1)`,
    [input.dossierId, input.kind, input.targetKey, jurisdiction, pageN],
  );

  if (existing) {
    return existing;
  }

  const now = new Date().toISOString();
  const item: DossierItem = {
    id: generateId("item"),
    dossier_id: input.dossierId,
    kind: input.kind,
    target_key: input.targetKey,
    jurisdiction,
    title_snapshot: input.titleSnapshot,
    page_n: pageN,
    tombstone: null,
    created_at: now,
  };

  await db.withTransactionAsync(async () => {
    await db.runAsync(
      `INSERT INTO dossier_items (
        id, dossier_id, kind, target_key, jurisdiction, title_snapshot, page_n, tombstone, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        item.id,
        item.dossier_id,
        item.kind,
        item.target_key,
        item.jurisdiction ?? null,
        item.title_snapshot,
        item.page_n ?? null,
        item.tombstone ?? null,
        item.created_at,
      ],
    );
    await db.runAsync("UPDATE dossiers SET updated_at = ? WHERE id = ?", [
      now,
      input.dossierId,
    ]);
  });

  return item;
}

export async function removeDossierItem(
  db: SqliteAdapter,
  itemId: string,
): Promise<void> {
  await db.runAsync("DELETE FROM dossier_items WHERE id = ?", [itemId]);
}

export async function exportDossiersJson(
  db: SqliteAdapter,
): Promise<DossierExportV1> {
  const dossiers = await listDossiers(db);
  const full = await Promise.all(
    dossiers.map(async (d) => ({
      ...d,
      items: await listDossierItems(db, d.id),
    })),
  );
  return {
    schema_version: 1,
    exported_at: new Date().toISOString(),
    app: "glass-government-mobile",
    dossiers: full,
  };
}

const VALID_KINDS = new Set<DossierItemKind>(["record", "meeting", "matter"]);

export async function importDossiersJson(
  db: SqliteAdapter,
  rawJson: string,
): Promise<{ dossiersImported: number; itemsImported: number }> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    throw new Error("Invalid dossier export: malformed JSON.");
  }

  if (!parsed || typeof parsed !== "object") {
    throw new Error("Invalid dossier export: expected JSON object.");
  }

  const candidate = parsed as Partial<DossierExportV1>;
  if (candidate.schema_version !== 1) {
    throw new Error("Unsupported dossier export schema_version.");
  }
  if (candidate.app !== "glass-government-mobile") {
    throw new Error("Invalid dossier export: unrecognized app identifier.");
  }
  if (!Array.isArray(candidate.dossiers)) {
    throw new Error("Invalid dossier export: dossiers must be an array.");
  }

  let dossiersImported = 0;
  let itemsImported = 0;

  await db.withTransactionAsync(async () => {
    for (const entry of candidate.dossiers!) {
      if (
        !entry ||
        typeof entry !== "object" ||
        typeof entry.id !== "string" ||
        !entry.id.trim() ||
        typeof entry.name !== "string" ||
        !entry.name.trim()
      ) {
        throw new Error("Invalid dossier entry in export.");
      }

      const now = new Date().toISOString();
      const createdAt =
        typeof entry.created_at === "string" && entry.created_at
          ? entry.created_at
          : now;
      const updatedAt =
        typeof entry.updated_at === "string" && entry.updated_at
          ? entry.updated_at
          : now;
      const description =
        typeof entry.description === "string" ? entry.description : "";

      const existingDossier = await db.getFirstAsync<{ id: string }>(
        "SELECT id FROM dossiers WHERE id = ?",
        [entry.id],
      );
      if (!existingDossier) {
        await db.runAsync(
          `INSERT INTO dossiers (id, name, description, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?)`,
          [entry.id, entry.name.trim(), description, createdAt, updatedAt],
        );
        dossiersImported++;
      }

      const items = Array.isArray(entry.items) ? entry.items : [];
      for (const item of items) {
        if (
          !item ||
          typeof item !== "object" ||
          !VALID_KINDS.has(item.kind) ||
          typeof item.target_key !== "string" ||
          !item.target_key.trim()
        ) {
          throw new Error("Invalid dossier item entry in export.");
        }

        const jurisdiction =
          typeof item.jurisdiction === "string" ? item.jurisdiction : null;
        const pageN = typeof item.page_n === "number" ? item.page_n : null;

        const dup = await db.getFirstAsync<{ id: string }>(
          `SELECT id FROM dossier_items
           WHERE dossier_id = ?
             AND kind = ?
             AND target_key = ?
             AND COALESCE(jurisdiction, '') = COALESCE(?, '')
             AND COALESCE(page_n, -1) = COALESCE(?, -1)`,
          [entry.id, item.kind, item.target_key, jurisdiction, pageN],
        );
        if (dup) {
          continue;
        }

        const itemId =
          typeof item.id === "string" && item.id.trim()
            ? item.id
            : generateId("item");
        const idCollision = await db.getFirstAsync<{ id: string }>(
          "SELECT id FROM dossier_items WHERE id = ?",
          [itemId],
        );
        const safeItemId = idCollision ? generateId("item") : itemId;

        await db.runAsync(
          `INSERT INTO dossier_items (
            id, dossier_id, kind, target_key, jurisdiction, title_snapshot, page_n, tombstone, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            safeItemId,
            entry.id,
            item.kind,
            item.target_key,
            jurisdiction,
            typeof item.title_snapshot === "string" ? item.title_snapshot : "",
            pageN,
            typeof item.tombstone === "string" ? item.tombstone : null,
            typeof item.created_at === "string" && item.created_at
              ? item.created_at
              : now,
          ],
        );
        itemsImported++;
      }
    }
  });

  return { dossiersImported, itemsImported };
}

export interface StarredBodyRow {
  jurisdiction: string;
  body_name: string;
  created_at: string;
}

export async function listStarredBodies(
  db: SqliteAdapter,
  jurisdiction?: string,
): Promise<StarredBodyRow[]> {
  if (jurisdiction) {
    return db.getAllAsync<StarredBodyRow>(
      "SELECT jurisdiction, body_name, created_at FROM starred_bodies WHERE jurisdiction = ? ORDER BY body_name ASC",
      [jurisdiction],
    );
  }
  return db.getAllAsync<StarredBodyRow>(
    "SELECT jurisdiction, body_name, created_at FROM starred_bodies ORDER BY jurisdiction ASC, body_name ASC",
  );
}

export async function isBodyStarred(
  db: SqliteAdapter,
  jurisdiction: string,
  bodyName: string,
): Promise<boolean> {
  const row = await db.getFirstAsync<{ body_name: string }>(
    "SELECT body_name FROM starred_bodies WHERE jurisdiction = ? AND LOWER(body_name) = LOWER(?)",
    [jurisdiction, bodyName.trim()],
  );
  return Boolean(row);
}

export async function toggleStarredBody(
  db: SqliteAdapter,
  jurisdiction: string,
  bodyName: string,
): Promise<boolean> {
  const cleanName = bodyName.trim();
  const existing = await db.getFirstAsync<{ body_name: string }>(
    "SELECT body_name FROM starred_bodies WHERE jurisdiction = ? AND LOWER(body_name) = LOWER(?)",
    [jurisdiction, cleanName],
  );
  if (existing) {
    await db.runAsync(
      "DELETE FROM starred_bodies WHERE jurisdiction = ? AND LOWER(body_name) = LOWER(?)",
      [jurisdiction, cleanName],
    );
    return false;
  }

  await db.runAsync(
    "INSERT INTO starred_bodies (jurisdiction, body_name, created_at) VALUES (?, ?, ?)",
    [jurisdiction, cleanName, new Date().toISOString()],
  );
  return true;
}

async function defaultDeleteAllFiles(): Promise<void> {
  // The records folder plus any react-native-pdf cache copies from older builds.
  await defaultFileStore.removeAll();
}

export async function wipeAllLocalData(
  db: SqliteAdapter,
  deleteAllFiles?: () => Promise<void>,
  cancelReminders?: (db: SqliteAdapter) => Promise<unknown>,
): Promise<void> {
  // Cancel the OS notifications first: their ids live in scheduled_reminders and foia_requests.
  await (cancelReminders ?? cancelAllMeetingReminders)(db).catch(() => {});
  try {
    const foiaNotifs = await db.getAllAsync<{ notification_id: string | null }>(
      "SELECT notification_id FROM foia_requests WHERE notification_id IS NOT NULL",
    );
    if (foiaNotifs.length > 0) {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const Notifications = require("expo-notifications") as {
        cancelScheduledNotificationAsync?: (id: string) => Promise<void>;
      };
      for (const row of foiaNotifs) {
        if (row.notification_id && typeof Notifications?.cancelScheduledNotificationAsync === "function") {
          await Notifications.cancelScheduledNotificationAsync(row.notification_id).catch(() => {});
        }
      }
    }
  } catch {
    // Best-effort cancellation
  }

  await db.withTransactionAsync(async () => {
    await db.runAsync("DELETE FROM records_fts");
    await db.runAsync("DELETE FROM record_pages");
    await db.runAsync("DELETE FROM records");
    await db.runAsync("DELETE FROM meetings_fts");
    await db.runAsync("DELETE FROM meeting_items");
    await db.runAsync("DELETE FROM meetings");
    await db.runAsync("DELETE FROM dossier_items");
    await db.runAsync("DELETE FROM dossiers");
    await db.runAsync("DELETE FROM starred_bodies");
    await db.runAsync("DELETE FROM favorite_records");
    await db.runAsync("DELETE FROM power_maps");
    await db.runAsync("DELETE FROM scheduled_reminders");
    await db.runAsync("DELETE FROM saved_searches").catch(() => {});
    await db.runAsync("DELETE FROM meeting_notes").catch(() => {});
    await db.runAsync("DELETE FROM foia_requests").catch(() => {});
    await db.runAsync("DELETE FROM sync_meta");
    await db.runAsync("DELETE FROM api_cache");
  });

  const deleter = deleteAllFiles ?? defaultDeleteAllFiles;
  await deleter();
}
