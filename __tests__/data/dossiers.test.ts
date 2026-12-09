import { initDatabase } from "../../src/data/db";
import {
  addToDossier,
  createDossier,
  deleteDossier,
  exportDossiersJson,
  importDossiersJson,
  isBodyStarred,
  listDossierItems,
  listDossiers,
  listStarredBodies,
  removeDossierItem,
  renameDossier,
  toggleStarredBody,
  wipeAllLocalData,
} from "../../src/data/dossiers";
import { cancelAllMeetingReminders, type NotificationsAdapter } from "../../src/reminders/localReminders";
import { InMemorySqliteAdapter } from "../helpers/inMemoryDb";

describe("dossiers", () => {
  let db: InMemorySqliteAdapter;

  beforeEach(async () => {
    db = new InMemorySqliteAdapter();
    await initDatabase(db);
  });

  it("creates, renames, deduplicates items, removes items, and deletes dossiers", async () => {
    await expect(createDossier(db, "   ")).rejects.toThrow();

    const dos = await createDossier(db, "Surveillance Oversight", "ALPR & BWC");
    expect((await listDossiers(db)).map((d) => d.name)).toEqual([
      "Surveillance Oversight",
    ]);

    await renameDossier(db, dos.id, "Dane ALPR Oversight", "Updated desc");
    const renamed = (await listDossiers(db))[0];
    expect(renamed.name).toBe("Dane ALPR Oversight");
    expect(renamed.description).toBe("Updated desc");

    const item1 = await addToDossier(db, {
      dossierId: dos.id,
      kind: "record",
      targetKey: "flock-safety-contract",
      titleSnapshot: "Flock Safety MSA",
      pageN: 3,
    });
    const dup = await addToDossier(db, {
      dossierId: dos.id,
      kind: "record",
      targetKey: "flock-safety-contract",
      titleSnapshot: "Flock Safety MSA",
      pageN: 3,
    });
    expect(dup.id).toBe(item1.id);

    const item2 = await addToDossier(db, {
      dossierId: dos.id,
      kind: "meeting",
      targetKey: "28001",
      jurisdiction: "madison",
      titleSnapshot: "COMMON COUNCIL",
    });
    expect(await listDossierItems(db, dos.id)).toHaveLength(2);

    await removeDossierItem(db, item2.id);
    expect(await listDossierItems(db, dos.id)).toHaveLength(1);

    await deleteDossier(db, dos.id);
    expect(await listDossiers(db)).toEqual([]);
    expect(await listDossierItems(db, dos.id)).toEqual([]);
  });

  it("exports and imports DossierExportV1 JSON with deduplication and schema validation", async () => {
    const dos = await createDossier(db, "ALPR Pack");
    await addToDossier(db, {
      dossierId: dos.id,
      kind: "record",
      targetKey: "flock-safety-contract",
      titleSnapshot: "Flock Safety MSA",
      pageN: 1,
    });
    await addToDossier(db, {
      dossierId: dos.id,
      kind: "matter",
      targetKey: "90001",
      jurisdiction: "madison",
      titleSnapshot: "ALPR Audit Policy",
    });

    const exported = await exportDossiersJson(db);
    expect(exported.schema_version).toBe(1);
    expect(exported.app).toBe("glass-government-mobile");
    expect(exported.dossiers).toHaveLength(1);
    expect(exported.dossiers[0].items).toHaveLength(2);

    const serialized = JSON.stringify(exported);

    // Import into a fresh database
    const freshDb = new InMemorySqliteAdapter();
    await initDatabase(freshDb);

    const firstImport = await importDossiersJson(freshDb, serialized);
    expect(firstImport).toEqual({ dossiersImported: 1, itemsImported: 2 });

    // Re-importing the exact same payload must deduplicate safely
    const secondImport = await importDossiersJson(freshDb, serialized);
    expect(secondImport).toEqual({ dossiersImported: 0, itemsImported: 0 });

    const restoredItems = await listDossierItems(freshDb, dos.id);
    expect(restoredItems).toHaveLength(2);

    // Rejects malformed / invalid exports cleanly
    await expect(importDossiersJson(freshDb, "{bad json")).rejects.toThrow(
      /malformed JSON/i,
    );
    await expect(
      importDossiersJson(
        freshDb,
        JSON.stringify({ schema_version: 2, app: "glass-government-mobile", dossiers: [] }),
      ),
    ).rejects.toThrow(/schema_version/i);
    await expect(
      importDossiersJson(
        freshDb,
        JSON.stringify({ schema_version: 1, app: "other-app", dossiers: [] }),
      ),
    ).rejects.toThrow(/app/i);
  });

  it("manages starred bodies and wipes all local data", async () => {
    expect(await isBodyStarred(db, "madison", "Common Council")).toBe(false);
    expect(await toggleStarredBody(db, "madison", "Common Council")).toBe(true);
    expect(await isBodyStarred(db, "madison", "common council")).toBe(true);
    expect(await listStarredBodies(db, "madison")).toHaveLength(1);

    expect(await toggleStarredBody(db, "madison", "Common Council")).toBe(false);
    expect(await listStarredBodies(db)).toEqual([]);

    await createDossier(db, "Temp");
    await toggleStarredBody(db, "dane", "County Board");
    let wipedFiles = false;
    await wipeAllLocalData(db, async () => {
      wipedFiles = true;
    });

    expect(wipedFiles).toBe(true);
    expect(await listDossiers(db)).toEqual([]);
    expect(await listStarredBodies(db)).toEqual([]);
  });

  it("cancels scheduled reminder notifications before wiping their ids", async () => {
    for (const [eventId, notif] of [["28001", "notif-1"], ["28002", null]] as const) {
      await db.runAsync(
        `INSERT INTO scheduled_reminders (
          id, jurisdiction, event_id, body, event_date, event_time, notification_id, fire_at, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [`madison:${eventId}`, "madison", eventId, "COMMON COUNCIL", "2026-12-20", "6:30 PM", notif, "2026-12-20T23:00:00Z", "2026-12-08T00:00:00Z"],
      );
    }
    const cancelled: string[] = [];
    const notifications = {
      cancelScheduledNotificationAsync: async (id: string) => {
        cancelled.push(id);
      },
    } as unknown as NotificationsAdapter;

    let rowsSeenByCanceller = -1;
    await wipeAllLocalData(
      db,
      async () => undefined,
      async (d) => {
        rowsSeenByCanceller = (await d.getAllAsync("SELECT id FROM scheduled_reminders")).length;
        return cancelAllMeetingReminders(d, { notifications });
      },
    );

    expect(rowsSeenByCanceller).toBe(2);
    expect(cancelled).toEqual(["notif-1"]);
    expect(await db.getAllAsync("SELECT id FROM scheduled_reminders")).toEqual([]);
  });
});
