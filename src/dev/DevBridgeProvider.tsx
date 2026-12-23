import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { AccessibilityInfo } from "react-native";
import { appVersionLabel } from "../appInfo";
import { readAloudController } from "../audio/readAloudController";
import { getAppDb } from "../data/db";
import { wipeAllLocalData } from "../data/dossiers";
import { defaultFileStore } from "../data/files";
import {
  LEGIS_API_BASE,
  listMeetings,
  STATIC_JURISDICTIONS_URL,
  STATIC_MEETINGS_URL,
  UPSTREAM_MEETINGS_ICS_URL,
} from "../data/legisSync";
import { listRecords, MANIFEST_URL } from "../data/roomSync";
import { sha256Text } from "../data/textHash";
import { openRoute } from "../reader/nav";
import { searchAll } from "../search/fts";
import { runSelfTest } from "../selftest/selfTest";
import { TOUCH_TARGET_MIN, useTheme } from "../theme/ThemeContext";
import {
  DEFAULT_DEV_BRIDGE_URL,
  executeBridgeCommand,
  isLoopbackBridgeUrl,
  type BridgeContext,
  type BridgeRequest,
  type BridgeStatus,
} from "./devBridge";
import { DEV_BRIDGE_AVAILABLE } from "./bridgeAvailable";

const PREF_DEV_BRIDGE_KEY = "pref_dev_bridge";

export interface DevBridgeContextValue {
  enabled: boolean;
  status: BridgeStatus;
  url: string;
  setEnabled: (next: boolean) => void;
}

const DevBridgeContext = createContext<DevBridgeContextValue>({
  enabled: false,
  status: "off",
  url: DEFAULT_DEV_BRIDGE_URL,
  setEnabled: () => {},
});

function readPathnameSafe(): string {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const router = require("expo-router") as { usePathname?: () => string };
    return typeof router?.usePathname === "function" ? router.usePathname() || "/" : "/";
  } catch {
    return "/";
  }
}

/**
 * In builds without the bridge (store builds), render children with the default
 * "off" context: no stored preference is read and no socket is ever opened.
 */
export function DevBridgeProvider({ children }: { children: React.ReactNode }) {
  if (!DEV_BRIDGE_AVAILABLE) {
    return <>{children}</>;
  }
  return <ActiveDevBridgeProvider>{children}</ActiveDevBridgeProvider>;
}

function ActiveDevBridgeProvider({ children }: { children: React.ReactNode }) {
  const { mode, palette, textScale, isDark, setMode, setPalette, setTextScale } = useTheme();
  const [enabled, setEnabledState] = useState(false);
  const [status, setStatus] = useState<BridgeStatus>("off");
  const wsRef = useRef<WebSocket | null>(null);
  const pathname = readPathnameSafe();

  useEffect(() => {
    let active = true;
    void getAppDb()
      .then((db) =>
        db.getFirstAsync<{ value: string }>(
          "SELECT value FROM sync_meta WHERE key = ?",
          [PREF_DEV_BRIDGE_KEY],
        ),
      )
      .then((row) => {
        if (active && row?.value === "1") {
          setEnabledState(true);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const setEnabled = useCallback((next: boolean) => {
    setEnabledState(next);
    void getAppDb()
      .then((db) =>
        db.runAsync(
          `INSERT INTO sync_meta (key, value, updated_at) VALUES (?, ?, ?)
           ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
          [PREF_DEV_BRIDGE_KEY, next ? "1" : "0", new Date().toISOString()],
        ),
      )
      .catch(() => {});
  }, []);

  const ctxRef = useRef<BridgeContext | null>(null);
  ctxRef.current = {
    getRoute: () => pathname,
    navigate: (path) => openRoute(path),
    getTheme: () => ({ mode, palette, textScale, isDark }),
    setTheme: (next) => {
      if (next.mode) setMode(next.mode);
      if (next.palette) setPalette(next.palette);
      if (typeof next.textScale === "number") setTextScale(next.textScale);
    },
    getDbCounts: async () => {
      const db = await getAppDb();
      const [rec, meet, fav] = await Promise.all([
        db.getFirstAsync<{ cnt: number }>("SELECT COUNT(*) AS cnt FROM records").catch(() => null),
        db.getFirstAsync<{ cnt: number }>("SELECT COUNT(*) AS cnt FROM meetings").catch(() => null),
        db.getFirstAsync<{ cnt: number }>("SELECT COUNT(*) AS cnt FROM favorites").catch(() => null),
      ]);
      return {
        records: Number(rec?.cnt ?? 0),
        meetings: Number(meet?.cnt ?? 0),
        favorites: Number(fav?.cnt ?? 0),
      };
    },
    search: async (query, scope = "all") => {
      const db = await getAppDb();
      return searchAll(db, { query, scope, limit: 20 });
    },
    listRecords: async (limit = 10) => {
      const db = await getAppDb();
      const rows = await listRecords(db);
      return rows.slice(0, limit).map((r) => ({ slug: r.slug, title: r.title, agency: r.agency }));
    },
    listMeetings: async (jurisdiction = "madison") => {
      const db = await getAppDb();
      const rows = await listMeetings(db, { jurisdiction });
      return rows.map((m) => ({ event_id: m.event_id, body: m.body, date: m.date }));
    },
    runSelfTest: async () => {
      const db = await getAppDb();
      return runSelfTest({
        fetchImpl: (...args) => fetch(...args),
        manifestUrl: MANIFEST_URL,
        meetingsUrl: STATIC_MEETINGS_URL,
        jurisdictionsUrl: STATIC_JURISDICTIONS_URL,
        meetingsIcsUrl: UPSTREAM_MEETINGS_ICS_URL,
        liveUpcomingUrl: `${LEGIS_API_BASE}/upcoming?jurisdiction=madison&registration=0`,
        sha256Text: (t) => sha256Text(t),
        localCatalog: async () => {
          const count = await db.getFirstAsync<{ cnt: number }>("SELECT COUNT(*) AS cnt FROM records");
          const sha = await db.getFirstAsync<{ value: string }>(
            "SELECT value FROM sync_meta WHERE key = ?",
            ["room_catalog_sha256"],
          );
          const saved = await db.getAllAsync<{
            slug: string;
            local_pdf_path: string | null;
            local_pdf_sha256: string | null;
          }>("SELECT slug, local_pdf_path, local_pdf_sha256 FROM records WHERE download_state = 'verified'");
          return {
            count: Number(count?.cnt ?? 0),
            syncedSha: sha?.value ? sha.value.trim().toLowerCase() : null,
            saved: (saved ?? [])
              .filter((r) => r.local_pdf_path && r.local_pdf_sha256)
              .map((r) => ({
                slug: r.slug,
                path: r.local_pdf_path as string,
                sha256: r.local_pdf_sha256 as string,
              })),
          };
        },
        hashFile: (uri) => defaultFileStore.hash(uri),
        scratchUri: async () => `${await defaultFileStore.recordsDir()}selftest-download.tmp`,
        download: (url, dest) => defaultFileStore.download(url, dest),
        remove: (uri) => defaultFileStore.remove(uri),
        pdfViewerAvailable: () => true,
        voiceCount: async () => (await readAloudController.getVoices()).length,
        appStoreCheck: async () => ({
          versionLabel: appVersionLabel() ?? null,
          bundleId: "org.glassgovernment.mobile",
          wipeAvailable: typeof wipeAllLocalData === "function",
        }),
        accessibilityCheck: async () => {
          const [sr, rm] = await Promise.all([
            AccessibilityInfo.isScreenReaderEnabled().catch(() => false),
            AccessibilityInfo.isReduceMotionEnabled().catch(() => false),
          ]);
          return {
            screenReaderEnabled: Boolean(sr),
            reduceMotionEnabled: Boolean(rm),
            textScale,
            minTouchTarget: TOUCH_TARGET_MIN,
          };
        },
      });
    },
  };

  useEffect(() => {
    if (!enabled || !isLoopbackBridgeUrl(DEFAULT_DEV_BRIDGE_URL)) {
      wsRef.current?.close();
      wsRef.current = null;
      setStatus("off");
      return;
    }

    let closed = false;
    let retryTimer: ReturnType<typeof setTimeout> | null = null;

    const connect = () => {
      if (closed) return;
      setStatus("connecting");
      try {
        const ws = new WebSocket(DEFAULT_DEV_BRIDGE_URL);
        wsRef.current = ws;

        ws.onopen = () => {
          if (closed) return;
          setStatus("connected");
        };
        ws.onmessage = (ev) => {
          if (closed || !ctxRef.current) return;
          void (async () => {
            try {
              const req = JSON.parse(String(ev.data)) as BridgeRequest;
              const res = await executeBridgeCommand(req, ctxRef.current!);
              ws.send(JSON.stringify(res));
            } catch {
              // Ignore malformed messages
            }
          })();
        };
        ws.onerror = () => {
          if (!closed) setStatus("error");
        };
        ws.onclose = () => {
          if (closed) return;
          setStatus("connecting");
          retryTimer = setTimeout(connect, 2500);
        };
      } catch {
        setStatus("error");
        retryTimer = setTimeout(connect, 2500);
      }
    };

    connect();

    return () => {
      closed = true;
      if (retryTimer) clearTimeout(retryTimer);
      wsRef.current?.close();
      wsRef.current = null;
    };
  }, [enabled]);

  const value = useMemo(
    () => ({ enabled, status, url: DEFAULT_DEV_BRIDGE_URL, setEnabled }),
    [enabled, status, setEnabled],
  );

  return <DevBridgeContext.Provider value={value}>{children}</DevBridgeContext.Provider>;
}

export function useDevBridge(): DevBridgeContextValue {
  return useContext(DevBridgeContext);
}
