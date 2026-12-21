export const ORIGIN_GG = "https://glassgovernment.org";
export const ORIGIN_LEGIS = "https://legis.glassgovernment.org";

const GG_RELATIVE_PREFIXES = ["/library/", "/feeds/"] as const;
const LEGIS_RELATIVE_PREFIXES = ["/legiskit/"] as const;

const ALLOWED_EXTERNAL_DOMAINS = [
  "glassgovernment.org",
  "legistar.com",
  "legistar1.com",
  "cityofmadison.com",
  "danecounty.gov",
  "countyofdane.com",
  "archive.org",
  "foiafriend.org",
] as const;

const ALLOWED_MAILTO_ADDRESSES = new Set([
  "info@glassgovernment.org",
  "county_board_recipients@danecounty.gov",
]);

function matchesDomain(hostname: string, domain: string): boolean {
  const host = hostname.toLowerCase();
  return host === domain || host.endsWith(`.${domain}`);
}

function resolveRelativeFetchOrigin(trimmed: string): string | null {
  if (!trimmed.startsWith("/") || trimmed.startsWith("//")) {
    return null;
  }
  for (const prefix of GG_RELATIVE_PREFIXES) {
    if (trimmed.startsWith(prefix)) {
      return ORIGIN_GG;
    }
  }
  for (const prefix of LEGIS_RELATIVE_PREFIXES) {
    if (trimmed.startsWith(prefix)) {
      return ORIGIN_LEGIS;
    }
  }
  return null;
}

/**
 * Validate and resolve an internal fetch URL against the strict Glass Government
 * HTTPS origin allowlist (`glassgovernment.org` and `legis.glassgovernment.org`).
 */
export function assertAllowedFetchUrl(url: string): URL {
  const trimmed = (url ?? "").trim();
  if (!trimmed) {
    throw new Error("Refused empty fetch URL.");
  }

  let parsed: URL;
  if (trimmed.startsWith("/")) {
    const origin = resolveRelativeFetchOrigin(trimmed);
    if (!origin) {
      throw new Error(`Refused non-allowlisted relative fetch path: ${trimmed}`);
    }
    parsed = new URL(trimmed, origin);
  } else {
    try {
      parsed = new URL(trimmed);
    } catch {
      throw new Error(`Refused malformed fetch URL: ${trimmed}`);
    }
  }

  if (parsed.protocol !== "https:") {
    throw new Error(`Refused non-HTTPS fetch URL: ${parsed.protocol}`);
  }
  if (parsed.username || parsed.password) {
    throw new Error("Refused fetch URL containing embedded credentials.");
  }
  if (parsed.port) {
    throw new Error(`Refused fetch URL with non-standard port: ${parsed.port}`);
  }

  const host = parsed.hostname.toLowerCase();
  if (host !== "glassgovernment.org" && host !== "legis.glassgovernment.org") {
    throw new Error(`Refused non-allowlisted fetch host: ${host}`);
  }

  return parsed;
}

/**
 * Validate a direct Legistar Web API URL, strictly permitting only
 * `https://webapi.legistar.com/v1/...` when the opt-in fallback is enabled.
 */
export function assertAllowedDirectLegistarUrl(url: string): URL {
  const trimmed = (url ?? "").trim();
  if (!trimmed) {
    throw new Error("Refused empty direct Legistar URL.");
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error(`Refused malformed direct Legistar URL: ${trimmed}`);
  }

  if (parsed.protocol !== "https:") {
    throw new Error(`Refused non-HTTPS direct Legistar URL: ${parsed.protocol}`);
  }
  if (parsed.username || parsed.password) {
    throw new Error("Refused direct Legistar URL containing embedded credentials.");
  }
  if (parsed.port) {
    throw new Error(`Refused direct Legistar URL with non-standard port: ${parsed.port}`);
  }

  const host = parsed.hostname.toLowerCase();
  if (host !== "webapi.legistar.com") {
    throw new Error(`Refused non-allowlisted direct Legistar host: ${host}`);
  }
  if (!parsed.pathname.startsWith("/v1/") || parsed.pathname.length <= 4) {
    throw new Error(`Refused non-v1 direct Legistar path: ${parsed.pathname}`);
  }

  return parsed;
}

/**
 * Resolve a library or feed path/URL against `ORIGIN_GG` and validate it.
 */
export function resolveLibraryUrl(pathOrUrl: string): string {
  const trimmed = (pathOrUrl ?? "").trim();
  if (!trimmed) {
    throw new Error("Refused empty library URL.");
  }
  if (trimmed.startsWith("/") && !trimmed.startsWith("//")) {
    return assertAllowedFetchUrl(new URL(trimmed, ORIGIN_GG).toString()).toString();
  }
  return assertAllowedFetchUrl(trimmed).toString();
}

/**
 * Resolve a Legiskit path/URL against `ORIGIN_LEGIS` and validate it.
 */
export function resolveLegisUrl(pathOrUrl: string): string {
  const trimmed = (pathOrUrl ?? "").trim();
  if (!trimmed) {
    throw new Error("Refused empty Legiskit URL.");
  }
  if (trimmed.startsWith("/") && !trimmed.startsWith("//")) {
    return assertAllowedFetchUrl(new URL(trimmed, ORIGIN_LEGIS).toString()).toString();
  }
  return assertAllowedFetchUrl(trimmed).toString();
}

/**
 * Check whether an external link is safe to hand off to the system browser or mail app.
 */
export function isAllowedExternalUrl(url: string): boolean {
  const trimmed = (url ?? "").trim();
  if (!trimmed) {
    return false;
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return false;
  }

  if (parsed.protocol === "mailto:") {
    if (parsed.search || parsed.hash) {
      return false;
    }
    const addr = decodeURIComponent(parsed.pathname).trim().toLowerCase();
    return ALLOWED_MAILTO_ADDRESSES.has(addr);
  }

  if (parsed.protocol !== "https:") {
    return false;
  }
  if (parsed.username || parsed.password || parsed.port) {
    return false;
  }

  const host = parsed.hostname.toLowerCase();
  return ALLOWED_EXTERNAL_DOMAINS.some((domain) => matchesDomain(host, domain));
}
