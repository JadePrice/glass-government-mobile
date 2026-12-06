/**
 * Page citations and search wording, after the web PDF module
 * (showPageCite, citeFailed, the find counter). The app has no passage
 * resolver offline, so a search hit cites its page with the web's fallback
 * note, exactly as the web does when its resolver can't be reached.
 */
import type { PageTextEntry } from "../../types/contracts";
import { CITE_PAGE_FALLBACK, CITE_UNRESOLVED } from "./messages";

export interface PageCite {
  title: string;
  reference: string | null;
  note: string | null;
  /** What a screen reader hears when the panel opens. */
  announcement: string;
}

export function pageReference(page: PageTextEntry | undefined | null): string | null {
  const ref = page?.cite && (page.cite as { reference?: unknown }).reference;
  return typeof ref === "string" && ref.trim() ? ref : null;
}

/** Cite a page; `fromPassage` when the reader asked for a passage (a search hit). */
export function citePage(
  pageNumber: number,
  page: PageTextEntry | undefined | null,
  fromPassage: boolean,
  recordCitation?: string | null,
): PageCite {
  const title = `Citation for page ${pageNumber}`;
  const pageRef = pageReference(page);
  const fallbackCitation = typeof recordCitation === "string" && recordCitation.trim() ? recordCitation.trim() : null;
  const reference = pageRef ?? (fallbackCitation ? `${fallbackCitation} (p. ${pageNumber})` : null);
  if (!reference) return { title, reference: null, note: CITE_UNRESOLVED, announcement: CITE_UNRESOLVED };
  if (fromPassage) {
    return { title, reference, note: CITE_PAGE_FALLBACK, announcement: `Exact passage unavailable; citing page ${pageNumber}` };
  }
  return { title, reference, note: null, announcement: `${title} ready` };
}

export function searchStatus(index: number, total: number): string {
  if (total <= 0) return "No matches";
  return `${index + 1} of ${total} ${total === 1 ? "page" : "pages"}`;
}
