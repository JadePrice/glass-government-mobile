import bundledJurisdictions from "../../fixtures/mobile-jurisdictions.golden.json";
import type {
  LiveMatterDetail,
  LiveMeetingDetail,
  MobileJurisdictionsFeed,
  MobileMeetingsFeed,
  RollCallVoteRow,
  SourceMode,
  StaticMeetingEvent,
  StaticMeetingItem,
} from "../types/contracts";
import {
  assertAllowedDirectLegistarUrl,
  assertAllowedFetchUrl,
  isAllowedExternalUrl,
  ORIGIN_LEGIS,
} from "./allowlist";
import { asOfMillis } from "./asOf";
import type { SqliteAdapter } from "./db";

export { asOfMillis };

export const STATIC_MEETINGS_URL =
  "https://glassgovernment.org/feeds/data/mobile-meetings.v1.json";
export const STATIC_JURISDICTIONS_URL =
  "https://glassgovernment.org/feeds/data/mobile-jurisdictions.v1.json";
export const UPSTREAM_MEETINGS_ICS_URL =
  "https://glassgovernment.org/feeds/madison-dane-meetings.ics";
export const LEGIS_API_BASE =
  "https://legis.glassgovernment.org/legiskit/api";
export const DIRECT_LEGISTAR_KEY = "pref_direct_legistar_enabled";

interface RawMeetingRow {
  jurisdiction: string;
  event_id: string;
  body: string;
  date: string;
  time: string;
  agenda_status: string;
  minutes_status: string;
  agenda_url: string;
  minutes_url: string;
  source_url: string;
  as_of: string;
  scheduled_only: number;
}

interface RawMeetingItemRow {
  jurisdiction: string;
  event_id: string;
  item_id: string;
  sequence: number | null;
  matter_file: string;
  matter_type: string;
  title: string;
  action_taken: string;
  source_url: string;
  as_of: string;
}

interface ApiCacheRow {
  cache_key: string;
  payload_json: string;
  retrieved_at: string;
  expires_at: string;
}

export interface LiveFetchResult<T> {
  data: T | null;
  mode: SourceMode;
  retrievedAt: string | null;
  rateLimited?: boolean;
  error?: string;
}

export interface LiveFetchOptions {
  maxRetries?: number;
  baseDelayMs?: number;
  sleep?: (ms: number) => Promise<void>;
}

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function resolveLegisApiUrl(path: string): string {
  const trimmed = (path ?? "").trim();
  if (!trimmed) {
    throw new Error("Refused empty Legiskit API path.");
  }
  if (trimmed.startsWith("https://") || trimmed.startsWith("http://")) {
    return assertAllowedFetchUrl(trimmed).toString();
  }
  if (trimmed.startsWith("/legiskit/")) {
    return assertAllowedFetchUrl(trimmed).toString();
  }
  const normalized = trimmed.startsWith("/") ? trimmed : `/${trimmed}`;
  return assertAllowedFetchUrl(`${LEGIS_API_BASE}${normalized}`).toString();
}

async function setSyncMeta(
  db: SqliteAdapter,
  key: string,
  value: string,
  nowIso: string,
): Promise<void> {
  await db.runAsync(
    `INSERT INTO sync_meta (key, value, updated_at)
     VALUES (?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
    [key, value, nowIso],
  );
}

/**
 * Rewrite one meeting's `meetings_fts` rows from the cached meeting and its agenda
 * items: one row per item, or a body-only row when it has none (or no row at all
 * when the meeting is not cached).
 */
async function rebuildMeetingFts(
  db: SqliteAdapter,
  jurisdiction: string,
  eventId: string,
): Promise<void> {
  await db.runAsync(
    "DELETE FROM meetings_fts WHERE jurisdiction = ? AND event_id = ?",
    [jurisdiction, eventId],
  );
  const meeting = await db.getFirstAsync<{ body: string }>(
    "SELECT body FROM meetings WHERE jurisdiction = ? AND event_id = ?",
    [jurisdiction, eventId],
  );
  if (!meeting) return;
  const items = await db.getAllAsync<{
    title: string;
    matter_file: string;
    matter_type: string;
    action_taken: string;
  }>(
    "SELECT title, matter_file, matter_type, action_taken FROM meeting_items WHERE jurisdiction = ? AND event_id = ?",
    [jurisdiction, eventId],
  );
  const rows = items.length > 0 ? items : [{ title: "", matter_file: "", matter_type: "", action_taken: "" }];
  for (const it of rows) {
    await db.runAsync(
      `INSERT INTO meetings_fts (
        jurisdiction, event_id, body, item_title, matter_file, matter_type, action_taken
      ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [
        jurisdiction,
        eventId,
        meeting.body ?? "",
        it.title ?? "",
        it.matter_file ?? "",
        it.matter_type ?? "",
        it.action_taken ?? "",
      ],
    );
  }
}

/** How long the saved meetings are good enough for Search before it fetches the feed again. */
export const SEARCH_MEETINGS_MAX_AGE_MS = 6 * 60 * 60 * 1000;

let searchSync: Promise<boolean> | null = null;

/**
 * Get the meetings feed for Search if this device has none or its copy is old,
 * so meetings can be found before the Meetings tab is ever opened. Only the
 * site's own daily feed is read, never the live records service. Resolves true
 * when new rows were saved; false when the copy was fresh or the feed failed.
 */
export function syncMeetingsForSearch(
  db: SqliteAdapter,
  fetchImpl?: typeof fetch,
  now = Date.now(),
): Promise<boolean> {
  searchSync ??= (async () => {
    try {
      const last = await db.getFirstAsync<{ updated_at: string }>(
        "SELECT updated_at FROM sync_meta WHERE key = ?",
        ["legis_as_of"],
      );
      const age = last ? now - Date.parse(last.updated_at) : NaN;
      if (age >= 0 && age < SEARCH_MEETINGS_MAX_AGE_MS) return false;
      await syncStaticLegistar(db, fetchImpl);
      return true;
    } catch {
      // Offline or feed trouble: Search still works on what is saved.
      return false;
    } finally {
      searchSync = null;
    }
  })();
  return searchSync;
}

/**
 * Sync the daily static Legistar snapshot (`mobile-meetings.v1.json` and
 * `mobile-jurisdictions.v1.json`) into local SQLite and `meetings_fts`.
 */
export async function syncStaticLegistar(
  db: SqliteAdapter,
  fetchImpl?: typeof fetch,
): Promise<{ eventsCount: number; itemsCount: number; asOf: string }> {
  const fetcher = fetchImpl ?? fetch;
  const meetingsUrl = assertAllowedFetchUrl(STATIC_MEETINGS_URL);

  const meetingsRes = await fetcher(meetingsUrl.toString());
  if (!meetingsRes.ok) {
    throw new Error(
      `Failed to fetch static meetings feed (${meetingsRes.status})`,
    );
  }
  const feed = (await meetingsRes.json()) as MobileMeetingsFeed;
  if (
    feed.schema_version !== 1 ||
    !Array.isArray(feed.events) ||
    !Array.isArray(feed.items)
  ) {
    throw new Error("Invalid mobile-meetings.v1.json payload.");
  }

  let jurisdictionsJson: string | null = null;
  try {
    const jurUrl = assertAllowedFetchUrl(STATIC_JURISDICTIONS_URL);
    const jurRes = await fetcher(jurUrl.toString());
    if (jurRes.ok) {
      const jurFeed = (await jurRes.json()) as MobileJurisdictionsFeed;
      if (jurFeed.schema_version === 1 && Array.isArray(jurFeed.jurisdictions)) {
        jurisdictionsJson = JSON.stringify(jurFeed);
      }
    }
  } catch {
    // Bundled golden jurisdictions fixture remains fallback if unreachable.
  }

  const nowIso = new Date().toISOString();
  const itemsByEvent = new Map<string, StaticMeetingItem[]>();
  for (const item of feed.items) {
    const key = `${item.jurisdiction}:${item.event_id}`;
    const list = itemsByEvent.get(key) ?? [];
    list.push(item);
    itemsByEvent.set(key, list);
  }

  const feedJurisdictions = new Set<string>(
    feed.events.map((ev) => ev.jurisdiction),
  );
  for (const it of feed.items) feedJurisdictions.add(it.jurisdiction);

  await db.withTransactionAsync(async () => {
    // Only this feed writes agenda items, so replace its jurisdictions' items in
    // full. Meeting rows are upserted, never cleared: live and ICS rows share the
    // table and must survive (refreshAll runs this sync without waiting).
    const touched = new Map<string, { jurisdiction: string; eventId: string }>();
    for (const jur of feedJurisdictions) {
      const old = await db.getAllAsync<{ event_id: string }>(
        "SELECT event_id FROM meeting_items WHERE jurisdiction = ?",
        [jur],
      );
      for (const row of old) {
        touched.set(`${jur}:${row.event_id}`, { jurisdiction: jur, eventId: String(row.event_id) });
      }
      await db.runAsync("DELETE FROM meeting_items WHERE jurisdiction = ?", [jur]);
    }

    for (const it of feed.items) {
      await db.runAsync(
        `INSERT INTO meeting_items (
          jurisdiction, event_id, item_id, sequence, matter_file,
          matter_type, title, action_taken, source_url, as_of
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(jurisdiction, event_id, item_id) DO UPDATE SET
          sequence = excluded.sequence,
          matter_file = excluded.matter_file,
          matter_type = excluded.matter_type,
          title = excluded.title,
          action_taken = excluded.action_taken,
          source_url = excluded.source_url,
          as_of = excluded.as_of`,
        [
          it.jurisdiction,
          String(it.event_id),
          String(it.item_id),
          it.sequence ?? null,
          it.matter_file ?? "",
          it.matter_type ?? "",
          it.title ?? "",
          it.action_taken ?? "",
          it.source_url ?? "",
          it.as_of ?? feed.as_of,
        ],
      );
    }

    for (const ev of feed.events) {
      const eventId = String(ev.event_id);
      const asOf = ev.as_of ?? feed.as_of;
      touched.set(`${ev.jurisdiction}:${eventId}`, { jurisdiction: ev.jurisdiction, eventId });

      const existing = await db.getFirstAsync<{ as_of: string }>(
        "SELECT as_of FROM meetings WHERE jurisdiction = ? AND event_id = ?",
        [ev.jurisdiction, eventId],
      );
      // A daily snapshot must not overwrite a fresher live or ICS row.
      if (existing && asOfMillis(existing.as_of) > asOfMillis(asOf)) continue;

      await db.runAsync(
        `INSERT INTO meetings (
          jurisdiction, event_id, body, date, time, agenda_status,
          minutes_status, agenda_url, minutes_url, source_url, as_of, scheduled_only
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(jurisdiction, event_id) DO UPDATE SET
          body = excluded.body,
          date = excluded.date,
          time = excluded.time,
          agenda_status = excluded.agenda_status,
          minutes_status = excluded.minutes_status,
          agenda_url = excluded.agenda_url,
          minutes_url = excluded.minutes_url,
          source_url = excluded.source_url,
          as_of = excluded.as_of,
          scheduled_only = excluded.scheduled_only`,
        [
          ev.jurisdiction,
          eventId,
          ev.body ?? "",
          ev.date ?? "",
          ev.time ?? "",
          ev.agenda_status ?? "",
          ev.minutes_status ?? "",
          ev.agenda_url ?? "",
          ev.minutes_url ?? "",
          ev.source_url ?? "",
          asOf,
          ev.scheduled_only ? 1 : 0,
        ],
      );
    }

    for (const { jurisdiction, eventId } of touched.values()) {
      await rebuildMeetingFts(db, jurisdiction, eventId);
    }

    await setSyncMeta(db, "legis_as_of", feed.as_of, nowIso);
    await setSyncMeta(
      db,
      "legis_attribution",
      feed.source_attribution ?? "",
      nowIso,
    );
    await setSyncMeta(
      db,
      "legis_gaps_json",
      JSON.stringify(feed.gaps ?? []),
      nowIso,
    );
    if (jurisdictionsJson) {
      await setSyncMeta(db, "legis_jurisdictions_json", jurisdictionsJson, nowIso);
    }
  });

  return {
    eventsCount: feed.events.length,
    itemsCount: feed.items.length,
    asOf: feed.as_of,
  };
}

/**
 * List cached static meetings for a jurisdiction with optional starred-body
 * and registration-open filters.
 */
export async function listMeetings(
  db: SqliteAdapter,
  opts: {
    jurisdiction: string;
    starredOnly?: boolean;
    registrationOpenOnly?: boolean;
  },
): Promise<StaticMeetingEvent[]> {
  const rows = await db.getAllAsync<RawMeetingRow>(
    `SELECT * FROM meetings
     WHERE jurisdiction = ?
     ORDER BY date ASC, time ASC, event_id ASC`,
    [opts.jurisdiction],
  );

  let results: StaticMeetingEvent[] = rows.map((r) => ({
    jurisdiction: r.jurisdiction,
    event_id: r.event_id,
    body: r.body,
    date: r.date,
    time: r.time,
    agenda_status: r.agenda_status,
    minutes_status: r.minutes_status,
    agenda_url: r.agenda_url,
    minutes_url: r.minutes_url,
    source_url: r.source_url,
    as_of: r.as_of,
    scheduled_only: Boolean(r.scheduled_only),
  }));

  if (opts.starredOnly) {
    const starred = await db.getAllAsync<{ body_name: string }>(
      "SELECT body_name FROM starred_bodies WHERE jurisdiction = ?",
      [opts.jurisdiction],
    );
    const starredSet = new Set(starred.map((s) => s.body_name.toLowerCase()));
    results = results.filter((m) => starredSet.has(m.body.toLowerCase()));
  }

  if (opts.registrationOpenOnly) {
    const jurQ = encodeURIComponent(opts.jurisdiction);
    const readCache = (path: string) =>
      db.getFirstAsync<ApiCacheRow>("SELECT * FROM api_cache WHERE cache_key = ?", [
        resolveLegisApiUrl(path),
      ]);
    const [cached, regCached] = await Promise.all([
      readCache(`/upcoming?jurisdiction=${jurQ}`),
      readCache(`/upcoming/registration?jurisdiction=${jurQ}`),
    ]);
    if (cached || regCached) {
      try {
        const openIds = new Set<string>();
        if (cached) {
          const parsed = JSON.parse(cached.payload_json) as {
            meetings?: Array<{
              id: string | number;
              registration?: { state?: string } | null;
            }>;
          };
          for (const m of parsed.meetings ?? []) {
            if (m.registration?.state === "open") openIds.add(String(m.id));
          }
        }
        if (regCached) {
          const parsed = JSON.parse(regCached.payload_json) as {
            registration?: Record<string, { state?: string } | null>;
          };
          for (const [id, reg] of Object.entries(parsed.registration ?? {})) {
            if (reg?.state === "open") openIds.add(id);
          }
        }
        results = results.filter((m) => openIds.has(m.event_id));
      } catch {
        results = [];
      }
    } else if (opts.jurisdiction.toLowerCase() === "dane") {
      results = results.filter((m) => !/cancel/i.test(m.agenda_status));
    } else {
      results = [];
    }
  }

  return results;
}

export async function getStaticMeetingItems(
  db: SqliteAdapter,
  jurisdiction: string,
  eventId: string,
): Promise<StaticMeetingItem[]> {
  const rows = await db.getAllAsync<RawMeetingItemRow>(
    `SELECT * FROM meeting_items
     WHERE jurisdiction = ? AND event_id = ?
     ORDER BY COALESCE(sequence, 999999) ASC, item_id ASC`,
    [jurisdiction, String(eventId)],
  );
  return rows.map((r) => ({
    jurisdiction: r.jurisdiction,
    event_id: r.event_id,
    item_id: r.item_id,
    sequence: r.sequence,
    matter_file: r.matter_file,
    matter_type: r.matter_type,
    title: r.title,
    action_taken: r.action_taken,
    source_url: r.source_url,
    as_of: r.as_of,
  }));
}

/**
 * Fetch a live Legiskit JSON endpoint with TTL `api_cache`, HTTP 429
 * exponential backoff retries, and stale-cache fallback when offline.
 */
export async function fetchLiveWithCache<T>(
  db: SqliteAdapter,
  path: string,
  ttlSeconds: number,
  fetchImpl?: typeof fetch,
  opts?: LiveFetchOptions,
): Promise<LiveFetchResult<T>> {
  const url = resolveLegisApiUrl(path);
  const fetcher = fetchImpl ?? fetch;
  const maxRetries = opts?.maxRetries ?? 2;
  const baseDelayMs = opts?.baseDelayMs ?? 250;
  const sleep = opts?.sleep ?? defaultSleep;

  const cached = await db.getFirstAsync<ApiCacheRow>(
    "SELECT * FROM api_cache WHERE cache_key = ?",
    [url],
  );
  if (cached && Date.parse(cached.expires_at) > Date.now()) {
    return {
      data: JSON.parse(cached.payload_json) as T,
      mode: "cached",
      retrievedAt: cached.retrieved_at,
    };
  }

  let lastError = "";
  let rateLimited = false;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      const res = await fetcher(url, { cache: "no-store" });
      if (res.status === 429) {
        rateLimited = true;
        lastError = "Rate limited (429)";
        if (attempt < maxRetries) {
          const retryHeader = res.headers?.get?.("retry-after");
          const parsedSeconds = retryHeader ? Number(retryHeader) : NaN;
          const waitMs =
            Number.isFinite(parsedSeconds) && parsedSeconds > 0
              ? Math.min(parsedSeconds * 1000, 10_000)
              : baseDelayMs * Math.pow(2, attempt);
          await sleep(waitMs);
          continue;
        }
        break;
      }

      if (!res.ok) {
        let parsedMsg = "";
        try {
          const errBody = (await res.json()) as {
            error?: { kind?: string; message?: string } | string;
            message?: string;
            detail?: string;
          };
          if (errBody && typeof errBody === "object") {
            if (
              errBody.error &&
              typeof errBody.error === "object" &&
              typeof errBody.error.message === "string"
            ) {
              parsedMsg = errBody.error.message;
            } else if (typeof errBody.error === "string") {
              parsedMsg = errBody.error;
            } else if (typeof errBody.message === "string") {
              parsedMsg = errBody.message;
            } else if (typeof errBody.detail === "string") {
              parsedMsg = errBody.detail;
            }
          }
        } catch {
          // Ignore non-JSON or empty error bodies
        }
        lastError =
          res.status === 530 || res.status === 502 || res.status === 504
            ? "Server temporarily offline; showing cached schedule if available."
            : parsedMsg || `Upstream returned HTTP ${res.status}`;
        break;
      }

      const data = (await res.json()) as T;
      const unavailableHeader = res.headers?.get?.("x-legiskit-unavailable") === "1";
      const effectiveTtl = unavailableHeader ? 0 : Math.max(0, ttlSeconds);
      const nowMs = Date.now();
      const nowIso = new Date(nowMs).toISOString();
      const expiresIso = new Date(
        nowMs + effectiveTtl * 1000,
      ).toISOString();

      await db.runAsync(
        `INSERT INTO api_cache (cache_key, payload_json, retrieved_at, expires_at)
         VALUES (?, ?, ?, ?)
         ON CONFLICT(cache_key) DO UPDATE SET
           payload_json = excluded.payload_json,
           retrieved_at = excluded.retrieved_at,
           expires_at = excluded.expires_at`,
        [url, JSON.stringify(data), nowIso, expiresIso],
      );

      return {
        data,
        mode: "live",
        retrievedAt: nowIso,
      };
    } catch (err) {
      lastError = err instanceof Error ? err.message : "Network error";
      break;
    }
  }

  if (cached) {
    return {
      data: JSON.parse(cached.payload_json) as T,
      mode: "stale",
      retrievedAt: cached.retrieved_at,
      ...(rateLimited ? { rateLimited: true } : {}),
      error: lastError || "Serving cached response",
    };
  }

  return {
    data: null,
    mode: "stale",
    retrievedAt: null,
    ...(rateLimited ? { rateLimited: true } : {}),
    error: lastError || "Live request failed",
  };
}

export interface LiveUpcomingResponse {
  meetings: Array<Record<string, unknown>>;
  scheduled?: Array<Record<string, unknown>>;
  bodies?: string[];
  today?: string;
  source?: { mode?: SourceMode; retrieved_at?: string | null };
}

/**
 * Fetch the live jurisdictions catalog from `legis.glassgovernment.org/legiskit/api/jurisdictions`
 * and persist it into `sync_meta` (`legis_jurisdictions_json`) merged with bundled place metadata.
 */
export async function fetchLiveJurisdictions(
  db: SqliteAdapter,
  fetchImpl?: typeof fetch,
  opts?: LiveFetchOptions,
): Promise<LiveFetchResult<MobileJurisdictionsFeed>> {
  const res = await fetchLiveWithCache<
    Partial<MobileJurisdictionsFeed> | { jurisdictions?: MobileJurisdictionsFeed["jurisdictions"] }
  >(db, "/jurisdictions", 3600, fetchImpl, opts);
  const rawList = Array.isArray(res.data?.jurisdictions) ? res.data!.jurisdictions : null;
  if (!rawList || rawList.length === 0) {
    return { ...res, data: null };
  }
  const base = bundledJurisdictions as MobileJurisdictionsFeed;
  const merged: MobileJurisdictionsFeed = {
    schema_version: 1,
    as_of: res.retrievedAt ?? new Date().toISOString(),
    attribution:
      (res.data as Partial<MobileJurisdictionsFeed>)?.attribution ?? base.attribution,
    find_district_url:
      (res.data as Partial<MobileJurisdictionsFeed>)?.find_district_url ??
      base.find_district_url,
    county_supervisors_url:
      (res.data as Partial<MobileJurisdictionsFeed>)?.county_supervisors_url ??
      base.county_supervisors_url,
    zip_places:
      (res.data as Partial<MobileJurisdictionsFeed>)?.zip_places ?? base.zip_places,
    jurisdictions: rawList,
  };
  await setSyncMeta(
    db,
    "legis_jurisdictions_json",
    JSON.stringify(merged),
    res.retrievedAt ?? new Date().toISOString(),
  );
  return { ...res, data: merged };
}

/**
 * Normalize live `fetchLiveUpcoming()` rows (`meetings` and `scheduled`) into
 * `StaticMeetingEvent` rows so the Meetings tab and Calendar work even when the
 * static bulk export is unpublished.
 */
export function extractUpcomingMeetings(
  jurisdiction: string,
  raw: unknown,
  fallbackAsOf?: string,
): StaticMeetingEvent[] {
  if (!raw || typeof raw !== "object") return [];
  const envelope = raw as Record<string, unknown>;
  const payload =
    "data" in envelope && "mode" in envelope
      ? (envelope.data as Record<string, unknown> | null)
      : envelope;
  if (!payload || typeof payload !== "object") return [];

  const src =
    payload.source && typeof payload.source === "object"
      ? (payload.source as Record<string, unknown>)
      : null;
  const asOf =
    (typeof src?.retrieved_at === "string" && src.retrieved_at) ||
    (typeof payload.retrieved_at === "string" && payload.retrieved_at) ||
    fallbackAsOf ||
    new Date().toISOString();

  const seen = new Set<string>();
  const out: StaticMeetingEvent[] = [];

  const pushBucket = (list: unknown, scheduledOnly: boolean) => {
    if (!Array.isArray(list)) return;
    for (const item of list) {
      if (!item || typeof item !== "object") continue;
      const rec = item as Record<string, unknown>;
      const eventId = String(rec.id ?? rec.event_id ?? "").trim();
      if (!eventId || seen.has(eventId)) continue;
      seen.add(eventId);
      out.push({
        jurisdiction,
        event_id: eventId,
        body: String(rec.body_name ?? rec.body ?? "Public Meeting"),
        date: String(rec.date ?? ""),
        time: String(rec.time ?? ""),
        agenda_status: String(rec.agenda_status ?? ""),
        minutes_status: String(rec.minutes_status ?? ""),
        agenda_url: String(rec.agenda_url ?? ""),
        minutes_url: String(rec.minutes_url ?? ""),
        source_url: String(rec.official_url ?? rec.source_url ?? ""),
        as_of: asOf,
        scheduled_only: scheduledOnly,
      });
    }
  };

  pushBucket(payload.meetings, false);
  pushBucket(payload.scheduled, true);
  return out;
}

function unescapeIcsValue(raw: string): string {
  return (raw ?? "")
    .replace(/\\n/gi, "\n")
    .replace(/\\,/g, ",")
    .replace(/\\;/g, ";")
    .replace(/\\\\/g, "\\")
    .trim();
}

function parseIcsDateTime(raw: string): { date: string; time: string } {
  const clean = (raw ?? "").trim();
  const dtMatch = clean.match(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})/);
  if (dtMatch) {
    const [, y, m, d, hhStr, mmStr] = dtMatch;
    const h24 = Number(hhStr);
    const mer = h24 >= 12 ? "PM" : "AM";
    const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
    return {
      date: `${y}-${m}-${d}`,
      time: `${h12}:${mmStr} ${mer}`,
    };
  }
  const dMatch = clean.match(/^(\d{4})(\d{2})(\d{2})$/);
  if (dMatch) {
    const [, y, m, d] = dMatch;
    return { date: `${y}-${m}-${d}`, time: "" };
  }
  return { date: "", time: "" };
}

/**
 * Parse the live `https://glassgovernment.org/feeds/madison-dane-meetings.ics`
 * RFC 5545 feed into normalized `StaticMeetingEvent` rows so Meetings can load
 * in ~0.4s even while Legistar JSON is cold or unreachable.
 */
export function parseUpstreamMeetingsIcs(
  icsText: string,
  jurisdictionFilter?: string,
): StaticMeetingEvent[] {
  const unfolded = (icsText ?? "").replace(/\r?\n[ \t]/g, "");
  const lines = unfolded.split(/\r?\n/);
  const events: StaticMeetingEvent[] = [];
  let inEvent = false;
  let props: Record<string, string> = {};
  const wantJur = jurisdictionFilter ? jurisdictionFilter.trim().toLowerCase() : null;
  const nowIso = new Date().toISOString();

  const flushEvent = () => {
    const uid = props.UID ?? "";
    const summaryRaw = unescapeIcsValue(props.SUMMARY ?? "");
    const descRaw = unescapeIcsValue(props.DESCRIPTION ?? "");
    const rawUrl = (props.URL ?? "").trim();
    const safeUrl = rawUrl && isAllowedExternalUrl(rawUrl) ? rawUrl : "";

    let jur = "";
    let eventId = uid;
    const uidMatch = uid.match(/^gg-meet-(madison|dane)-([^@]+)/i);
    if (uidMatch) {
      jur = uidMatch[1].toLowerCase();
      eventId = uidMatch[2];
    } else if (/^Madison:/i.test(summaryRaw)) {
      jur = "madison";
    } else if (/^Dane County:/i.test(summaryRaw)) {
      jur = "dane";
    }

    if (!jur || !eventId) return;
    if (wantJur && jur !== wantJur) return;

    const cleanBody = summaryRaw.replace(/^(?:Madison|Dane County):\s*/i, "").trim() || "Public Meeting";
    const { date, time } = parseIcsDateTime(props.DTSTART ?? "");
    if (!date) return;

    const agendaMatch = descRaw.match(/^Agenda:\s*(.+)$/im);
    const agendaStatus = agendaMatch ? agendaMatch[1].trim() : "";

    events.push({
      jurisdiction: jur,
      event_id: eventId,
      body: cleanBody,
      date,
      time,
      agenda_status: agendaStatus,
      minutes_status: "",
      agenda_url: safeUrl,
      minutes_url: "",
      source_url: safeUrl,
      as_of: props.DTSTAMP || nowIso,
      scheduled_only: false,
    });
  };

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;
    if (line === "BEGIN:VEVENT") {
      inEvent = true;
      props = {};
      continue;
    }
    if (line === "END:VEVENT") {
      if (inEvent) flushEvent();
      inEvent = false;
      props = {};
      continue;
    }
    if (!inEvent) continue;
    const colonIdx = line.indexOf(":");
    if (colonIdx <= 0) continue;
    const keyPart = line.slice(0, colonIdx).split(";")[0].toUpperCase();
    const valPart = line.slice(colonIdx + 1);
    if (!props[keyPart]) {
      props[keyPart] = valPart;
    }
  }

  return events.sort(
    (a, b) => a.date.localeCompare(b.date) || a.time.localeCompare(b.time),
  );
}

/**
 * Upsert normalized meeting rows into SQLite `meetings` and best-effort `meetings_fts`.
 */
export async function upsertMeetingsRows(
  db: SqliteAdapter,
  rows: StaticMeetingEvent[],
): Promise<StaticMeetingEvent[]> {
  if (rows.length === 0) return [];
  await db.withTransactionAsync(async () => {
    for (const ev of rows) {
      await db.runAsync(
        `INSERT INTO meetings (
          jurisdiction, event_id, body, date, time, agenda_status,
          minutes_status, agenda_url, minutes_url, source_url, as_of, scheduled_only
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(jurisdiction, event_id) DO UPDATE SET
          body = excluded.body,
          date = excluded.date,
          time = excluded.time,
          agenda_status = excluded.agenda_status,
          minutes_status = excluded.minutes_status,
          agenda_url = excluded.agenda_url,
          minutes_url = excluded.minutes_url,
          source_url = excluded.source_url,
          as_of = excluded.as_of,
          scheduled_only = excluded.scheduled_only`,
        [
          ev.jurisdiction,
          ev.event_id,
          ev.body,
          ev.date,
          ev.time,
          ev.agenda_status,
          ev.minutes_status,
          ev.agenda_url,
          ev.minutes_url,
          ev.source_url,
          ev.as_of,
          ev.scheduled_only ? 1 : 0,
        ],
      );

      try {
        // Rebuild from cached agenda items so a live refresh keeps item search.
        await rebuildMeetingFts(db, ev.jurisdiction, ev.event_id);
      } catch {
        // Best-effort FTS sync; never fail primary meeting row persistence.
      }
    }
  });
  return rows;
}

/**
 * Fetch and persist the fast static `madison-dane-meetings.ics` schedule feed.
 */
export async function fetchUpstreamIcsMeetings(
  db: SqliteAdapter,
  jurisdiction: string,
  fetchImpl?: typeof fetch,
): Promise<StaticMeetingEvent[]> {
  const fetcher = fetchImpl ?? fetch;
  const url = assertAllowedFetchUrl(UPSTREAM_MEETINGS_ICS_URL).toString();
  const res = await fetcher(url, { cache: "no-store" });
  if (!res.ok) {
    throw new Error(`ICS feed returned HTTP ${res.status}`);
  }
  const text = await res.text();
  const rows = parseUpstreamMeetingsIcs(text, jurisdiction);
  await upsertMeetingsRows(db, rows).catch(() => {});
  return rows;
}

/**
 * Upsert live upcoming meetings for a jurisdiction into local SQLite `meetings`
 * and `meetings_fts` (without deleting other jurisdictions' cached meetings).
 */
export async function upsertLiveMeetings(
  db: SqliteAdapter,
  jurisdiction: string,
  raw: unknown,
): Promise<StaticMeetingEvent[]> {
  const normalized = extractUpcomingMeetings(jurisdiction, raw);
  return upsertMeetingsRows(db, normalized);
}

export async function fetchLiveUpcoming(
  db: SqliteAdapter,
  jur: string,
  fetchImpl?: typeof fetch,
  opts?: LiveFetchOptions,
): Promise<LiveFetchResult<LiveUpcomingResponse>> {
  return fetchLiveWithCache<LiveUpcomingResponse>(
    db,
    `/upcoming?jurisdiction=${encodeURIComponent(jur)}`,
    120,
    fetchImpl,
    opts,
  );
}

/**
 * The upcoming list without registration state. The server skips the City's slow
 * registration form for `registration=0`; an older server ignores the flag and
 * answers in full, which the caller handles the same way.
 */
export async function fetchLiveUpcomingLean(
  db: SqliteAdapter,
  jur: string,
  fetchImpl?: typeof fetch,
  opts?: LiveFetchOptions,
): Promise<LiveFetchResult<LiveUpcomingResponse>> {
  return fetchLiveWithCache<LiveUpcomingResponse>(
    db,
    `/upcoming?jurisdiction=${encodeURIComponent(jur)}&registration=0`,
    120,
    fetchImpl,
    opts,
  );
}

/** Registration state by meeting id, fetched after the list is already on screen. */
export async function fetchLiveUpcomingRegistration(
  db: SqliteAdapter,
  jur: string,
  fetchImpl?: typeof fetch,
  opts?: LiveFetchOptions,
): Promise<LiveFetchResult<{ registration: Record<string, { state?: string } | null> }>> {
  return fetchLiveWithCache<{ registration: Record<string, { state?: string } | null> }>(
    db,
    `/upcoming/registration?jurisdiction=${encodeURIComponent(jur)}`,
    300,
    fetchImpl,
    opts,
  );
}

export async function fetchLiveMeeting(
  db: SqliteAdapter,
  jur: string,
  eventId: string | number,
  fetchImpl?: typeof fetch,
  opts?: LiveFetchOptions,
): Promise<LiveFetchResult<LiveMeetingDetail>> {
  const res = await fetchLiveWithCache<
    LiveMeetingDetail | { meeting: LiveMeetingDetail; source?: { mode?: SourceMode; retrieved_at?: string | null } }
  >(
    db,
    `/meetings/${encodeURIComponent(String(eventId))}?jurisdiction=${encodeURIComponent(jur)}`,
    120,
    fetchImpl,
    opts,
  );
  if (!res.data) {
    return { ...res, data: null };
  }
  const detail =
    "meeting" in res.data && res.data.meeting ? res.data.meeting : (res.data as LiveMeetingDetail);
  return {
    ...res,
    data: {
      ...detail,
      source_mode: detail.source_mode ?? res.mode,
      retrieved_at: detail.retrieved_at ?? res.retrievedAt,
    },
  };
}

export async function fetchLiveMatter(
  db: SqliteAdapter,
  jur: string,
  matterId: string | number,
  fetchImpl?: typeof fetch,
  opts?: LiveFetchOptions,
): Promise<LiveFetchResult<LiveMatterDetail>> {
  const res = await fetchLiveWithCache<
    LiveMatterDetail | { matter: LiveMatterDetail }
  >(
    db,
    `/matters/${encodeURIComponent(String(matterId))}?jurisdiction=${encodeURIComponent(jur)}`,
    300,
    fetchImpl,
    opts,
  );
  if (!res.data) {
    return { ...res, data: null };
  }
  const detail =
    "matter" in res.data && res.data.matter ? res.data.matter : (res.data as LiveMatterDetail);
  return {
    ...res,
    data: {
      ...detail,
      source_mode: detail.source_mode ?? res.mode,
      retrieved_at: detail.retrieved_at ?? res.retrievedAt,
    },
  };
}

interface RawVotePayload {
  tally?: {
    votes?: Array<{
      person_name: string;
      value_name?: string;
      value?: string;
      sort?: number | null;
    }>;
  };
  votes?: Array<{
    person_name: string;
    value_name?: string;
    value?: string;
    sort?: number | null;
  }>;
}

export async function fetchItemVotes(
  db: SqliteAdapter,
  jur: string,
  itemId: string | number,
  fetchImpl?: typeof fetch,
  opts?: LiveFetchOptions,
): Promise<LiveFetchResult<RollCallVoteRow[]>> {
  const res = await fetchLiveWithCache<RawVotePayload | RollCallVoteRow[]>(
    db,
    `/eventitems/${encodeURIComponent(String(itemId))}/votes?jurisdiction=${encodeURIComponent(jur)}`,
    300,
    fetchImpl,
    opts,
  );
  if (!res.data) {
    return { ...res, data: null };
  }
  const rawVotes = Array.isArray(res.data)
    ? res.data
    : res.data.tally?.votes ?? res.data.votes ?? [];
  const normalized: RollCallVoteRow[] = rawVotes.map((v) => ({
    person_name: v.person_name,
    value_name:
      "value_name" in v && v.value_name
        ? v.value_name
        : ("value" in v && v.value ? v.value : ""),
    sort: v.sort ?? null,
  }));
  return {
    ...res,
    data: normalized,
  };
}

export interface WiLookupInput {
  street?: string;
  city?: string;
  zip?: string;
  lat?: number;
  lon?: number;
}

/**
 * Opt-in online address/coordinate lookup via `POST /legiskit/wi-lookup`.
 * Never persists the user's street address or coordinates to `api_cache`.
 */
export async function lookupWiAddress(
  _db: SqliteAdapter,
  input: WiLookupInput,
  fetchImpl?: typeof fetch,
): Promise<LiveFetchResult<Record<string, unknown>>> {
  const url = assertAllowedFetchUrl(`${ORIGIN_LEGIS}/legiskit/wi-lookup`);
  const fetcher = fetchImpl ?? fetch;

  try {
    const res = await fetcher(url.toString(), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
      cache: "no-store",
    });
    if (res.status === 429) {
      return {
        data: null,
        mode: "stale",
        retrievedAt: null,
        rateLimited: true,
        error: "Rate limited (429)",
      };
    }
    if (!res.ok) {
      return {
        data: null,
        mode: "stale",
        retrievedAt: null,
        error: `Lookup failed (HTTP ${res.status})`,
      };
    }
    const payload = (await res.json()) as Record<string, unknown>;
    return {
      data: payload,
      mode: "live",
      retrievedAt: new Date().toISOString(),
    };
  } catch (err) {
    return {
      data: null,
      mode: "stale",
      retrievedAt: null,
      error: err instanceof Error ? err.message : "Network error",
    };
  }
}

export async function isDirectLegistarEnabled(
  db: SqliteAdapter,
): Promise<boolean> {
  const row = await db.getFirstAsync<{ value: string }>(
    "SELECT value FROM sync_meta WHERE key = ?",
    [DIRECT_LEGISTAR_KEY],
  );
  return row?.value === "true" || row?.value === "1";
}

export async function setDirectLegistarEnabled(
  db: SqliteAdapter,
  enabled: boolean,
): Promise<void> {
  await setSyncMeta(
    db,
    DIRECT_LEGISTAR_KEY,
    enabled ? "true" : "false",
    new Date().toISOString(),
  );
}

/**
 * Opt-in direct fallback to `webapi.legistar.com/v1/{jurisdiction}/Events?$top=25`.
 * Returns `[]` on any network, HTTP, or parse error.
 */
export async function fetchDirectLegistarUpcoming(
  jurisdictionSlug: string,
  fetchImpl?: typeof fetch,
): Promise<StaticMeetingEvent[]> {
  const slug = (jurisdictionSlug ?? "").trim();
  if (!slug) {
    return [];
  }

  try {
    const url = assertAllowedDirectLegistarUrl(
      `https://webapi.legistar.com/v1/${encodeURIComponent(slug)}/Events?$top=25`,
    );
    const fetcher = fetchImpl ?? fetch;
    const res = await fetcher(url.toString(), { cache: "no-store" });
    if (!res.ok) {
      return [];
    }
    const payload = (await res.json()) as unknown;
    if (!Array.isArray(payload)) {
      return [];
    }

    const nowIso = new Date().toISOString();
    const out: StaticMeetingEvent[] = [];
    for (const item of payload) {
      if (!item || typeof item !== "object") continue;
      const rec = item as Record<string, unknown>;
      const eventId = String(rec.EventId ?? "").trim();
      if (!eventId) continue;

      const rawDate = typeof rec.EventDate === "string" ? rec.EventDate.trim() : "";
      const date = rawDate.includes("T") ? rawDate.split("T")[0] : rawDate;
      const rawSourceUrl =
        typeof rec.EventInSiteURL === "string" ? rec.EventInSiteURL.trim() : "";
      const sourceUrl =
        rawSourceUrl && isAllowedExternalUrl(rawSourceUrl) ? rawSourceUrl : "";

      out.push({
        jurisdiction: slug,
        event_id: eventId,
        body: String(rec.EventBodyName ?? "").trim() || "Public Meeting",
        date,
        time: String(rec.EventTime ?? "").trim(),
        agenda_status: String(rec.EventAgendaStatusName ?? "").trim(),
        minutes_status: "",
        agenda_url: "",
        minutes_url: "",
        source_url: sourceUrl,
        as_of: nowIso,
        scheduled_only: false,
      });
    }
    return out;
  } catch {
    return [];
  }
}
