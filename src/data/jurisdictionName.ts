import bundledJurisdictions from "../../fixtures/mobile-jurisdictions.golden.json";
import type { MobileJurisdictionsFeed } from "../types/contracts";

/** Names from the jurisdictions feed, so a newly served place is never labeled as another one. */
const known = new Map<string, { name: string; short: string }>();

export function rememberJurisdictions(list: MobileJurisdictionsFeed["jurisdictions"]): void {
  for (const j of list) {
    if (j?.slug && j.name) {
      known.set(String(j.slug).toLowerCase(), { name: j.name, short: j.short_name || j.name });
    }
  }
}

rememberJurisdictions((bundledJurisdictions as MobileJurisdictionsFeed).jurisdictions);

function fromSlug(slug: string): string {
  return slug
    .split(/[-_\s]+/)
    .filter(Boolean)
    .map((w) => w[0].toUpperCase() + w.slice(1))
    .join(" ");
}

/** "City of Madison", "Dane County". A place not in the feed yet shows its own slug as words. */
export function jurisdictionName(slug: string): string {
  return known.get(slug.toLowerCase())?.name ?? fromSlug(slug);
}

/** "Madison", "Dane County". */
export function jurisdictionShortName(slug: string): string {
  return known.get(slug.toLowerCase())?.short ?? fromSlug(slug);
}
