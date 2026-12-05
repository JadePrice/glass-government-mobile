/**
 * Reader wording shared with the web engine, so a citation reads the same on
 * the phone as on the site. Checked against fixtures/reader-vectors.golden.json.
 */
export const CITE_PAGE_FALLBACK = "The exact passage could not be resolved here; this cites the page.";
export const CITE_UNRESOLVED = "This passage could not be resolved, so no citation is offered.";

/** Shown above any machine-read page text (web: read-aloud "Show page text"). */
export const MACHINE_TEXT_NOTICE = "Text read from the document by machine. It may have errors. The record is the document file.";
/** Always-visible footnote under Listen (web: read-aloud panel footnote). */
export const READ_ALOUD_NOTICE =
  "Machine-read aloud on your device. Voices vary by device. The record is the document file, not this audio.";
