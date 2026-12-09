import { createHash } from "crypto";
import { formatReport, runSelfTest, type SelfTestDeps } from "../../src/selftest/selfTest";

const sha = (s: string) => createHash("sha256").update(s).digest("hex");
const catalog = JSON.stringify({
  schema_version: 1,
  documents: [
    { slug: "big", file: { bytes: 900, sha256: "b".repeat(64), download_url: "https://glassgovernment.org/library/big/file/?download=1" } },
    { slug: "small", file: { bytes: 100, sha256: "a".repeat(64), download_url: "https://glassgovernment.org/library/small/file/?download=1" } },
    { slug: "text-only", file: null },
  ],
});

function deps(over: Partial<SelfTestDeps> = {}): SelfTestDeps & { downloads: string[]; removed: string[] } {
  const downloads: string[] = [];
  const removed: string[] = [];
  const bodies: Record<string, { status: number; text: string }> = {
    "https://glassgovernment.org/library/mobile/manifest.v1.json": {
      status: 200,
      text: JSON.stringify({ schema_version: 1, catalog_url: "/library/mobile/catalog.x.json", catalog_sha256: sha(catalog) }),
    },
    "https://glassgovernment.org/library/mobile/catalog.x.json": { status: 200, text: catalog },
    "https://glassgovernment.org/feeds/data/m.json": { status: 404, text: "" },
    "https://glassgovernment.org/feeds/data/j.json": { status: 200, text: "{}" },
  };
  return {
    downloads,
    removed,
    fetchImpl: (async (url: string) => {
      const b = bodies[String(url)] ?? { status: 500, text: "" };
      return { ok: b.status === 200, status: b.status, text: async () => b.text } as Response;
    }) as unknown as typeof fetch,
    manifestUrl: "https://glassgovernment.org/library/mobile/manifest.v1.json",
    meetingsUrl: "https://glassgovernment.org/feeds/data/m.json",
    jurisdictionsUrl: "https://glassgovernment.org/feeds/data/j.json",
    sha256Text: async (t) => sha(t),
    localCatalog: async () => ({ count: 3, syncedSha: sha(catalog), saved: [{ slug: "s1", path: "file:///r/s1.pdf", sha256: "c".repeat(64) }] }),
    hashFile: async (uri) => (uri.endsWith("s1.pdf") ? "c".repeat(64) : "a".repeat(64)),
    scratchUri: async () => "file:///r/selftest-download.tmp",
    download: async (url) => {
      downloads.push(url);
    },
    remove: async (uri) => {
      removed.push(uri);
    },
    pdfViewerAvailable: () => true,
    voiceCount: async () => 4,
    ...over,
  };
}

describe("runSelfTest", () => {
  it("passes a healthy setup, notes the unpublished meetings feed, and cleans up the sample", async () => {
    const d = deps();
    const seen: string[] = [];
    const results = await runSelfTest(d, (r) => seen.push(r.id));
    const by = Object.fromEntries(results.map((r) => [r.id, r]));
    expect(seen).toEqual(["manifest", "catalog", "meetings", "jurisdictions", "local", "saved", "download", "pdf", "voices"]);
    expect(by.manifest.status).toBe("pass");
    expect(by.catalog.status).toBe("pass");
    expect(by.meetings.status).toBe("info");
    expect(by.jurisdictions.status).toBe("pass");
    expect(by.local.status).toBe("pass");
    expect(by.saved.status).toBe("pass");
    expect(by.download.status).toBe("pass");
    // The smallest file is the sample, and the scratch copy is deleted.
    expect(d.downloads).toEqual(["https://glassgovernment.org/library/small/file/?download=1"]);
    expect(d.removed).toEqual(["file:///r/selftest-download.tmp"]);
  });

  it("fails a catalog whose checksum differs and a saved file that changed", async () => {
    const d = deps({
      sha256Text: async () => "f".repeat(64),
      hashFile: async () => "0".repeat(64),
    });
    const by = Object.fromEntries((await runSelfTest(d)).map((r) => [r.id, r]));
    expect(by.catalog.status).toBe("fail");
    expect(by.saved.status).toBe("fail");
    expect(by.saved.detail).toContain("s1");
    expect(by.download.status).toBe("fail");
    expect(d.removed).toHaveLength(1);
  });

  it("says when the device can't hash text, and when local records are behind", async () => {
    const d = deps({ sha256Text: async () => null, localCatalog: async () => ({ count: 2, syncedSha: "old", saved: [] }) });
    const by = Object.fromEntries((await runSelfTest(d)).map((r) => [r.id, r]));
    expect(by.catalog.status).toBe("fail");
    expect(by.catalog.detail).toContain("could not compute SHA-256");
    expect(by.catalog.detail).toContain("refuse to update");
    expect(by.local.status).toBe("warn");
  });

  it("turns a thrown error into a failed check and keeps going", async () => {
    const d = deps({ voiceCount: async () => { throw new Error("no tts"); } });
    const results = await runSelfTest(d);
    expect(results.find((r) => r.id === "voices")).toMatchObject({ status: "fail", detail: "Error: no tts" });
    expect(results).toHaveLength(9);
  });

  it("maps Android/network fetch exceptions to plain words and uses singular Saved files grammar", async () => {
    const d = deps({
      fetchImpl: (async () => {
        throw new Error('fetch failed: java.net.UnknownHostException: Unable to resolve host "glassgovernment.org"');
      }) as unknown as typeof fetch,
    });
    const by = Object.fromEntries((await runSelfTest(d)).map((r) => [r.id, r]));
    expect(by.manifest.status).toBe("fail");
    expect(by.manifest.detail).toBe("Could not reach the site. Check your internet connection, or turn off airplane mode.");
    expect(by.manifest.detail).not.toContain("UnknownHostException");
    expect(by.saved.status).toBe("pass");
    expect(by.saved.detail).toBe("1 file matches its SHA-256.");
  });
});

describe("formatReport", () => {
  it("is plain text with counts and one line per check", () => {
    const text = formatReport(
      [
        { id: "a", label: "Records feed", status: "pass", detail: "ok" },
        { id: "b", label: "Meetings feed", status: "warn", detail: "not yet" },
      ],
      { appVersion: "1.0.0", when: new Date("2026-12-05T00:00:00Z") },
    );
    expect(text).toBe(
      "Glass Government self-test\nApp 1.0.0\n2026-12-05T00:00:00.000Z\n1 pass, 0 info, 1 warn, 0 fail\n\nPASS  Records feed: ok\nWARN  Meetings feed: not yet",
    );
  });
});
