import type { SqliteAdapter } from "./db";

export async function loadMeetingNote(
  db: SqliteAdapter,
  jurisdiction: string,
  eventId: string,
): Promise<string> {
  try {
    const row = await db.getFirstAsync<{ note: string }>(
      "SELECT note FROM meeting_notes WHERE jurisdiction = ? AND event_id = ?",
      [jurisdiction, String(eventId)],
    );
    return row?.note ?? "";
  } catch {
    return "";
  }
}

export async function saveMeetingNote(
  db: SqliteAdapter,
  jurisdiction: string,
  eventId: string,
  note: string,
): Promise<void> {
  const now = new Date().toISOString();
  await db.runAsync(
    `INSERT INTO meeting_notes (jurisdiction, event_id, note, updated_at)
     VALUES (?, ?, ?, ?)
     ON CONFLICT(jurisdiction, event_id) DO UPDATE SET note = excluded.note, updated_at = excluded.updated_at`,
    [jurisdiction, String(eventId), note, now],
  );
}
