/**
 * Page navigation rules shared by the reader's renderers: deep-link parsing,
 * clamping, zoom steps and the wording announced to screen readers (the same
 * words as the web reader's status line).
 */

/**
 * A page target from a link: "5", "page-5" or "#page-5" (the web reader's
 * fragment). Anything else is null.
 */
export function parsePageTarget(raw: string | string[] | null | undefined): number | null {
  const value = Array.isArray(raw) ? raw[0] : raw;
  if (!value) return null;
  const m = /^#?(?:page-)?(\d{1,6})$/i.exec(String(value).trim());
  if (!m) return null;
  const n = Number.parseInt(m[1], 10);
  return n > 0 ? n : null;
}

export function clampPage(n: number, total: number): number {
  if (!Number.isFinite(n)) return 1;
  const max = total > 0 ? total : 1;
  return Math.min(max, Math.max(1, Math.round(n)));
}

export function pageLabel(n: number, total: number): string {
  return total > 0 ? `Page ${n} of ${total}` : `Page ${n}`;
}

/** Zoom steps for the + and - buttons (pinch zoom stays available too). */
export const ZOOM_STEPS = [1, 1.25, 1.5, 2, 3, 4] as const;

export function zoomIn(scale: number): number {
  for (const s of ZOOM_STEPS) if (s > scale + 0.001) return s;
  return ZOOM_STEPS[ZOOM_STEPS.length - 1];
}

export function zoomOut(scale: number): number {
  for (let i = ZOOM_STEPS.length - 1; i >= 0; i--) if (ZOOM_STEPS[i] < scale - 0.001) return ZOOM_STEPS[i];
  return ZOOM_STEPS[0];
}

export function zoomLabel(scale: number): string {
  return `${Math.round(scale * 100)} percent`;
}
