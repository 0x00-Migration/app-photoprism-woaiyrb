// @ts-nocheck
/// <reference types="@acde/api/app" />
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { createServer } from "node:net";
import { delimiter, join } from "node:path";

const runtimeDir = join(import.meta.dir, "..", "runtime");
const binDir = join(runtimeDir, "bin");
const binaryPath = join(binDir, "photoprism");
const publicDir = join(import.meta.dir, "..", "public");
const actionScriptPath = join(publicDir, "dopame", "actions.js");

const dataDir = process.env.ACDE_APP_DATA ?? join(process.cwd(), ".photoprism-data");
const storageDir = join(dataDir, "storage");
const originalsDir = join(dataDir, "originals");
const importDir = join(dataDir, "import");
const databasePath = join(storageDir, "photoprism.db");

const adminUser = "admin";
const adminPassword = "photoprism";
const upstreamHost = "127.0.0.1";
let upstreamPort = 0;
let upstreamReady = false;
let child = null;

function ensureDataDirs() {
  mkdirSync(storageDir, { recursive: true });
  mkdirSync(originalsDir, { recursive: true });
  mkdirSync(importDir, { recursive: true });
}

function findFreePort() {
  return new Promise((resolve, reject) => {
    const probe = createServer();
    probe.once("error", reject);
    probe.listen(0, upstreamHost, () => {
      const address = probe.address();
      if (address && typeof address === "object") {
        const port = address.port;
        probe.close(() => resolve(port));
      } else {
        reject(new Error("could not find a free loopback port"));
      }
    });
  });
}

function stopUpstream() {
  if (child && child.exitCode === null) {
    child.kill("SIGTERM");
  }
  child = null;
  upstreamReady = false;
}

async function startUpstream() {
  if (!existsSync(binaryPath)) {
    throw new Error(`PhotoPrism binary not found: ${binaryPath}`);
  }

  upstreamPort = await findFreePort();
  const args = ["start"];

  const env = {
    ...process.env,
    LD_LIBRARY_PATH: [join(runtimeDir, "lib"), process.env.LD_LIBRARY_PATH].filter(Boolean).join(":"),
    PATH: [...new Set([binDir, process.env.PATH ?? ""])].join(delimiter),
    PERL5LIB: join(runtimeDir, "share", "perl5"),
    PHOTOPRISM_HTTP_HOST: upstreamHost,
    PHOTOPRISM_HTTP_PORT: String(upstreamPort),
    PHOTOPRISM_STORAGE_PATH: storageDir,
    PHOTOPRISM_ORIGINALS_PATH: originalsDir,
    PHOTOPRISM_IMPORT_PATH: importDir,
    PHOTOPRISM_DATABASE_DRIVER: "sqlite",
    PHOTOPRISM_DATABASE_DSN: databasePath,
    PHOTOPRISM_ASSETS_PATH: join(runtimeDir, "assets"),
    PHOTOPRISM_AUTH_MODE: "password",
    PHOTOPRISM_ADMIN_USER: adminUser,
    PHOTOPRISM_ADMIN_PASSWORD: adminPassword,
    PHOTOPRISM_SITE_URL: "http://acde.local/",
    PHOTOPRISM_DISABLE_TLS: "true",
    PHOTOPRISM_LOG_LEVEL: "info",
  };

  child = spawn(binaryPath, args, { env, cwd: dataDir, stdio: ["ignore", "pipe", "pipe"] });
  child.stdout.on("data", (chunk) => console.log(`[photoprism] ${chunk}`));
  child.stderr.on("data", (chunk) => console.error(`[photoprism] ${chunk}`));
  child.on("exit", (code, signal) => {
    console.error(`[photoprism] exited code=${code} signal=${signal}`);
    child = null;
    upstreamReady = false;
  });

  const deadline = Date.now() + 60_000;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`http://${upstreamHost}:${upstreamPort}/api/v1/status`);
      if (res.ok) {
        upstreamReady = true;
        return;
      }
    } catch {}
    await new Promise((resolve) => setTimeout(resolve, 400));
  }
  throw new Error("PhotoPrism did not become ready in time");
}

function cleanHeaders(headers, keepHost = false) {
  const out = new Headers(headers);
  for (const name of ["connection", "keep-alive", "upgrade", "proxy-connection", "transfer-encoding", "content-encoding"]) {
    out.delete(name);
  }
  if (!keepHost) {
    out.set("host", `${upstreamHost}:${upstreamPort}`);
  }
  return out;
}

async function proxyRequest(req, url) {
  const target = `http://${upstreamHost}:${upstreamPort}${url.pathname}${url.search}`;
  const init = { method: req.method, headers: cleanHeaders(req.headers) };
  if (req.method !== "GET" && req.method !== "HEAD" && req.body) {
    init.body = req.body;
  }
  const upstream = await fetch(target, init);
  return new Response(upstream.body, {
    status: upstream.status,
    statusText: upstream.statusText,
    headers: cleanHeaders(upstream.headers, true),
  });
}

function injectActionScript(html) {
  if (html.includes("/dopame/actions.js")) return html;
  const marker = "</head>";
  if (!html.includes(marker)) return html;
  const script = `<script type="module" src="/dopame/actions.js"></script>`;
  return html.replace(marker, `${script}${marker}`);
}

function fallbackPage() {
  const reason = process.platform !== "linux"
    ? "PhotoPrism 的运行时程序是 Linux x86_64 版，需要 Docker 构建后在 Dopame OS / Linux 上运行。"
    : !existsSync(binaryPath)
      ? "还没有构建 PhotoPrism 运行时，请先运行 scripts/build-runtime.sh。"
      : "PhotoPrism 正在启动，请稍候。";
  const html = `<!doctype html>
<html lang="zh-CN">
  <head>
    <meta charset="utf-8" />
    <title>PhotoPrism</title>
  </head>
  <body style="font: 16px/1.6 system-ui, sans-serif; margin: 0; padding: 32px; background: #f6f5fa; color: #1f1d26">
    <h1>PhotoPrism</h1>
    <p>${reason}</p>
  </body>
</html>`;
  return new Response(html, { headers: { "content-type": "text/html; charset=utf-8" } });
}

function requestUrl(req) {
  if (req.url.startsWith("http://") || req.url.startsWith("https://")) {
    return new URL(req.url);
  }
  return new URL(req.url, "http://acde.local");
}

function connectUpstreamSocket(ws) {
  const client = new WebSocket(`ws://${upstreamHost}:${upstreamPort}${ws.data.path}`);
  ws.data.client = client;
  ws.data.pending = [];
  client.onopen = () => {
    for (const message of ws.data.pending) client.send(message);
    ws.data.pending = [];
  };
  client.onmessage = (event) => {
    try {
      ws.send(event.data);
    } catch {}
  };
  client.onclose = () => {
    try {
      ws.close();
    } catch {}
  };
  client.onerror = () => {
    try {
      ws.close();
    } catch {}
  };
}

ensureDataDirs();
try {
  if (process.platform !== "linux") {
    throw new Error("PhotoPrism runtime is Linux-only");
  }
  await startUpstream();
} catch (err) {
  console.error(`[photoprism] cannot start upstream: ${err}`);
}

process.on("SIGTERM", () => stopUpstream());
process.on("SIGINT", () => stopUpstream());

Bun.serve({
  port: Number(process.env.PORT ?? 3000),
  fetch(req, server) {
    const url = requestUrl(req);
    const upgrade = req.headers.get("upgrade")?.toLowerCase();

    if (url.pathname === "/dopame/actions.js") {
      if (!existsSync(actionScriptPath)) return new Response("not found", { status: 404 });
      return new Response(readFileSync(actionScriptPath), {
        headers: { "content-type": "text/javascript; charset=utf-8" },
      });
    }

    if (upgrade === "websocket" && upstreamReady && server.upgrade(req, { data: { path: url.pathname + url.search } })) {
      return;
    }

    if (!upstreamReady) return fallbackPage();

    return proxyRequest(req, url).then((res) => {
      const type = res.headers.get("content-type") ?? "";
      if ((req.method === "GET" || req.method === "HEAD") && type.includes("text/html")) {
        return res.text().then((html) => {
          const headers = cleanHeaders(res.headers, true);
          headers.delete("content-length");
          return new Response(injectActionScript(html), {
            status: res.status,
            statusText: res.statusText,
            headers,
          });
        });
      }
      return res;
    });
  },
  websocket: {
    open(ws) {
      if (upstreamReady) connectUpstreamSocket(ws);
      else ws.close();
    },
    message(ws, message) {
      if (ws.data.client) {
        try {
          if (ws.data.client.readyState === WebSocket.OPEN) ws.data.client.send(message);
          else if (ws.data.client.readyState === WebSocket.CONNECTING) ws.data.pending.push(message);
        } catch {}
      }
    },
    close(ws) {
      if (ws.data.client) {
        try {
          ws.data.client.close();
        } catch {}
      }
    },
    drain(ws) {
      if (ws.data.client) {
        try {
          ws.data.client.resume?.();
        } catch {}
      }
    },
  },
});
