# Developer Test Bridge

An **LLM-agnostic, localhost-only** test bridge (`ws://127.0.0.1:8765` + `http://127.0.0.1:8766`) that lets any agent or script (Claude, OpenCode, Antigravity, Codex, or CI helpers) inspect and drive a running build of Glass Government Mobile without macOS Screen Recording or Accessibility permissions.

## Security & Privacy Posture

- **Not in store builds:** The bridge exists only in development builds (`__DEV__`) or in a test build made with `EXPO_PUBLIC_GG_DEV_BRIDGE=1` set at build time (`src/dev/bridgeAvailable.ts`). Elsewhere the Developer testing section is hidden and no socket is ever opened. `.github/workflows/release.yml` forces the variable empty and fails if a `.env` file sets it.
- **Off by default:** The bridge does not open any socket until you explicitly enable **Settings → Developer testing → Developer bridge**.
- **Loopback only:** `isLoopbackBridgeUrl()` in `src/dev/devBridge.ts` restricts connections strictly to `ws://127.0.0.1:<port>` or `ws://localhost:<port>`.
- **Strict command allowlist:** `executeBridgeCommand()` accepts only the documented read/navigation/test commands below; arbitrary code execution is not supported.

## Quick Start

1. Use a development build (`npx expo run:android` / `npx expo run:ios`), or build a release-mode test build with the flag:

   ```bash
   EXPO_PUBLIC_GG_DEV_BRIDGE=1 npx expo run:android --variant release
   ```

   Never hand that build to testers or upload it to a store.

2. Start the local bridge daemon on your Mac:

   ```bash
   node tools/dev-bridge.mjs serve
   ```

3. In the app, open **Settings → Developer testing** and turn on **Developer bridge**. The status line updates to `Connected to localhost`.

4. Discover the command schema or run commands from any terminal or agent:

   ```bash
   node tools/dev-bridge.mjs schema
   node tools/dev-bridge.mjs status
   node tools/dev-bridge.mjs call ping
   node tools/dev-bridge.mjs call getState
   node tools/dev-bridge.mjs call navigate '{"path":"/meetings"}'
   node tools/dev-bridge.mjs call setTheme '{"palette":"colorblind","textScale":1.3}'
   node tools/dev-bridge.mjs call search '{"query":"ALPR","scope":"all"}'
   node tools/dev-bridge.mjs call runSelfTest
   ```

Any HTTP client can also `POST http://127.0.0.1:8766/call` with `{"cmd":"<name>","args":{...}}`.

## Commands

| Command | Arguments | Returns |
|---|---|---|
| `ping` | `{}` | `{ pong: true, ts }` |
| `getState` | `{}` | `{ route, theme, db: { records, meetings, favorites } }` |
| `navigate` | `{ path: string }` (must start with `/`) | `{ navigated: path }` |
| `setTheme` | `{ mode?, palette?, textScale? }` | Updated theme object |
| `search` | `{ query: string, scope?: "all" \| "library" \| "meetings" }` | `{ count, hits }` (up to 20) |
| `listRecords` | `{ limit?: number }` (max 50) | `{ count, records }` |
| `listMeetings` | `{ jurisdiction?: "madison" \| "dane" }` | `{ count, meetings }` (up to 20) |
| `runSelfTest` | `{}` | `{ results: CheckResult[] }` |

## Files

- `src/dev/devBridge.ts` — loopback URL guard and command executor
- `src/dev/DevBridgeProvider.tsx` — React context, WebSocket client, and `sync_meta` persistence (`pref_dev_bridge`)
- `tools/dev-bridge.mjs` — zero-dependency Node.js WebSocket + HTTP CLI daemon
- `__tests__/dev/devBridge.test.ts` — unit tests for URL guard and command allowlist
