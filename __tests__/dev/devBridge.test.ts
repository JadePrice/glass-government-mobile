import {
  executeBridgeCommand,
  isLoopbackBridgeUrl,
  type BridgeContext,
} from "../../src/dev/devBridge";

function mockCtx(over: Partial<BridgeContext> = {}): BridgeContext {
  let route = "/library";
  let theme = {
    mode: "light" as const,
    palette: "default" as const,
    textScale: 1.15,
    isDark: false,
  };
  return {
    getRoute: () => route,
    navigate: (p) => {
      route = p;
    },
    getTheme: () => theme,
    setTheme: (next) => {
      theme = { ...theme, ...next } as typeof theme;
    },
    getDbCounts: async () => ({ records: 489, meetings: 12, favorites: 3 }),
    search: async (q) => [{ kind: "record", key: "doc-1", title: `Match for ${q}` }],
    listRecords: async () => [{ slug: "doc-1", title: "Doc 1", agency: "City of Madison" }],
    listMeetings: async () => [{ event_id: "101", body: "Common Council", date: "2026-12-22" }],
    runSelfTest: async () => [{ id: "manifest", label: "Records feed", status: "pass", detail: "ok" }],
    ...over,
  };
}

describe("isLoopbackBridgeUrl", () => {
  it("allows only ws://127.0.0.1 and ws://localhost", () => {
    expect(isLoopbackBridgeUrl("ws://127.0.0.1:8765")).toBe(true);
    expect(isLoopbackBridgeUrl("ws://localhost:8765")).toBe(true);
    expect(isLoopbackBridgeUrl("wss://127.0.0.1:8765")).toBe(false);
    expect(isLoopbackBridgeUrl("ws://example.com:8765")).toBe(false);
    expect(isLoopbackBridgeUrl("http://127.0.0.1:8765")).toBe(false);
  });
});

describe("executeBridgeCommand", () => {
  it("handles ping, getState, navigate, setTheme, search, and runSelfTest", async () => {
    const ctx = mockCtx();
    expect(await executeBridgeCommand({ id: "1", cmd: "ping" }, ctx)).toMatchObject({
      id: "1",
      ok: true,
      result: { pong: true },
    });

    const state = await executeBridgeCommand({ id: "2", cmd: "getState" }, ctx);
    expect(state).toMatchObject({
      id: "2",
      ok: true,
      result: { route: "/library", db: { records: 489, meetings: 12, favorites: 3 } },
    });

    expect(
      await executeBridgeCommand({ id: "3", cmd: "navigate", args: { path: "/meetings" } }, ctx),
    ).toEqual({ id: "3", ok: true, result: { navigated: "/meetings" } });
    expect(ctx.getRoute()).toBe("/meetings");

    expect(
      await executeBridgeCommand(
        { id: "4", cmd: "navigate", args: { path: "https://evil.example" } },
        ctx,
      ),
    ).toMatchObject({ id: "4", ok: false });

    expect(
      await executeBridgeCommand(
        { id: "5", cmd: "setTheme", args: { palette: "colorblind", textScale: 1.3 } },
        ctx,
      ),
    ).toMatchObject({ id: "5", ok: true, result: { palette: "colorblind", textScale: 1.3 } });

    expect(
      await executeBridgeCommand({ id: "6", cmd: "search", args: { query: "ALPR" } }, ctx),
    ).toMatchObject({ id: "6", ok: true, result: { count: 1 } });

    expect(await executeBridgeCommand({ id: "7", cmd: "runSelfTest" }, ctx)).toMatchObject({
      id: "7",
      ok: true,
      result: { results: [{ id: "manifest", status: "pass" }] },
    });

    expect(await executeBridgeCommand({ id: "8", cmd: "unknown" }, ctx)).toMatchObject({
      id: "8",
      ok: false,
    });
  });
});
