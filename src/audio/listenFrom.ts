import type { PageTextEntry } from "../types/contracts";

/**
 * Paragraphs of a page's text, for "Listen from here". OCR text marks
 * paragraphs with blank lines; a page with none (one long block of short
 * lines) is cut every LINES_PER_CHUNK lines so there is still somewhere to
 * start other than the top.
 */
const LINES_PER_CHUNK = 6;

export function splitParagraphs(text: string): string[] {
  const t = (text ?? "").replace(/\r\n?/g, "\n").trim();
  if (!t) return [];
  const paras = t.split(/\n[ \t]*\n+/).map((p) => p.trim()).filter(Boolean);
  if (paras.length > 1) return paras;
  const lines = t.split("\n");
  if (lines.length <= LINES_PER_CHUNK + 2) return [t];
  const out: string[] = [];
  for (let i = 0; i < lines.length; i += LINES_PER_CHUNK) {
    const chunk = lines.slice(i, i + LINES_PER_CHUNK).join("\n").trim();
    if (chunk) out.push(chunk);
  }
  return out;
}

/**
 * The document's pages with page `pageN` starting at paragraph `paragraph`
 * (earlier paragraphs dropped). Other pages are unchanged, so page numbers
 * and the page count stay the document's own.
 */
export function pagesStartingAt(pages: PageTextEntry[], pageN: number, paragraph: number): PageTextEntry[] {
  if (paragraph <= 0) return pages;
  return pages.map((p) => {
    if (p.n !== pageN) return p;
    const paras = splitParagraphs(p.text);
    return { ...p, text: paras.slice(Math.min(paragraph, paras.length - 1)).join("\n\n") };
  });
}
