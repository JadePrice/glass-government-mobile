/**
 * defaultFileStore against a fake expo-file-system that behaves like SDK 58:
 * File.copy() is asynchronous and Directory.delete() can throw.
 */
const disk = new Set<string>();
const failDelete = new Set<string>();

function norm(parts: unknown[]): string {
  return parts
    .map((p) => (typeof p === "string" ? p : (p as { uri: string }).uri))
    .join("/")
    .replace(/\/+/g, "/");
}

class FakeFile {
  uri: string;
  name: string;
  constructor(...parts: unknown[]) {
    this.uri = norm(parts);
    this.name = this.uri.split("/").pop() ?? "";
  }
  get exists() {
    return disk.has(this.uri);
  }
  delete() {
    disk.delete(this.uri);
  }
  copy(dest: FakeFile): Promise<void> {
    const src = this.uri;
    return new Promise((resolve) =>
      setTimeout(() => {
        if (disk.has(src)) disk.add(dest.uri);
        resolve();
      }, 5),
    );
  }
}

class FakeDirectory {
  uri: string;
  constructor(...parts: unknown[]) {
    this.uri = norm(parts);
  }
  get exists() {
    return disk.has(this.uri);
  }
  create() {
    disk.add(this.uri);
  }
  delete() {
    if (failDelete.has(this.uri)) throw new Error(`cannot delete ${this.uri}`);
    for (const p of Array.from(disk)) {
      if (p === this.uri || p.startsWith(`${this.uri}/`)) disk.delete(p);
    }
  }
  list() {
    return Array.from(disk)
      .filter((p) => p.startsWith(`${this.uri}/`) && !p.slice(this.uri.length + 1).includes("/"))
      .map((p) => new FakeFile(p));
  }
}

const Paths = {
  document: new FakeDirectory("/doc"),
  cache: new FakeDirectory("/cache"),
};

jest.mock("expo-file-system", () => ({ File: FakeFile, Directory: FakeDirectory, Paths }), {
  virtual: true,
});

import { defaultFileStore } from "../../src/data/files";

describe("defaultFileStore", () => {
  beforeEach(() => {
    disk.clear();
    failDelete.clear();
    disk.add("/doc");
    disk.add("/cache");
  });

  it("copyFile resolves only after the copy has written the destination", async () => {
    disk.add("/cache/gg-preview");
    disk.add("/cache/gg-preview/rec.pdf");
    const out = await defaultFileStore.copyFile!("/cache/gg-preview/rec.pdf", "/doc/gg-records/rec.pdf");
    expect(out).toBe("/doc/gg-records/rec.pdf");
    expect(disk.has("/doc/gg-records/rec.pdf")).toBe(true);
  });

  it("removeAll clears the preview cache even when the records folder will not delete", async () => {
    disk.add("/doc/gg-records");
    disk.add("/doc/gg-records/rec.pdf");
    disk.add("/cache/gg-preview");
    disk.add("/cache/gg-preview/rec.pdf");
    failDelete.add("/doc/gg-records");

    await expect(defaultFileStore.removeAll()).resolves.toBeUndefined();
    expect(disk.has("/cache/gg-preview")).toBe(false);
    expect(disk.has("/cache/gg-preview/rec.pdf")).toBe(false);
  });

  it("removeAll deletes PDFs attached to a records request", async () => {
    disk.add("/cache/DocumentPicker");
    disk.add("/cache/DocumentPicker/response.pdf");

    await defaultFileStore.removeAll();
    expect(disk.has("/cache/DocumentPicker/response.pdf")).toBe(false);
  });
});
