import type { LegistarCatalogEntry } from "../types/contracts";
import { assertAllowedFetchUrl, isAllowedExternalUrl } from "./allowlist";
import type { SqliteAdapter } from "./db";
import { fetchLiveJurisdictions } from "./legisSync";
import { getStoredJurisdictionsFeed } from "./zipResolver";

export const LOCAL_MEETINGS_INDEX_URL = "https://glassgovernment.org/local-meetings/";
const CATALOG_META_KEY = "legis_catalog_json";

function decodeEntities(raw: string): string {
  return raw
    .replace(/&#(\d+);/g, (_m, n) => String.fromCharCode(Number(n)))
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&nbsp;/g, " ");
}

function stripTags(html: string): string {
  return decodeEntities(html.replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();
}

function extractAttr(tag: string, attr: string): string {
  const m = tag.match(new RegExp(`${attr}\\s*=\\s*["']([^"']*)["']`, "i"));
  return m ? decodeEntities(m[1]).trim() : "";
}

function deriveSlug(href: string, name: string): string {
  const localMatch = href.match(/\/local-meetings\/([a-z0-9-]+)\/?/i);
  if (localMatch) return localMatch[1].toLowerCase();
  try {
    const u = new URL(href);
    const hostSlug = u.hostname.split(".")[0]?.toLowerCase();
    if (hostSlug && hostSlug !== "glassgovernment") return hostSlug;
  } catch {
    // Fallback below
  }
  return name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "jurisdiction";
}

/**
 * Parse `.ggl-jurisdiction-card` entries from `https://glassgovernment.org/local-meetings/` HTML.
 * Rejects non-allowlisted external portal URLs.
 */
export function parseLocalMeetingsCatalogHtml(
  html: string,
  inAppSlugs: Iterable<string> = ["madison", "dane"],
): LegistarCatalogEntry[] {
  const inAppSet = new Set(Array.from(inAppSlugs, (s) => s.toLowerCase()));
  const cardRe = /<li\b([^>]*class\s*=\s*["'][^"']*ggl-jurisdiction-card[^"']*["'][^>]*)>([\s\S]*?)<\/li>/gi;
  const entries: LegistarCatalogEntry[] = [];
  const seen = new Set<string>();

  let match: RegExpExecArray | null;
  while ((match = cardRe.exec(html)) !== null) {
    const attrs = match[1];
    const inner = match[2];
    const listTypeRaw = extractAttr(attrs, "data-list-type").toLowerCase();
    const listType: "tracked" | "calendar" =
      listTypeRaw === "tracked" ? "tracked" : "calendar";
    const state = extractAttr(attrs, "data-state").toUpperCase();
    const beat = extractAttr(attrs, "data-beat").toLowerCase();
    const dataName = extractAttr(attrs, "data-name");

    const anchorMatch = inner.match(/<a\b([^>]*)>([\s\S]*?)<\/a>/i);
    if (!anchorMatch) continue;
    const href = extractAttr(anchorMatch[1], "href");
    if (!href || !isAllowedExternalUrl(href)) continue;

    const strongMatch = anchorMatch[2].match(/<strong[^>]*>([\s\S]*?)<\/strong>/i);
    const headingMatch = anchorMatch[2].match(/<span[^>]*class=["'][^"']*name[^"']*["'][^>]*>([\s\S]*?)<\/span>/i);
    const rawText = stripTags(strongMatch?.[1] ?? headingMatch?.[1] ?? anchorMatch[2]);
    const cleanName = rawText
      .replace(/\b(?:Ingested\s+\d+\s+recent\s+meetings?|View Legistar calendar)\b.*$/i, "")
      .replace(/\s+\b(?:[A-Z]{2})\s+(?:Cities|Counties|City-county|Transit|Special districts)\b.*$/i, "")
      .trim();
    const displayName = cleanName || dataName;
    if (!displayName) continue;

    const countMatch = stripTags(inner).match(/(\d+)\s+recent\s+meeting/i);
    const meetingCount = countMatch ? Number.parseInt(countMatch[1], 10) : null;
    const slug = deriveSlug(href, displayName);
    const dedupeKey = `${slug}:${href}`;
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);

    entries.push({
      slug,
      name: displayName,
      state: state || (inAppSet.has(slug) ? "WI" : ""),
      beat,
      listType,
      meetingCount,
      portalUrl: href,
      inAppSupported: inAppSet.has(slug),
    });
  }

  return entries;
}

/**
 * Load the Legistar jurisdiction catalog by merging live `legis.glassgovernment.org`
 * jurisdictions with the curated directory from `glassgovernment.org/local-meetings/`
 * (or stored `sync_meta` / bundled fallback when offline).
 */
export async function fetchLegistarCatalog(
  db: SqliteAdapter,
  fetchImpl?: typeof fetch,
): Promise<LegistarCatalogEntry[]> {
  const fetcher = fetchImpl ?? fetch;

  await fetchLiveJurisdictions(db, fetcher).catch(() => null);
  const feed = await getStoredJurisdictionsFeed(db);
  const inAppSlugs = new Set(feed.jurisdictions.map((j) => String(j.slug).toLowerCase()));

  let directoryEntries: LegistarCatalogEntry[] = [];
  try {
    const url = assertAllowedFetchUrl(LOCAL_MEETINGS_INDEX_URL).toString();
    const res = await fetcher(url);
    if (res.ok) {
      const html = await res.text();
      directoryEntries = parseLocalMeetingsCatalogHtml(html, inAppSlugs);
      if (directoryEntries.length > 0) {
        await db.runAsync(
          `INSERT INTO sync_meta (key, value, updated_at)
           VALUES (?, ?, ?)
           ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
          [CATALOG_META_KEY, JSON.stringify(directoryEntries), new Date().toISOString()],
        );
      }
    }
  } catch {
    // Fall back to cached directory if offline or unreachable.
  }

  if (directoryEntries.length === 0) {
    const cachedRow = await db.getFirstAsync<{ value: string }>(
      "SELECT value FROM sync_meta WHERE key = ?",
      [CATALOG_META_KEY],
    );
    if (cachedRow?.value) {
      try {
        const parsed = JSON.parse(cachedRow.value) as LegistarCatalogEntry[];
        if (Array.isArray(parsed)) directoryEntries = parsed;
      } catch {
        // Ignore corrupt cache.
      }
    }
  }

  const bySlug = new Map<string, LegistarCatalogEntry>();
  for (const jur of feed.jurisdictions) {
    const slug = String(jur.slug).toLowerCase();
    const portal = jur.web_host ? `https://${jur.web_host}/Calendar.aspx` : LOCAL_MEETINGS_INDEX_URL;
    bySlug.set(slug, {
      slug,
      name: jur.name,
      state: "WI",
      beat: slug === "dane" ? "counties" : "cities",
      listType: "tracked",
      meetingCount: null,
      portalUrl: portal,
      inAppSupported: true,
    });
  }

  const extras: LegistarCatalogEntry[] = [];
  for (const item of directoryEntries) {
    const existing = bySlug.get(item.slug);
    if (existing) {
      bySlug.set(item.slug, {
        ...existing,
        meetingCount: item.meetingCount ?? existing.meetingCount,
        state: item.state || existing.state,
        beat: item.beat || existing.beat,
        inAppSupported: true,
      });
    } else {
      extras.push({
        ...item,
        inAppSupported: inAppSlugs.has(item.slug),
      });
    }
  }

  const pinnedOrder = ["madison", "dane"];
  const pinned = Array.from(bySlug.values()).sort((a, b) => {
    const ai = pinnedOrder.indexOf(a.slug);
    const bi = pinnedOrder.indexOf(b.slug);
    if (ai !== -1 || bi !== -1) {
      return (ai === -1 ? 999 : ai) - (bi === -1 ? 999 : bi);
    }
    return a.name.localeCompare(b.name);
  });

  extras.sort((a, b) => a.name.localeCompare(b.name));
  return [...pinned, ...extras];
}
