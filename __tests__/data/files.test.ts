import type { SqliteAdapter } from "../../src/data/db";
import {
  findOrphans,
  recordFileUri,
  removeOrphanFiles,
  safeExt,
  safeName,
  startupFileCleanup,
  type FileStore,
} from "../../src/data/files";

function fakeStore(listed: string[]): FileStore & { removed: string[] } {
  const removed: string[] = [];
  return {
    removed,
    recordsDir: async () => "file:///docs/gg-records/",
    download: async (_url, dest) => dest,
    hash: async () => "0".repeat(64),
    remove: async (uri) => {
      removed.push(uri);
    },
    listRecords: async () => listed,
    removeAll: async () => undefined,
  };
}

function fakeDb(verifiedPaths: Array<string | null>): SqliteAdapter & { sql: string[] } {
  const sql: string[] = [];
  return {
    sql,
    execAsync: async () => undefined,
    runAsync: async (q: string) => {
      sql.push(q.replace(/\s+/g, " ").trim());
      return { changes: 0, lastInsertRowId: 0 } as never;
    },
    getAllAsync: async <T,>(q: string) => {
      sql.push(q.replace(/\s+/g, " ").trim());
      return verifiedPaths.map((p) => ({ local_pdf_path: p })) as T[];
    },
    getFirstAsync: async () => null,
    withTransactionAsync: async <T,>(fn: () => Promise<T>) => fn(),
  } as SqliteAdapter & { sql: string[] };
}

describe("file names", () => {
  it("names a saved file by the record's extension", () => {
    expect(recordFileUri("file:///docs/gg-records/", "flock-contract", "pdf")).toBe(
      "file:///docs/gg-records/flock-contract.pdf",
    );
    expect(recordFileUri("file:///docs/gg-records", "budget-2026", ".XLSX")).toBe(
      "file:///docs/gg-records/budget-2026.xlsx",
    );
  });

  it("never lets a slug or extension escape the folder", () => {
    expect(safeName("../../etc/passwd")).toBe("__.._etc_passwd");
    expect(safeName("../../etc/passwd")).not.toContain("/");
    expect(safeName("")).toBe("_");
    expect(safeExt("pdf/../x")).toBe("bin");
    expect(safeExt(null)).toBe("bin");
    expect(safeExt("averyveryverylongext")).toBe("bin");
    expect(recordFileUri("file:///d/", "a/b", "p df")).toBe("file:///d/a_b.bin");
  });
});

describe("orphan files", () => {
  it("finds files no verified record points to", () => {
    expect(
      findOrphans(
        ["file:///d/b.pdf", "file:///d/a.pdf", "file:///d/c.xlsx"],
        ["file:///d/a.pdf", null, undefined],
      ),
    ).toEqual(["file:///d/b.pdf", "file:///d/c.xlsx"]);
  });

  it("deletes orphans and keeps verified files", async () => {
    const store = fakeStore(["file:///d/keep.pdf", "file:///d/stale.pdf"]);
    const db = fakeDb(["file:///d/keep.pdf"]);
    await expect(removeOrphanFiles(db, store)).resolves.toEqual(["file:///d/stale.pdf"]);
    expect(store.removed).toEqual(["file:///d/stale.pdf"]);
    expect(db.sql[0]).toContain("download_state = 'verified'");
  });

  it("keeps a saved file whose folder moved, and points the record at it", async () => {
    const store = fakeStore(["file:///new-app-folder/gg-records/keep.pdf"]);
    const db = fakeDb(["file:///old-app-folder/gg-records/keep.pdf"]);
    await expect(removeOrphanFiles(db, store)).resolves.toEqual([]);
    expect(store.removed).toEqual([]);
    expect(db.sql).toContain("UPDATE records SET local_pdf_path = ? WHERE local_pdf_path = ?");
  });

  it("does nothing when the folder can't be listed", async () => {
    const store = fakeStore([]);
    store.listRecords = async () => {
      throw new Error("no folder");
    };
    await expect(removeOrphanFiles(fakeDb([]), store)).resolves.toEqual([]);
    expect(store.removed).toEqual([]);
  });

  it("at startup marks interrupted downloads failed before cleaning up", async () => {
    const store = fakeStore(["file:///d/half-written.pdf"]);
    const db = fakeDb([]);
    await expect(startupFileCleanup(db, store)).resolves.toEqual(["file:///d/half-written.pdf"]);
    expect(db.sql[0]).toMatch(/^UPDATE records SET download_state = 'failed'.*WHERE download_state = 'downloading'$/);
    expect(db.sql[1]).toMatch(/^SELECT local_pdf_path FROM records/);
  });
});
