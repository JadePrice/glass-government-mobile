/**
 * Navigation for the reader, through expo-router when it is present (it is
 * required lazily, as elsewhere in the app, so screens render in tests).
 */
type Router = { push: (path: string) => void; back: () => void; canGoBack?: () => boolean };

function router(): Router | null {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const mod = require("expo-router") as { router?: Router };
    return mod?.router ?? null;
  } catch {
    return null;
  }
}

export function readerPath(slug: string, page?: number | null): string {
  return `/read/${encodeURIComponent(slug)}${page && page > 0 ? `?page=${page}` : ""}`;
}

export function recordPath(slug: string, opts: { page?: number | null; mode?: "text" | "listen" } = {}): string {
  const q: string[] = [];
  if (opts.page && opts.page > 0) q.push(`page=${opts.page}`);
  if (opts.mode) q.push(`mode=${opts.mode}`);
  return `/record/${encodeURIComponent(slug)}${q.length ? `?${q.join("&")}` : ""}`;
}

export function openReader(slug: string, page?: number | null): void {
  router()?.push(readerPath(slug, page));
}

/** Any app route, e.g. "/settings". */
export function openRoute(path: string): void {
  router()?.push(path);
}

export function goBack(): void {
  const r = router();
  if (!r) return;
  if (typeof r.canGoBack === "function" && !r.canGoBack()) return;
  r.back();
}

/** Route params of the current screen, as strings. */
export function useRouteParams(): Record<string, string | undefined> {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const mod = require("expo-router") as {
      useLocalSearchParams?: () => Record<string, string | string[] | undefined>;
    };
    const raw = mod?.useLocalSearchParams?.() ?? {};
    const out: Record<string, string | undefined> = {};
    for (const [k, v] of Object.entries(raw)) out[k] = Array.isArray(v) ? v[0] : v;
    return out;
  } catch {
    return {};
  }
}

type FocusEffect = (cb: () => void | (() => void)) => void;

/** expo-router's useFocusEffect, or a no-op where it isn't available (tests). */
export const useFocusEffectSafe: FocusEffect = (() => {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const mod = require("expo-router") as { useFocusEffect?: FocusEffect };
    return typeof mod?.useFocusEffect === "function" ? mod.useFocusEffect : () => undefined;
  } catch {
    return () => undefined;
  }
})();
