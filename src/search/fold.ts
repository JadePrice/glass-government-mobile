/**
 * Lowercase text without its accents, the way the search index stores it
 * (FTS5 unicode61 drops them), so "policía" and "policia" compare equal.
 */
export function fold(s: string): string {
  return (s ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
}
