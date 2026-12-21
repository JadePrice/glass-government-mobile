import type { CheckResult } from "../selftest/selfTest";
import type { PalettePref, ThemeMode } from "../theme/ThemeContext";

export const DEFAULT_DEV_BRIDGE_URL = "ws://127.0.0.1:8765";

export type BridgeStatus = "off" | "connecting" | "connected" | "error";

export interface BridgeRequest {
  id: string;
  cmd: string;
  args?: Record<string, unknown>;
}

export interface BridgeResponse {
  id: string;
  ok: boolean;
  result?: unknown;
  error?: string;
}

export interface BridgeContext {
  getRoute: () => string;
  navigate: (path: string) => void;
  getTheme: () => {
    mode: ThemeMode;
    palette: PalettePref;
    textScale: number;
    isDark: boolean;
  };
  setTheme: (next: {
    mode?: ThemeMode;
    palette?: PalettePref;
    textScale?: number;
  }) => void;
  getDbCounts: () => Promise<{
    records: number;
    meetings: number;
    favorites: number;
  }>;
  search: (query: string, scope?: "all" | "library" | "meetings") => Promise<unknown[]>;
  listRecords: (limit?: number) => Promise<Array<{ slug: string; title: string; agency: string }>>;
  listMeetings: (jurisdiction?: string) => Promise<Array<{ event_id: string; body: string; date: string }>>;
  runSelfTest: () => Promise<CheckResult[]>;
}

/**
 * Only allow loopback WebSocket URLs (`ws://127.0.0.1:<port>` or `ws://localhost:<port>`)
 * so the developer bridge can never connect to a remote server.
 */
export function isLoopbackBridgeUrl(raw: string): boolean {
  try {
    const parsed = new URL((raw ?? "").trim());
    if (parsed.protocol !== "ws:") return false;
    return parsed.hostname === "127.0.0.1" || parsed.hostname === "localhost";
  } catch {
    return false;
  }
}

export async function executeBridgeCommand(
  req: BridgeRequest,
  ctx: BridgeContext,
): Promise<BridgeResponse> {
  const id = typeof req.id === "string" ? req.id : String(req.id ?? "");
  const args = req.args ?? {};
  try {
    switch (req.cmd) {
      case "ping":
        return { id, ok: true, result: { pong: true, ts: new Date().toISOString() } };

      case "getState": {
        const db = await ctx.getDbCounts();
        return {
          id,
          ok: true,
          result: {
            route: ctx.getRoute(),
            theme: ctx.getTheme(),
            db,
          },
        };
      }

      case "navigate": {
        const path = typeof args.path === "string" ? args.path.trim() : "";
        if (!path.startsWith("/") || path.startsWith("//")) {
          return { id, ok: false, error: "navigate requires an internal path starting with /" };
        }
        ctx.navigate(path);
        return { id, ok: true, result: { navigated: path } };
      }

      case "setTheme": {
        const next: { mode?: ThemeMode; palette?: PalettePref; textScale?: number } = {};
        if (args.mode === "system" || args.mode === "light" || args.mode === "dark") {
          next.mode = args.mode;
        }
        if (args.palette === "default" || args.palette === "colorblind") {
          next.palette = args.palette;
        }
        if (typeof args.textScale === "number" && Number.isFinite(args.textScale)) {
          next.textScale = args.textScale;
        }
        ctx.setTheme(next);
        return { id, ok: true, result: ctx.getTheme() };
      }

      case "search": {
        const query = typeof args.query === "string" ? args.query.trim() : "";
        const scope =
          args.scope === "library" || args.scope === "meetings" ? args.scope : "all";
        const hits = query ? await ctx.search(query, scope) : [];
        return { id, ok: true, result: { count: hits.length, hits: hits.slice(0, 20) } };
      }

      case "listRecords": {
        const limit = typeof args.limit === "number" && args.limit > 0 ? Math.min(args.limit, 50) : 10;
        const rows = await ctx.listRecords(limit);
        return { id, ok: true, result: { count: rows.length, records: rows } };
      }

      case "listMeetings": {
        const jur = typeof args.jurisdiction === "string" ? args.jurisdiction : "madison";
        const rows = await ctx.listMeetings(jur);
        return { id, ok: true, result: { count: rows.length, meetings: rows.slice(0, 20) } };
      }

      case "runSelfTest": {
        const results = await ctx.runSelfTest();
        return { id, ok: true, result: { results } };
      }

      default:
        return { id, ok: false, error: `Unknown bridge command: ${String(req.cmd)}` };
    }
  } catch (err) {
    return {
      id,
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}
