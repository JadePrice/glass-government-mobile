import { clearViewerCache, isViewerCacheFile, resolveViewerSource } from "../../src/reader/viewerSource";

const pdf = { ext: "pdf", mime: "application/pdf" };

describe("resolveViewerSource", () => {
  it("opens only a verified local file", () => {
    expect(
      resolveViewerSource({ file: pdf, download_state: "verified", local_pdf_path: "file:///docs/gg-records/a.pdf" }),
    ).toEqual({ kind: "pdf", uri: "file:///docs/gg-records/a.pdf" });
  });

  it("never hands the viewer a remote URL", () => {
    for (const state of [null, "", "downloading", "failed", "mismatch"]) {
      expect(resolveViewerSource({ file: pdf, download_state: state, local_pdf_path: null })).toEqual({ kind: "needs-save" });
    }
    // Even a verified row whose path is not a local file.
    expect(
      resolveViewerSource({ file: pdf, download_state: "verified", local_pdf_path: "https://glassgovernment.org/x.pdf" }),
    ).toEqual({ kind: "needs-save" });
  });

  it("does not send other file types to the PDF viewer", () => {
    expect(
      resolveViewerSource({ file: { ext: "xlsx", mime: "application/vnd.ms-excel" }, download_state: "verified", local_pdf_path: "file:///x" }),
    ).toEqual({ kind: "unsupported", ext: "xlsx" });
    expect(resolveViewerSource({ file: { ext: ".PNG", mime: "image/png" }, download_state: null, local_pdf_path: null })).toEqual({
      kind: "unsupported",
      ext: "png",
    });
  });

  it("treats a pdf mime with an odd extension as a PDF", () => {
    expect(
      resolveViewerSource({ file: { ext: "", mime: "application/pdf; charset=binary" }, download_state: "verified", local_pdf_path: "file:///a" }),
    ).toEqual({ kind: "pdf", uri: "file:///a" });
  });

  it("opens a verified temporary preview file when not saved offline, while still refusing remote URLs", () => {
    expect(
      resolveViewerSource(
        { file: pdf, download_state: "none", local_pdf_path: null },
        "file:///cache/gg-preview/a.pdf",
      ),
    ).toEqual({ kind: "pdf", uri: "file:///cache/gg-preview/a.pdf", isPreview: true });
    expect(
      resolveViewerSource(
        { file: pdf, download_state: "none", local_pdf_path: null },
        "https://glassgovernment.org/a.pdf",
      ),
    ).toEqual({ kind: "needs-save" });
  });

  it("reports text-only records", () => {
    expect(resolveViewerSource({ file: null, download_state: null, local_pdf_path: null })).toEqual({ kind: "no-file" });
  });
});

describe("clearViewerCache", () => {
  it("removes only react-native-pdf cache copies", async () => {
    const deleted: string[] = [];
    const removed = await clearViewerCache({
      cacheDirectory: "file:///cache/",
      readDirectoryAsync: async () => [
        "0123456789abcdef0123456789abcdef01234567.pdf",
        "glass-government-dossiers.json",
        "ffffffffffffffffffffffffffffffffffffffff.PDF",
        "notes.pdf",
        "0123456789abcdef0123456789abcdef0123456.pdf",
      ],
      deleteAsync: async (uri) => {
        deleted.push(uri);
      },
    });
    expect(removed).toBe(2);
    expect(deleted).toEqual([
      "file:///cache/0123456789abcdef0123456789abcdef01234567.pdf",
      "file:///cache/ffffffffffffffffffffffffffffffffffffffff.PDF",
    ]);
    expect(isViewerCacheFile("notes.pdf")).toBe(false);
  });

  it("is a no-op without a cache directory or when listing fails", async () => {
    const fs = {
      readDirectoryAsync: async () => {
        throw new Error("no dir");
      },
      deleteAsync: async () => undefined,
    };
    await expect(clearViewerCache({ ...fs, cacheDirectory: null })).resolves.toBe(0);
    await expect(clearViewerCache({ ...fs, cacheDirectory: "file:///cache/" })).resolves.toBe(0);
  });
});
