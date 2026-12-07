import { createHash } from "crypto";
import catalogGolden from "../../fixtures/mobile-catalog.golden.json";
import manifestGolden from "../../fixtures/mobile-manifest.golden.json";
import vocabGolden from "../../fixtures/search-vocab.golden.json";
import { initDatabase, migrateSchema } from "../../src/data/db";
import { verifyLocalRecordIntegrity } from "../../src/data/downloader";
import { savedCopyCheckLine } from "../../src/data/libraryView";
import { getRecord, MANIFEST_URL, syncReadingRoom } from "../../src/data/roomSync";
import { InMemorySqliteAdapter } from "../helpers/inMemoryDb";

const sha256 = (text: string) => createHash("sha256").update(text, "utf8").digest("hex");
const MLA = "ACLU Automated Police Reports Draft One Policy. American Civil Liberties Union, 1 Nov. 2024.";

function response(body: unknown): Response {
  const text = typeof body === "string" ? body : JSON.stringify(body);
  return { ok: true, status: 200, headers: new Headers(), text: async () => text, json: async () => JSON.parse(text) } as unknown as Response;
}

describe("citations through sync", () => {
  it("stores the styles (masked, known styles only) and reads them back; old feeds read as none", async () => {
    const catalog = JSON.parse(JSON.stringify(catalogGolden));
    catalog.documents[0].citations = { mla: MLA, chicago: "Chicago text 123-45-6789.", apa: "   ", bogus: "x" };
    const text = JSON.stringify(catalog);
    const manifest = { ...manifestGolden, catalog_sha256: sha256(text) };
    const db = new InMemorySqliteAdapter();
    await initDatabase(db);
    await syncReadingRoom(db, {
      fetchImpl: async (input) => {
        const url = String(input);
        if (url === MANIFEST_URL) return response(manifest);
        if (url === "https://glassgovernment.org" + manifest.catalog_url) return response(text);
        if (url === "https://glassgovernment.org" + manifest.vocab_url) return response(vocabGolden);
        throw new Error(`Unexpected URL: ${url}`);
      },
      verifySha256: async (data) => sha256(data),
    });
    const flock = await getRecord(db, "flock-safety-contract");
    expect(flock?.citations).toEqual({ mla: MLA, chicago: "Chicago text ." });
    expect(flock?.citation).toBe("Dane County Sheriff's Office, Flock Safety MSA (2025).");
    const older = await getRecord(db, "madison-surveillance-report-2026");
    expect(older?.citations).toEqual({});
  });
});

describe("database migration", () => {
  const OLD_RECORDS = "CREATE TABLE IF NOT EXISTS records (slug TEXT PRIMARY KEY, title TEXT NOT NULL, citation TEXT NOT NULL DEFAULT '')";

  it("adds citations_json to a database from before this release and keeps its rows", async () => {
    const db = new InMemorySqliteAdapter();
    await db.execAsync(OLD_RECORDS);
    await db.runAsync("INSERT INTO records (slug, title, citation) VALUES (?, ?, ?)", ["old", "Old record", "Old citation."]);
    expect((await db.getAllAsync<{ name: string }>("PRAGMA table_info(records)")).map((c) => c.name)).not.toContain("citations_json");
    await migrateSchema(db);
    expect((await db.getAllAsync<{ name: string }>("PRAGMA table_info(records)")).map((c) => c.name)).toContain("citations_json");
    const row = await db.getFirstAsync<{ citation: string; citations_json?: string | null }>("SELECT * FROM records WHERE slug = ?", ["old"]);
    expect(row?.citation).toBe("Old citation.");
    expect(row?.citations_json ?? null).toBeNull();
  });

  it("is safe to run again, and a new install already has the column", async () => {
    const db = new InMemorySqliteAdapter();
    await initDatabase(db);
    await initDatabase(db);
    const names = (await db.getAllAsync<{ name: string }>("PRAGMA table_info(records)")).map((c) => c.name);
    expect(names.filter((n) => n === "citations_json")).toHaveLength(1);
  });
});

describe("saved copy check line", () => {
  it("names the date when the saved copy was checked on this device", () => {
    expect(savedCopyCheckLine({ download_state: "verified", verified_at: new Date(2026, 11, 4, 12).toISOString() })).toBe(
      "Saved copy: matches the file we received (SHA-256). Checked on this device December 4, 2026.",
    );
  });
  it("says plainly when a record has not been checked on this device yet", () => {
    expect(savedCopyCheckLine({ download_state: "verified", verified_at: null })).toBe("Saved copy: not checked on this device yet.");
    expect(savedCopyCheckLine({ download_state: "none", verified_at: null })).toBe("Saved copy: not checked on this device yet.");
    expect(savedCopyCheckLine({ download_state: "downloading", verified_at: null })).toBe("Saved copy: not checked on this device yet.");
  });
  it("says nothing for a failed saved copy (the failure message stands)", () => {
    expect(savedCopyCheckLine({ download_state: "failed", verified_at: null })).toBeNull();
  });
  it("never uses an em dash", () => {
    expect(savedCopyCheckLine({ download_state: "verified", verified_at: null })).not.toMatch(/—/);
  });
});

describe("Verify now records when it passed", () => {
  it("sets verified_at on a pass and leaves it alone on a mismatch", async () => {
    const db = new InMemorySqliteAdapter();
    await initDatabase(db);
    await db.runAsync(
      "INSERT INTO records (slug, title, download_state, local_pdf_path, local_pdf_sha256, verified_at) VALUES (?, ?, ?, ?, ?, ?)",
      ["a", "A", "verified", "/tmp/a.pdf", "b".repeat(64), null],
    );
    expect((await verifyLocalRecordIntegrity(db, "a", async () => "b".repeat(64))).ok).toBe(true);
    const checked = await getRecord(db, "a");
    expect(checked?.verified_at).toBeTruthy();
    expect(Number.isNaN(new Date(checked!.verified_at!).getTime())).toBe(false);
    expect((await verifyLocalRecordIntegrity(db, "a", async () => "0".repeat(64))).ok).toBe(false);
    expect((await getRecord(db, "a"))?.download_state).toBe("failed");
  });
});
