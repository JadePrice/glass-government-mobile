import { assertAllowedFetchUrl } from "./allowlist";

export interface UpstreamFeedDescriptor {
  id: string;
  title: string;
  kind: "ics" | "atom" | "rss";
  url: string;
  summary: string;
}

export const WEBSITE_HOME_URL = "https://glassgovernment.org/";
export const WEBSITE_LIBRARY_URL = "https://glassgovernment.org/library/";

export const STATIC_UPSTREAM_FEEDS: readonly UpstreamFeedDescriptor[] = [
  {
    id: "madison-dane-meetings-ics",
    title: "Madison + Dane Watchlist Calendar (.ics)",
    kind: "ics",
    url: "https://glassgovernment.org/feeds/madison-dane-meetings.ics",
    summary: "Subscribe in Apple Calendar, Google Calendar, or Outlook.",
  },
  {
    id: "madison-dane-meetings-atom",
    title: "Madison + Dane Meetings Feed (Atom)",
    kind: "atom",
    url: "https://glassgovernment.org/feeds/madison-dane-meetings.atom",
    summary: "Atom feed of upcoming Madison and Dane County watched meetings.",
  },
  {
    id: "madison-dane-surveillance-ics",
    title: "Surveillance Agenda Calendar (.ics)",
    kind: "ics",
    url: "https://glassgovernment.org/feeds/madison-dane-surveillance.ics",
    summary: "Calendar subscription tracking ALPR and surveillance agenda items.",
  },
  {
    id: "madison-dane-surveillance-atom",
    title: "Surveillance Agenda Feed (Atom)",
    kind: "atom",
    url: "https://glassgovernment.org/feeds/madison-dane-surveillance.atom",
    summary: "Atom feed for surveillance agenda alerts.",
  },
  {
    id: "gg-site-rss",
    title: "Glass Government Site Feed (RSS)",
    kind: "rss",
    url: "https://glassgovernment.org/feed/",
    summary: "Published articles, investigations, and public record drops.",
  },
] as const;

export function slugifyFeedSegment(raw: string): string {
  return (raw ?? "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export function agendasAtomUrl(jurisdiction: string): string {
  const jur = slugifyFeedSegment(jurisdiction) || "madison";
  return assertAllowedFetchUrl(
    `https://legis.glassgovernment.org/legiskit/feeds/agendas/${encodeURIComponent(jur)}.atom`,
  ).toString();
}

export function bodyAtomUrl(jurisdiction: string, bodyName: string): string {
  const jur = slugifyFeedSegment(jurisdiction) || "madison";
  const bodySlug = slugifyFeedSegment(bodyName) || "common-council";
  return assertAllowedFetchUrl(
    `https://legis.glassgovernment.org/legiskit/feeds/body/${encodeURIComponent(jur)}/${encodeURIComponent(bodySlug)}.atom`,
  ).toString();
}

export function fileAtomUrl(jurisdiction: string, matterFile: string): string {
  const jur = slugifyFeedSegment(jurisdiction) || "madison";
  const fileSlug = slugifyFeedSegment(matterFile) || "file";
  return assertAllowedFetchUrl(
    `https://legis.glassgovernment.org/legiskit/feeds/file/${encodeURIComponent(jur)}/${encodeURIComponent(fileSlug)}.atom`,
  ).toString();
}
