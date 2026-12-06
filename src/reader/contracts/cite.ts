/**
 * Page citations and search wording, after the web PDF module
 * (showPageCite, citeFailed, the find counter). The app has no passage
 * resolver offline, so a search hit cites its page with the web's fallback
 * note, exactly as the web does when its resolver can't be reached.
 */
import type { PageTextEntry, RecordCitations } from "../../types/contracts";
import { CITE_PAGE_FALLBACK, CITE_UNRESOLVED } from "./messages";

export type CiteStyleId = "mla" | "chicago" | "apa";

/** Style tab labels, worded exactly as the website words them. */
export const CITE_STYLE_LABELS: Record<CiteStyleId, string> = {
  mla: "MLA 9th",
  chicago: "Chicago 17th",
  apa: "APA 7th",
};
const CITE_STYLE_ORDER: CiteStyleId[] = ["mla", "chicago", "apa"];

export interface CiteStyleText {
  id: CiteStyleId;
  label: string;
  text: string;
}

export interface PageCite {
  title: string;
  /** The text to show and copy: the first style, a page passage cite, or the single record citation. */
  reference: string | null;
  note: string | null;
  /** What a screen reader hears when the panel opens. */
  announcement: string;
  /** Citation styles the record offers, in tab order (MLA first). Empty when there are none. */
  styles: CiteStyleText[];
  /** The page on its own line, such as "Page 2 of 6". Null when no page applies. */
  pageLine: string | null;
}

/** What a record contributes to a citation. A bare string is the single `citation`. */
export type RecordCitationSource =
  | string
  | { citation?: string | null; citations?: RecordCitations | null }
  | null
  | undefined;

export function pageReference(page: PageTextEntry | undefined | null): string | null {
  const ref = page?.cite && (page.cite as { reference?: unknown }).reference;
  return typeof ref === "string" && ref.trim() ? ref : null;
}

function cleanText(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

/** The styles a record offers, in the website's order; styles the feed leaves out are left out. */
export function citationStyles(source: RecordCitationSource): CiteStyleText[] {
  if (!source || typeof source === "string") return [];
  const out: CiteStyleText[] = [];
  for (const id of CITE_STYLE_ORDER) {
    const text = cleanText(source.citations?.[id]);
    if (text) out.push({ id, label: CITE_STYLE_LABELS[id], text });
  }
  return out;
}

/** Styles first, then the single `citation` string an older feed carries. */
function resolveRecordCitation(source: RecordCitationSource): { styles: CiteStyleText[]; reference: string | null } {
  const styles = citationStyles(source);
  if (styles.length) return { styles, reference: styles[0].text };
  const single = typeof source === "string" ? cleanText(source) : cleanText(source?.citation);
  return { styles: [], reference: single };
}

/**
 * Cite a page; `fromPassage` when the reader asked for a passage (a search hit).
 * The page is its own line, not part of the citation text.
 */
export function citePage(
  pageNumber: number,
  page: PageTextEntry | undefined | null,
  fromPassage: boolean,
  record?: RecordCitationSource,
  totalPages?: number | null,
): PageCite {
  const title = `Citation for page ${pageNumber}`;
  const pageRef = pageReference(page);
  const resolved = pageRef ? { styles: [], reference: pageRef } : resolveRecordCitation(record);
  const pageLine = pageRef
    ? null
    : typeof totalPages === "number" && totalPages > 0
      ? `Page ${pageNumber} of ${totalPages}`
      : `Page ${pageNumber}`;
  if (!resolved.reference) {
    return { title, reference: null, note: CITE_UNRESOLVED, announcement: CITE_UNRESOLVED, styles: [], pageLine: null };
  }
  const base = { title, reference: resolved.reference, styles: resolved.styles, pageLine };
  if (fromPassage) {
    return { ...base, note: CITE_PAGE_FALLBACK, announcement: `Exact passage unavailable; citing page ${pageNumber}` };
  }
  return { ...base, note: null, announcement: `${title} ready` };
}

/** Cite the whole record, from the record screen; no page line. */
export function citeRecord(record: RecordCitationSource): PageCite {
  const title = "Citation";
  const resolved = resolveRecordCitation(record);
  if (!resolved.reference) {
    return { title, reference: null, note: CITE_UNRESOLVED, announcement: CITE_UNRESOLVED, styles: [], pageLine: null };
  }
  return { title, reference: resolved.reference, note: null, announcement: `${title} ready`, styles: resolved.styles, pageLine: null };
}

export function searchStatus(index: number, total: number): string {
  if (total <= 0) return "No matches";
  return `${index + 1} of ${total} ${total === 1 ? "page" : "pages"}`;
}
