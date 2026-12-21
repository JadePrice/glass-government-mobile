#!/usr/bin/env node
/**
 * Localhost-only Developer Bridge for testing Glass Government Mobile.
 *
 * Usage:
 *   node tools/dev-bridge.mjs serve                  # start WS (127.0.0.1:8765) + CLI HTTP (127.0.0.1:8766)
 *   node tools/dev-bridge.mjs status                 # check if an app client is connected
 *   node tools/dev-bridge.mjs call ping              # ping the running app
 *   node tools/dev-bridge.mjs call getState          # inspect current route, theme, and DB counts
 *   node tools/dev-bridge.mjs call navigate '{"path":"/meetings"}'
 *   node tools/dev-bridge.mjs call search '{"query":"ALPR"}'
 *   node tools/dev-bridge.mjs call runSelfTest
 */
import crypto from "node:crypto";
import http from "node:http";

const WS_PORT = Number(process.env.GG_BRIDGE_WS_PORT || 8765);
const CTL_PORT = Number(process.env.GG_BRIDGE_CTL_PORT || 8766);
const HOST = "127.0.0.1";

function encodeWsText(text) {
  const payload = Buffer.from(text, "utf8");
  const len = payload.length;
  let header;
  if (len < 126) {
    header = Buffer.from([0x81, len]);
  } else if (len < 65536) {
    header = Buffer.alloc(4);
    header[0] = 0x81;
    header[1] = 126;
    header.writeUInt16BE(len, 2);
  } else {
    header = Buffer.alloc(10);
    header[0] = 0x81;
    header[1] = 127;
    header.writeBigUInt64BE(BigInt(len), 2);
  }
  return Buffer.concat([header, payload]);
}

function createWsDecoder(onText, onClose) {
  let buf = Buffer.alloc(0);
  return (chunk) => {
    buf = Buffer.concat([buf, chunk]);
    while (buf.length >= 2) {
      const b0 = buf[0];
      const b1 = buf[1];
      const opcode = b0 & 0x0f;
      const masked = (b1 & 0x80) !== 0;
      let len = b1 & 0x7f;
      let offset = 2;
      if (len === 126) {
        if (buf.length < 4) return;
        len = buf.readUInt16BE(2);
        offset = 4;
      } else if (len === 127) {
        if (buf.length < 10) return;
        len = Number(buf.readBigUInt64BE(2));
        offset = 10;
      }
      const maskLen = masked ? 4 : 0;
      if (buf.length < offset + maskLen + len) return;
      let payload = buf.subarray(offset + maskLen, offset + maskLen + len);
      if (masked) {
        const mask = buf.subarray(offset, offset + 4);
        const unmasked = Buffer.alloc(len);
        for (let i = 0; i < len; i++) unmasked[i] = payload[i] ^ mask[i % 4];
        payload = unmasked;
      }
      buf = buf.subarray(offset + maskLen + len);
      if (opcode === 0x8) {
        onClose();
        return;
      }
      if (opcode === 0x1 || opcode === 0x0) {
        onText(payload.toString("utf8"));
      }
    }
  };
}

function startServer() {
  let activeSocket = null;
  const pending = new Map();
  let seq = 0;

  const wsServer = http.createServer((_req, res) => {
    res.writeHead(426, { "Content-Type": "text/plain" });
    res.end("WebSocket endpoint");
  });

  wsServer.on("upgrade", (req, socket) => {
    const key = req.headers["sec-websocket-key"];
    if (!key) {
      socket.destroy();
      return;
    }
    const accept = crypto
      .createHash("sha1")
      .update(`${key}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`)
      .digest("base64");
    socket.write(
      [
        "HTTP/1.1 101 Switching Protocols",
        "Upgrade: websocket",
        "Connection: Upgrade",
        `Sec-WebSocket-Accept: ${accept}`,
        "",
        "",
      ].join("\r\n"),
    );

    if (activeSocket && !activeSocket.destroyed) {
      activeSocket.destroy();
    }
    activeSocket = socket;
    console.log(`[dev-bridge] app connected from ${socket.remoteAddress}`);

    const decode = createWsDecoder(
      (text) => {
        try {
          const msg = JSON.parse(text);
          const resolver = pending.get(msg.id);
          if (resolver) {
            pending.delete(msg.id);
            resolver.resolve(msg);
          }
        } catch {
          // Ignore malformed JSON
        }
      },
      () => {
        if (activeSocket === socket) activeSocket = null;
        socket.destroy();
      },
    );

    socket.on("data", decode);
    socket.on("close", () => {
      if (activeSocket === socket) {
        activeSocket = null;
        console.log("[dev-bridge] app disconnected");
      }
    });
    socket.on("error", () => {
      if (activeSocket === socket) activeSocket = null;
    });
  });

  const ctlServer = http.createServer((req, res) => {
    if (req.method === "GET" && req.url === "/status") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(
        JSON.stringify({
          listening: true,
          connected: Boolean(activeSocket && !activeSocket.destroyed),
          wsUrl: `ws://${HOST}:${WS_PORT}`,
        }),
      );
      return;
    }
    if (req.method === "POST" && req.url === "/call") {
      let body = "";
      req.on("data", (c) => (body += c));
      req.on("end", () => {
        if (!activeSocket || activeSocket.destroyed) {
          res.writeHead(503, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ ok: false, error: "No app connected. Enable Settings -> Developer bridge in the app." }));
          return;
        }
        let parsed;
        try {
          parsed = JSON.parse(body || "{}");
        } catch {
          res.writeHead(400, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ ok: false, error: "Invalid JSON body" }));
          return;
        }
        const id = `cmd-${++seq}`;
        const timer = setTimeout(() => {
          pending.delete(id);
          res.writeHead(504, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ id, ok: false, error: "Timed out waiting for app response" }));
        }, 30_000);
        pending.set(id, {
          resolve: (msg) => {
            clearTimeout(timer);
            res.writeHead(200, { "Content-Type": "application/json" });
            res.end(JSON.stringify(msg));
          },
        });
        activeSocket.write(encodeWsText(JSON.stringify({ id, cmd: parsed.cmd, args: parsed.args ?? {} })));
      });
      return;
    }
    res.writeHead(404);
    res.end();
  });

  wsServer.listen(WS_PORT, HOST, () => {
    console.log(`[dev-bridge] WS listening on ws://${HOST}:${WS_PORT}`);
  });
  ctlServer.listen(CTL_PORT, HOST, () => {
    console.log(`[dev-bridge] CLI control listening on http://${HOST}:${CTL_PORT}`);
  });
}

async function main() {
  const [, , sub = "serve", cmd, rawArgs] = process.argv;
  if (sub === "schema") {
    console.log(
      JSON.stringify(
        {
          wsUrl: `ws://${HOST}:${WS_PORT}`,
          ctlUrl: `http://${HOST}:${CTL_PORT}`,
          commands: {
            ping: {},
            getState: {},
            navigate: { path: "/meetings | /library | /search | /dossiers | /settings | /self-test | /record/<slug>" },
            setTheme: { mode: "system|light|dark", palette: "default|colorblind", textScale: "number" },
            search: { query: "string", scope: "all|library|meetings" },
            listRecords: { limit: "number" },
            listMeetings: { jurisdiction: "madison|dane" },
            runSelfTest: {},
          },
        },
        null,
        2,
      ),
    );
    return;
  }
  if (sub === "serve") {
    startServer();
    return;
  }
  if (sub === "status") {
    const res = await fetch(`http://${HOST}:${CTL_PORT}/status`);
    console.log(await res.text());
    return;
  }
  if (sub === "call") {
    if (!cmd) {
      console.error("Usage: node tools/dev-bridge.mjs call <cmd> [jsonArgs]");
      process.exit(2);
    }
    const args = rawArgs ? JSON.parse(rawArgs) : {};
    const res = await fetch(`http://${HOST}:${CTL_PORT}/call`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ cmd, args }),
    });
    const text = await res.text();
    console.log(text);
    if (!res.ok) process.exit(1);
    return;
  }
  console.error(`Unknown subcommand: ${sub}`);
  process.exit(2);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
