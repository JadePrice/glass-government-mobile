import bundledJurisdictions from "../../fixtures/mobile-jurisdictions.golden.json";
import type {
  MobileJurisdictionsFeed,
  ZipResolution,
} from "../types/contracts";
import type { SqliteAdapter } from "./db";
import { rememberJurisdictions } from "./jurisdictionName";

const ZIP_RE = /^\d{5}$/;

export async function getStoredJurisdictionsFeed(
  db: SqliteAdapter,
): Promise<MobileJurisdictionsFeed> {
  const row = await db.getFirstAsync<{ value: string }>(
    "SELECT value FROM sync_meta WHERE key = ?",
    ["legis_jurisdictions_json"],
  );
  if (row?.value) {
    try {
      const parsed = JSON.parse(row.value) as MobileJurisdictionsFeed;
      if (parsed.schema_version === 1 && Array.isArray(parsed.jurisdictions)) {
        rememberJurisdictions(parsed.jurisdictions);
        return parsed;
      }
    } catch {
      // Fall back to bundled golden fixture.
    }
  }
  return bundledJurisdictions as MobileJurisdictionsFeed;
}

/**
 * Exact TypeScript port of `scripts/legiskit/jurisdictions.py` `resolve_zip()`.
 * Never guesses: marks every match `certain: false` and surfaces street-address
 * verification caveats and official lookup links.
 */
export function resolve_zip(
  zipInput: string,
  feed?: MobileJurisdictionsFeed | null,
): ZipResolution {
  const cleanZip = (zipInput ?? "").trim();
  if (!ZIP_RE.test(cleanZip)) {
    return {
      zip: cleanZip,
      valid: false,
      matches: [],
      message: "Please enter a valid 5-digit ZIP code.",
    };
  }

  const activeFeed =
    feed ?? (bundledJurisdictions as MobileJurisdictionsFeed);
  const place = activeFeed.zip_places[cleanZip];

  const matches: ZipResolution["matches"] = [];
  for (const meta of activeFeed.jurisdictions) {
    if (Array.isArray(meta.zip_codes) && meta.zip_codes.includes(cleanZip)) {
      matches.push({
        slug: meta.slug,
        name: meta.name,
        short_name: meta.short_name,
        primary_body: meta.primary_body_name,
        certain: false,
      });
    }
  }

  if (matches.length === 0) {
    return {
      zip: cleanZip,
      valid: true,
      found: false,
      matches: [],
      message: `ZIP code ${cleanZip} is outside the currently covered Dane County / Madison area.`,
    };
  }

  const madisonMeta = activeFeed.jurisdictions.find(
    (j) => j.slug === "madison",
  );
  const isMadisonZip = Boolean(madisonMeta?.zip_codes.includes(cleanZip));

  const message = isMadisonZip
    ? `ZIP ${cleanZip} is a Madison mailing ZIP, in Dane County. It can also reach neighboring cities, villages and towns, so check your street address to be sure the Common Council is yours.`
    : `ZIP ${cleanZip} is a ${place ?? "Dane County"} mailing ZIP, mostly in Dane County. Your own city, village or town council is not covered here. ZIP codes do not follow government lines, so your street address decides.`;

  return {
    zip: cleanZip,
    valid: true,
    found: true,
    place,
    matches,
    recommended_slug: matches[0].slug,
    check_address_url: activeFeed.find_district_url,
    county_lookup_url: activeFeed.county_supervisors_url,
    message,
  };
}

export const resolveZip = resolve_zip;
