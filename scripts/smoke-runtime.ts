// Run inside Linux: bun scripts/smoke-runtime.ts .acde/backend/src/server.js
import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, resolve, join } from "node:path";
import { existsSync } from "node:fs";
import { createServer } from "node:net";
import { runInNewContext } from "node:vm";
import WebSocket from "ws";

const root = resolve(import.meta.dir, "..");
const entry = resolve(process.argv[2] ?? join(root, "src/server.ts"));
const data = await mkdtemp(join(tmpdir(), "photoprism-smoke-"));
const probe = createServer();
await new Promise<void>((done) => probe.listen(0, "127.0.0.1", done));
const port = (probe.address() as { port: number }).port;
await new Promise<void>((done) => probe.close(() => done()));
const base = `http://127.0.0.1:${port}`;
const preload = join(dirname(entry), "acde-listen.js");
const sockets = join(data, "sockets");
await mkdir(sockets);
const socket = existsSync(preload) ? join(sockets, `${port}.sock`) : undefined;
const backend = Bun.spawn([process.execPath, ...(socket ? ["--preload", preload] : []), entry], {
  cwd: root,
  env: { ...process.env, ACDE_APP_DATA: data, ACDE_APP_SOCKETS: sockets, PORT: String(port) },
  stdout: "pipe", stderr: "pipe",
});
const output = new Response(backend.stdout).text();
const errors = new Response(backend.stderr).text();
const call = { signal: AbortSignal.timeout(180_000), progress() {} };

async function request(path: string, init: RequestInit = {}) {
  let url = new URL(path, base);
  for (let i = 0; i < 10; i++) {
    const res = await fetch(url, { ...init, unix: socket, redirect: "manual", signal: init.signal ?? call.signal });
    const location = res.headers.get("location");
    if (![301, 302, 303, 307, 308].includes(res.status) || !location) return res;
    url = new URL(location, url);
    assert.equal(url.origin, base, "redirect must remain in the application");
    if (res.status === 303 || ([301, 302].includes(res.status) && init.method === "POST")) init = { ...init, method: "GET", body: undefined };
  }
  throw new Error("too many redirects");
}

try {
  let ready = false;
  for (let i = 0; i < 180; i++) {
    try {
      const res = await request("/api/v1/status");
      ready = res.ok && (await res.json()).status === "operational";
      if (ready) break;
    } catch {}
    if (backend.exitCode !== null) break;
    await Bun.sleep(500);
  }
  assert(ready, "backend must become operational");
  assert.match(await (await request("/")).text(), /\/dopame\/actions\.js/);
  const actionResponse = await request("/dopame/actions.js");
  assert.equal(actionResponse.status, 200);
  const handlers = new Map<string, Function>();
  const fixture = await readFile(join(root, "scripts/fixtures/dopame-smoke.jpg"));
  runInNewContext((await actionResponse.text()).replace(/^import .* from "acde:(actions|fs)";\r?\n/gm, ""), {
    actions: { handle: (name: string, handler: Function) => handlers.set(name, handler) },
    fs: { readBytes: async (root: string, path: string) => {
      assert.equal(root, "pictures");
      assert.equal(path, "dopame-smoke.jpg");
      return { data: new Uint8Array(fixture) };
    } },
    fetch: request, Headers, FormData, Blob, URLSearchParams, crypto,
  });
  async function action(name: string, args: object) {
    const result = await handlers.get(name)!(args, call);
    assert.equal(result.ok, true, `${name}: ${JSON.stringify(result)}`);
    return result.output;
  }
  await action("login_admin", {});
  console.log("PASS: runtime startup, HTML injection, administrator action login");
  const album = await action("create_album", { title: "Dopame smoke album" });
  const uploaded = await action("upload_photos", { root: "pictures", paths: ["dopame-smoke.jpg"], albums: [album.uid] });
  assert.equal(uploaded.uploaded, 1);
  let results;
  for (let i = 0; i < 90; i++) {
    results = await action("search_photos", { query: "dopamesmoke", date: "2026-12-07" });
    if (results.count > 0) break;
    await Bun.sleep(1000);
  }
  if (results.count !== 1) {
    console.error("Indexed fixture diagnostic:", JSON.stringify(await action("search_photos", {})));
    console.error("Date filter diagnostic:", JSON.stringify(await action("search_photos", { date: "2026-12-07" })));
  }
  assert.equal(results.count, 1, "uploaded fixture must match keyword and EXIF date");
  const photo = results.photos[0];
  assert.match(photo.TakenAtLocal ?? photo.TakenAt, /^2026-12-07/);
  const wrongDate = await action("search_photos", { query: "dopamesmoke", date: "2026-12-08" });
  assert.equal(wrongDate.count, 0);
  const albumPhotos = await action("search_photos", { query: `album:${album.uid}` });
  assert(albumPhotos.photos.some((item: any) => item.UID === photo.UID), "uploaded photo must be in the created album");
  console.log("PASS: upload, indexing, album membership, keyword/date filters");

  const session = await (await request("/api/v1/session", {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ username: "admin", password: "photoprism" }),
  })).json();
  const auth = { "X-Auth-Token": session.access_token };
  await new Promise<void>((done, reject) => {
    const client = new WebSocket(socket ? `ws+unix://${socket}:/api/v1/ws` : base.replace("http:", "ws:") + "/api/v1/ws");
    const timer = setTimeout(() => { client.close(); reject(new Error("WebSocket authentication timed out")); }, 10_000);
    client.onopen = () => client.send(JSON.stringify({ session: session.access_token }));
    client.onerror = () => { clearTimeout(timer); reject(new Error("WebSocket failed")); };
    client.onmessage = (event) => {
      const message = JSON.parse(String(event.data));
      if (message.event !== "config.updated") return;
      clearTimeout(timer);
      client.close();
      if (message.data?.config?.previewToken) done();
      else reject(new Error("WebSocket did not authenticate the initial message"));
    };
  });
  console.log("PASS: immediate WebSocket authentication and configuration event");
  const detail = await (await request(`/api/v1/photos/${photo.UID}`, { headers: auth })).json();
  assert.match(JSON.stringify(detail), /Migration Test Camera/, "camera EXIF must survive indexing");
  const thumb = await request(`/api/v1/t/${photo.Hash}/${session.config.previewToken}/fit_720`, { headers: auth });
  assert.equal(thumb.status, 200);
  assert.match(thumb.headers.get("content-type") ?? "", /^image\/jpeg/);
  assert((await thumb.arrayBuffer()).byteLength > 1000);
  console.log("PASS: EXIF camera details and generated JPEG thumbnail");
} catch (error) {
  console.error(error);
  process.exitCode = 1;
} finally {
  backend.kill("SIGTERM");
  await Bun.sleep(500);
  if (backend.exitCode === null) backend.kill("SIGKILL");
  await backend.exited;
  if (process.exitCode) console.error(((await output) + (await errors)).slice(-14000));
  await rm(data, { recursive: true, force: true });
}
