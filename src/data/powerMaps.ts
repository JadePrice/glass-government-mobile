import { maskSensitive } from "../search/fts";
import type {
  MobileManifest,
  PowerMap,
  PowerMapEdge,
  PowerMapsFeed,
} from "../types/contracts";
import { assertAllowedFetchUrl } from "./allowlist";
import type { SqliteAdapter } from "./db";
import { sha256Text } from "./textHash";

/**
 * Power maps published by the site (plan 2026-12-07-gg-mobile-power-maps).
 *
 * The feed is built by powermapkit and holds only maps live on the site,
 * with verified, quoted evidence. The app trusts nothing it cannot check:
 * the file must match the manifest's SHA-256, and a manifest without a
 * power-maps pointer means the site shows none, so the stored copy is
 * cleared (an unpublished map leaves the app too).
 */

export const POWER_MAPS_SHA_KEY = "power_maps_sha256";

export interface SyncPowerMapsOptions {
  fetchImpl?: typeof fetch;
  verifySha256?: (data: string) => Promise<string | null>;
  now?: () => string;
}

export interface SyncPowerMapsResult {
  updated: boolean;
  count: number;
}

interface PowerMapRow {
  slug: string;
  title: string;
  position: number;
  body_json: string;
}

const STATUSES = new Set(["active", "inactive", "disputed"]);

async function setMeta(db: SqliteAdapter, value: string, nowIso: string) {
  await db.runAsync(
    `INSERT INTO sync_meta (key, value, updated_at)
     VALUES (?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
    [POWER_MAPS_SHA_KEY, value, nowIso],
  );
}

function mask(text: unknown): string {
  return maskSensitive(typeof text === "string" ? text : "");
}

/** Keep only well-formed maps and connections; mask text again on the device. */
export function cleanFeed(raw: unknown): PowerMap[] {
  const feed = raw as Partial<PowerMapsFeed> | null;
  if (!feed || feed.schema_version !== 1 || !Array.isArray(feed.maps)) {
    throw new Error("Invalid power maps payload.");
  }
  const out: PowerMap[] = [];
  for (const m of feed.maps) {
    if (!m || typeof m.slug !== "string" || !m.slug || !Array.isArray(m.edges)) continue;
    const actors = (Array.isArray(m.actors) ? m.actors : [])
      .filter((a) => a && typeof a.id === "string" && typeof a.name === "string")
      .map((a) => ({
        id: a.id,
        name: mask(a.name),
        actor_type: a.actor_type ?? "",
        role: mask(a.role),
        description: mask(a.description),
        ...(a.room_entity ? { room_entity: a.room_entity } : {}),
      }));
    const ids = new Set(actors.map((a) => a.id));
    const edges: PowerMapEdge[] = m.edges
      .filter(
        (e) =>
          e &&
          ids.has(e.from) &&
          ids.has(e.to) &&
          STATUSES.has(e.status) &&
          Array.isArray(e.evidence) &&
          e.evidence.length > 0,
      )
      .map((e) => ({
        from: e.from,
        to: e.to,
        relation: e.relation ?? "",
        label: mask(e.label),
        status: e.status,
        evidence: e.evidence
          .filter((ev) => ev && (ev.quote || ev.claim))
          .map((ev) => ({
            citation: mask(ev.citation),
            url: typeof ev.url === "string" ? ev.url : "",
            locator: mask(ev.locator),
            quote: mask(ev.quote),
            claim: mask(ev.claim),
            verified_at: typeof ev.verified_at === "string" ? ev.verified_at : "",
            ...(ev.room_slug ? { room_slug: String(ev.room_slug) } : {}),
          })),
      }))
      .filter((e) => e.evidence.length > 0);
    if (edges.length === 0) continue;
    const linked = new Set(edges.flatMap((e) => [e.from, e.to]));
    out.push({
      slug: m.slug,
      title: mask(m.title) || m.slug,
      description: mask(m.description),
      web_url: typeof m.web_url === "string" ? m.web_url : "",
      actors: actors.filter((a) => linked.has(a.id)),
      edges,
      open_questions: (Array.isArray(m.open_questions) ? m.open_questions : [])
        .filter((q) => q && typeof q.question === "string" && q.question.trim())
        .map((q) => ({ question: mask(q.question), status: q.status ?? "open" })),
    });
  }
  return out;
}

async function replaceAll(db: SqliteAdapter, maps: PowerMap[]) {
  await db.runAsync("DELETE FROM power_maps");
  for (let i = 0; i < maps.length; i++) {
    const m = maps[i];
    await db.runAsync(
      "INSERT INTO power_maps (slug, title, position, body_json) VALUES (?, ?, ?, ?)",
      [m.slug, m.title, i, JSON.stringify(m)],
    );
  }
}

/** Bring the stored power maps in line with the manifest. */
export async function syncPowerMaps(
  db: SqliteAdapter,
  manifest: MobileManifest,
  opts?: SyncPowerMapsOptions,
): Promise<SyncPowerMapsResult> {
  const nowIso = (opts?.now ?? (() => new Date().toISOString()))();
  const stored = await db.getFirstAsync<{ value: string }>(
    "SELECT value FROM sync_meta WHERE key = ?",
    [POWER_MAPS_SHA_KEY],
  );
  const want = (manifest.power_maps_sha256 ?? "").trim().toLowerCase();

  if (!manifest.power_maps_url || !want) {
    // The site publishes none: nothing may outlive it here.
    const had = await db.getFirstAsync<{ cnt: number }>(
      "SELECT COUNT(*) AS cnt FROM power_maps",
    );
    if (Number(had?.cnt ?? 0) > 0 || stored?.value) {
      await db.withTransactionAsync(async () => {
        await db.runAsync("DELETE FROM power_maps");
        await db.runAsync("DELETE FROM sync_meta WHERE key = ?", [POWER_MAPS_SHA_KEY]);
      });
      return { updated: true, count: 0 };
    }
    return { updated: false, count: 0 };
  }

  if (stored?.value === want) {
    const cnt = await db.getFirstAsync<{ cnt: number }>(
      "SELECT COUNT(*) AS cnt FROM power_maps",
    );
    return { updated: false, count: Number(cnt?.cnt ?? 0) };
  }

  const url = assertAllowedFetchUrl(manifest.power_maps_url);
  const res = await (opts?.fetchImpl ?? fetch)(url.toString());
  if (!res.ok) throw new Error(`Failed to fetch power maps (${res.status})`);
  const text = await res.text();
  const got = opts?.verifySha256
    ? ((await opts.verifySha256(text)) ?? "").trim().toLowerCase()
    : await sha256Text(text);
  if (!got) {
    throw new Error("Power maps could not be verified: no SHA-256 available on this device.");
  }
  if (got !== want) {
    throw new Error(`Power maps SHA-256 mismatch: expected ${want}, got ${got}`);
  }
  const maps = cleanFeed(JSON.parse(text));
  await db.withTransactionAsync(async () => {
    await replaceAll(db, maps);
    await setMeta(db, want, nowIso);
  });
  return { updated: true, count: maps.length };
}

export async function listPowerMaps(db: SqliteAdapter): Promise<PowerMap[]> {
  const rows = await db.getAllAsync<PowerMapRow>(
    "SELECT slug, title, position, body_json FROM power_maps ORDER BY position",
  );
  const out: PowerMap[] = [];
  for (const r of rows) {
    try {
      out.push(JSON.parse(r.body_json) as PowerMap);
    } catch {
      // A row that does not parse is skipped, never shown half-read.
    }
  }
  return out;
}

export async function getPowerMap(db: SqliteAdapter, slug: string): Promise<PowerMap | null> {
  const row = await db.getFirstAsync<PowerMapRow>(
    "SELECT slug, title, position, body_json FROM power_maps WHERE slug = ?",
    [slug],
  );
  if (!row) return null;
  try {
    return JSON.parse(row.body_json) as PowerMap;
  } catch {
    return null;
  }
}

/** "contracts_with" -> "contracts with". */
export function relationText(relation: string): string {
  return (relation || "connected to").replace(/_/g, " ").trim();
}

export function actorName(map: PowerMap, id: string): string {
  return map.actors.find((a) => a.id === id)?.name ?? id;
}

/** "Flock Safety contracts with Dane County Sheriff's Office". */
export function edgeHeadline(map: PowerMap, edge: PowerMapEdge): string {
  return `${actorName(map, edge.from)} ${relationText(edge.relation)} ${actorName(map, edge.to)}`;
}

/** Plain words for a status, never color alone. */
export function statusText(status: string): string {
  if (status === "disputed") return "Disputed";
  if (status === "inactive") return "Ended";
  return "Current";
}

/**
 * "November 26, 2026" for a verified date. A date-only value ("2026-11-26") is a
 * calendar day, not UTC midnight: `new Date("2026-11-26")` shows November 25 in
 * Wisconsin.
 */
export function formatVerifiedDate(value: string | null | undefined): string {
  const raw = (value ?? "").trim();
  if (!raw) return "";
  const dateOnly = raw.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  const d = dateOnly
    ? new Date(Number(dateOnly[1]), Number(dateOnly[2]) - 1, Number(dateOnly[3]))
    : new Date(raw);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric" });
}
