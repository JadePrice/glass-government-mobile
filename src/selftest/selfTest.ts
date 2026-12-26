/**
 * The self-test: what a tester (or a developer) runs to see whether the app
 * can reach its data and trust what it saved. Every check reads; the only
 * write is the sample download, which goes to a scratch file that is deleted
 * again. Results are pass / warn / fail with a plain sentence each, and the
 * whole run renders as a text report to paste into a bug report.
 */
import { assertAllowedFetchUrl } from "../data/allowlist";
import { parseUpstreamMeetingsIcs } from "../data/legisSync";

/** "info": true and expected, nothing to act on (a feed the site has not published yet). */
export type CheckStatus = "pass" | "info" | "warn" | "fail";

export interface CheckResult {
  id: string;
  label: string;
  status: CheckStatus;
  detail: string;
}

export interface SelfTestDeps {
  fetchImpl: typeof fetch;
  manifestUrl: string;
  meetingsUrl: string;
  jurisdictionsUrl: string;
  meetingsIcsUrl?: string;
  liveUpcomingUrl?: string;
  /** Hex SHA-256 of a string, or null when the device has no way to compute it. */
  sha256Text: (text: string) => Promise<string | null>;
  /** Local records: how many, the catalog checksum last synced, the verified saved files. */
  localCatalog: () => Promise<{
    count: number;
    syncedSha: string | null;
    saved: { slug: string; path: string; sha256: string }[];
  }>;
  hashFile: (uri: string) => Promise<string>;
  scratchUri: () => Promise<string>;
  download: (url: string, dest: string) => Promise<unknown>;
  remove: (uri: string) => Promise<void>;
  pdfViewerAvailable: () => boolean;
  voiceCount: () => Promise<number>;
  /** App Store / privacy metadata check. */
  appStoreCheck?: () => Promise<{
    versionLabel: string | null;
    bundleId: string | null;
    wipeAvailable: boolean;
  }>;
  /** Accessibility runtime & UI configuration check. */
  accessibilityCheck?: () => Promise<{
    screenReaderEnabled: boolean;
    reduceMotionEnabled: boolean;
    textScale: number;
    minTouchTarget: number;
  }>;
  /** How many saved files to re-hash at most (each is read in full). */
  maxSavedToHash?: number;
}

interface Manifest {
  schema_version?: number;
  catalog_url?: string;
  catalog_sha256?: string;
}

interface CatalogDoc {
  slug: string;
  file?: { bytes?: number; sha256?: string; download_url?: string; url?: string; ext?: string } | null;
}

const result = (id: string, label: string, status: CheckStatus, detail: string): CheckResult => ({ id, label, status, detail });

async function getJson(deps: SelfTestDeps, url: string): Promise<{ status: number; body: unknown; text: string }> {
  const res = await deps.fetchImpl(assertAllowedFetchUrl(url).toString(), { cache: "no-store" } as RequestInit);
  let text = "";
  try {
    text = typeof res.text === "function" ? await res.text() : "";
  } catch {
    text = "";
  }
  let body: unknown = null;
  if (text) {
    try {
      body = JSON.parse(text);
    } catch {
      body = null;
    }
  }
  return { status: res.status, body, text };
}

const NETWORK_ERR_RE =
  /UnknownHostException|Unable to resolve host|Network request failed|Failed to fetch|fetch failed|ECONNREFUSED|ENOTFOUND|AbortError|timed out/i;

export function describeUpstreamHttpStatus(subject: string, status: number): string {
  if (status === 530 || status === 502 || status === 504) {
    return `${subject} is temporarily offline (HTTP ${status} — origin server unreachable; cached offline data still works).`;
  }
  return `${subject} answered ${status}.`;
}

export function friendlySelfTestError(error: unknown): string {
  const msg = error instanceof Error ? error.message : String(error);
  if (NETWORK_ERR_RE.test(msg)) {
    return "Could not reach the site. Check your internet connection, or turn off airplane mode.";
  }
  return `Error: ${msg}`;
}

export async function runSelfTest(deps: SelfTestDeps, onResult?: (r: CheckResult) => void): Promise<CheckResult[]> {
  const out: CheckResult[] = [];
  const push = (r: CheckResult) => {
    out.push(r);
    onResult?.(r);
  };
  const guard = async (id: string, label: string, fn: () => Promise<CheckResult>) => {
    try {
      push(await fn());
    } catch (e) {
      push(result(id, label, "fail", friendlySelfTestError(e)));
    }
  };

  // 1-2. Records feed and its catalog.
  let manifest: Manifest | null = null;
  let serverOffline = false;
  let catalogDocs: CatalogDoc[] = [];
  await guard("manifest", "Records feed", async () => {
    const r = await getJson(deps, deps.manifestUrl);
    if (r.status !== 200) {
      if (r.status === 530 || r.status === 502 || r.status === 504) {
        serverOffline = true;
      }
      return result(
        "manifest",
        "Records feed",
        "fail",
        r.status === 530 || r.status === 502 || r.status === 504
          ? describeUpstreamHttpStatus("Records feed", r.status)
          : `The site answered ${r.status}. Library can't update.`,
      );
    }
    manifest = r.body as Manifest;
    if (!manifest || manifest.schema_version !== 1 || !manifest.catalog_url) {
      return result("manifest", "Records feed", "fail", "The feed answered, but not in the format this app reads (schema 1).");
    }
    return result("manifest", "Records feed", "pass", "Reachable, schema 1.");
  });

  await guard("catalog", "Catalog checksum", async () => {
    const m = manifest as Manifest | null;
    if (!m?.catalog_url) {
      return result(
        "catalog",
        "Catalog checksum",
        serverOffline ? "info" : "fail",
        serverOffline ? "Skipped: server is offline; cached records still work." : "Skipped: no records feed.",
      );
    }
    const r = await getJson(deps, m.catalog_url);
    if (r.status !== 200) return result("catalog", "Catalog checksum", "fail", describeUpstreamHttpStatus("The catalog", r.status));
    catalogDocs = ((r.body as { documents?: CatalogDoc[] })?.documents ?? []).filter(Boolean);
    const sha = await deps.sha256Text(r.text);
    if (sha === null) {
      return result("catalog", "Catalog checksum", "fail", `${catalogDocs.length} records, but this device could not compute SHA-256, so Library will refuse to update.`);
    }
    const want = (m.catalog_sha256 ?? "").trim().toLowerCase();
    if (!want) return result("catalog", "Catalog checksum", "warn", `${catalogDocs.length} records. The feed gives no checksum.`);
    return sha === want
      ? result("catalog", "Catalog checksum", "pass", `${catalogDocs.length} records; SHA-256 matches.`)
      : result("catalog", "Catalog checksum", "fail", `SHA-256 differs from the feed (got ${sha.slice(0, 12)}, feed says ${want.slice(0, 12)}).`);
  });

  // 3-4. Meetings feeds: missing static JSON is expected until published;
  // also check the active calendar (.ics) feed and live Legistar API.
  for (const [id, label, url] of [
    ["meetings", "Meetings feed", deps.meetingsUrl],
    ["jurisdictions", "Places feed", deps.jurisdictionsUrl],
  ] as const) {
    await guard(id, label, async () => {
      const r = await getJson(deps, url);
      if (r.status === 200 && r.body) return result(id, label, "pass", "Reachable.");
      if (r.status === 404) return result(id, label, "info", "Not published yet; agenda items are not available offline.");
      return result(id, label, "fail", describeUpstreamHttpStatus("The site", r.status));
    });
  }

  const icsUrl = deps.meetingsIcsUrl ?? "https://glassgovernment.org/feeds/madison-dane-meetings.ics";
  await guard("meetings_ics", "Meetings calendar feed", async () => {
    const res = await deps.fetchImpl(assertAllowedFetchUrl(icsUrl).toString(), { cache: "no-store" } as RequestInit);
    if (res.status !== 200) {
      return result("meetings_ics", "Meetings calendar feed", "fail", describeUpstreamHttpStatus("The calendar feed", res.status));
    }
    const text = typeof res.text === "function" ? await res.text() : "";
    const parsed = parseUpstreamMeetingsIcs(text);
    return parsed.length > 0
      ? result(
          "meetings_ics",
          "Meetings calendar feed",
          "pass",
          `Reachable; ${parsed.length} upcoming meeting${parsed.length === 1 ? "" : "s"} in feed.`,
        )
      : result("meetings_ics", "Meetings calendar feed", "warn", "Reachable, but no upcoming meetings found in feed.");
  });

  const liveUrl =
    deps.liveUpcomingUrl ?? "https://legis.glassgovernment.org/legiskit/api/upcoming?jurisdiction=madison&registration=0";
  await guard("meetings_live", "Live Legistar API", async () => {
    const r = await getJson(deps, liveUrl);
    if (r.status === 200 && r.body && typeof r.body === "object") {
      const obj = r.body as { meetings?: unknown[]; scheduled?: unknown[]; source?: { mode?: string } };
      const count =
        (Array.isArray(obj.meetings) ? obj.meetings.length : 0) +
        (Array.isArray(obj.scheduled) ? obj.scheduled.length : 0);
      if (obj.source?.mode === "fallback" || obj.source?.mode === "stale") {
        return result(
          "meetings_live",
          "Live Legistar API",
          "warn",
          `Legistar is not answering; the lookup listed ${count} upcoming Madison meeting${count === 1 ? "" : "s"} from saved or other official sources.`,
        );
      }
      return result(
        "meetings_live",
        "Live Legistar API",
        "pass",
        `Reachable; ${count} live upcoming Madison meeting${count === 1 ? "" : "s"}.`,
      );
    }
    if (r.status === 503 && r.body && typeof r.body === "object") {
      const errObj = (r.body as { error?: { kind?: string; message?: string } }).error;
      if (errObj?.kind === "held") {
        return result(
          "meetings_live",
          "Live Legistar API",
          "warn",
          `Paused by upstream guard: ${errObj.message || "records service is refusing requests."}`,
        );
      }
    }
    return result("meetings_live", "Live Legistar API", "fail", describeUpstreamHttpStatus("Live Legistar API", r.status));
  });

  // 5. What is on this device.
  let local: Awaited<ReturnType<SelfTestDeps["localCatalog"]>> | null = null;
  await guard("local", "Records on this device", async () => {
    local = await deps.localCatalog();
    if (local.count === 0) return result("local", "Records on this device", "warn", "None yet. Open Library to download the catalog.");
    const live = ((manifest as Manifest | null)?.catalog_sha256 ?? "").trim().toLowerCase();
    if (live && local.syncedSha && local.syncedSha !== live) {
      return result("local", "Records on this device", "warn", `${local.count} records, older than the site. Pull down on Library to update.`);
    }
    return result("local", "Records on this device", "pass", `${local.count} records, up to date.`);
  });

  // 6. Saved files still match their checksums.
  await guard("saved", "Saved files", async () => {
    const saved = (local as typeof local)?.saved ?? [];
    if (saved.length === 0) return result("saved", "Saved files", "pass", "No files saved yet.");
    const cap = deps.maxSavedToHash ?? 20;
    const bad: string[] = [];
    for (const f of saved.slice(0, cap)) {
      const got = (await deps.hashFile(f.path)).trim().toLowerCase();
      if (got !== f.sha256.trim().toLowerCase()) bad.push(f.slug);
    }
    const checked = Math.min(cap, saved.length);
    const more = saved.length > cap ? ` (checked the first ${cap} of ${saved.length})` : "";
    return bad.length === 0
      ? result(
          "saved",
          "Saved files",
          "pass",
          `${checked === 1 ? "1 file matches its SHA-256" : `${checked} files match their SHA-256`}${more}.`,
        )
      : result("saved", "Saved files", "fail", `${bad.length} file(s) changed on disk: ${bad.join(", ")}. Delete and save them again.`);
  });

  // 7. One real download, checked and thrown away.
  await guard("download", "Sample download", async () => {
    const candidates = catalogDocs
      .filter((d) => d.file?.sha256 && (d.file.download_url || d.file.url) && typeof d.file.bytes === "number")
      .sort((a, b) => (a.file!.bytes ?? 0) - (b.file!.bytes ?? 0));
    const doc = candidates[0];
    if (!doc) return result("download", "Sample download", "warn", "Skipped: no catalog to pick a file from.");
    const url = assertAllowedFetchUrl(doc.file!.download_url || doc.file!.url!).toString();
    const dest = await deps.scratchUri();
    try {
      await deps.download(url, dest);
      const got = (await deps.hashFile(dest)).trim().toLowerCase();
      const kb = Math.max(1, Math.round((doc.file!.bytes ?? 0) / 1024));
      return got === doc.file!.sha256!.trim().toLowerCase()
        ? result("download", "Sample download", "pass", `Downloaded ${doc.slug} (${kb} KB); SHA-256 matches.`)
        : result("download", "Sample download", "fail", `Downloaded ${doc.slug}, but its SHA-256 does not match the catalog.`);
    } finally {
      await deps.remove(dest).catch(() => undefined);
    }
  });

  // 8-9. Built-in pieces.
  await guard("pdf", "PDF viewer", async () =>
    deps.pdfViewerAvailable()
      ? result("pdf", "PDF viewer", "pass", "Included in this build.")
      : result("pdf", "PDF viewer", "fail", "Missing from this build: saved PDFs can't be shown."),
  );
  await guard("voices", "Listen voices", async () => {
    const n = await deps.voiceCount();
    return n > 0
      ? result("voices", "Listen voices", "pass", `${n} voice${n === 1 ? "" : "s"} available.`)
      : result("voices", "Listen voices", "warn", "No voices reported. Listen may not work; check the device's text-to-speech or Spoken Content settings.");
  });

  // 10. App Store & zero-tracking network allowlist.
  await guard("allowlist", "Network allowlist", async () => {
    const allows = (u: string) => {
      try {
        assertAllowedFetchUrl(u);
        return true;
      } catch {
        return false;
      }
    };
    const allowsGG = allows("https://glassgovernment.org/library/mobile/manifest.v1.json");
    const allowsLegis = allows("https://legis.glassgovernment.org/legiskit/api/upcoming?jurisdiction=madison");
    const blocksThirdParty = !allows("https://example.com/analytics");
    const blocksHttp = !allows("http://glassgovernment.org/library/mobile/manifest.v1.json");
    return allowsGG && allowsLegis && blocksThirdParty && blocksHttp
      ? result(
          "allowlist",
          "Network allowlist",
          "pass",
          "Outbound requests restricted to glassgovernment.org and legis.glassgovernment.org (HTTPS only).",
        )
      : result("allowlist", "Network allowlist", "fail", "Allowlist check failed to enforce HTTPS-only Glass Government origins.");
  });

  if (deps.appStoreCheck) {
    await guard("app_store", "App Store readiness", async () => {
      const info = await deps.appStoreCheck!();
      if (!info.versionLabel || !info.bundleId) {
        return result("app_store", "App Store readiness", "warn", "Version or bundle identifier is missing from app config.");
      }
      if (!info.wipeAvailable) {
        return result("app_store", "App Store readiness", "fail", "Local data wipe function is unavailable.");
      }
      return result(
        "app_store",
        "App Store readiness",
        "pass",
        `Version ${info.versionLabel}, bundle ${info.bundleId}; local data wipe and zero-tracking posture active.`,
      );
    });
  }

  if (deps.accessibilityCheck) {
    await guard("accessibility", "Accessibility", async () => {
      const a11y = await deps.accessibilityCheck!();
      const pct = Math.round(a11y.textScale * 100);
      if (a11y.minTouchTarget < 44) {
        return result(
          "accessibility",
          "Accessibility",
          "fail",
          `Minimum touch target is ${a11y.minTouchTarget}pt (below 44pt store requirement).`,
        );
      }
      return result(
        "accessibility",
        "Accessibility",
        "pass",
        `Text scale ${pct}%, ${a11y.minTouchTarget}pt min touch targets; screen reader ${a11y.screenReaderEnabled ? "on" : "off"}, reduce motion ${a11y.reduceMotionEnabled ? "on" : "off"}.`,
      );
    });
  }

  return out;
}

export function formatReport(results: CheckResult[], meta: { appVersion?: string; when?: Date } = {}): string {
  const mark = { pass: "PASS", info: "INFO", warn: "WARN", fail: "FAIL" } as const;
  const head = [
    "Glass Government self-test",
    meta.appVersion ? `App ${meta.appVersion}` : null,
    (meta.when ?? new Date()).toISOString(),
  ].filter(Boolean);
  const counts = (["pass", "info", "warn", "fail"] as const).map((s) => `${results.filter((r) => r.status === s).length} ${s}`).join(", ");
  return [...head, counts, "", ...results.map((r) => `${mark[r.status]}  ${r.label}: ${r.detail}`)].join("\n");
}
