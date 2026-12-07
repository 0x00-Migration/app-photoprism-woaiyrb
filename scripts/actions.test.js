import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

const source = readFileSync(new URL("../public/dopame/actions.js", import.meta.url), "utf8")
  .replace(/^import .* from "acde:(actions|fs)";\r?\n/gm, "");
const json = (body, status = 200) => Response.json(body, { status });
const call = () => ({ signal: new AbortController().signal, progress() {} });

function loadActions(fetch, readBytes = async () => { throw new Error("unexpected file read"); }) {
  const handlers = new Map();
  runInNewContext(source, {
    actions: { handle: (name, handler) => handlers.set(name, handler) },
    fs: { readBytes }, fetch, Headers, FormData, Blob, URLSearchParams, crypto,
  });
  return handlers;
}

test("login retains access_token and authenticates later album requests", async () => {
  const handlers = loadActions(async (url, init = {}) => {
    if (url.endsWith("/session") && init.method === "POST") {
      return json({ access_token: "fixture-token", user: { UID: "user-1" } });
    }
    expect(new Headers(init.headers).get("x-auth-token")).toBe("fixture-token");
    if (url.endsWith("/session")) return json({ user: { UID: "user-1" } });
    expect(url).toBe("/api/v1/albums");
    expect(JSON.parse(init.body)).toEqual({ Title: "Trip" });
    return json({ UID: "album-1", Title: "Trip" });
  });
  expect(await handlers.get("login_admin")({}, call())).toEqual({ ok: true, output: { ok: true } });
  expect(await handlers.get("create_album")({ title: " Trip " }, call())).toEqual({ ok: true, output: { uid: "album-1", title: "Trip" } });
});

test("a successful HTTP login without a token is not reported as authenticated", async () => {
  const handlers = loadActions(async () => json({ user: { UID: "user-1" } }));
  expect((await handlers.get("login_admin")({}, call())).error.code).toBe("login_failed");
});

test("uploads SDK bytes with authentication and processes the same batch", async () => {
  let uploadUrl;
  const handlers = loadActions(async (url, init = {}) => {
    if (url.endsWith("/session") && init.method === "POST") return json({ access_token: "fixture-token", user: { UID: "user-1" } });
    if (url.endsWith("/session") && !new Headers(init.headers).has("x-auth-token")) return json({}, 401);
    expect(new Headers(init.headers).get("x-auth-token")).toBe("fixture-token");
    if (url.endsWith("/session")) return json({ user: { UID: "user-1" } });
    if (init.method === "POST") {
      expect(url).toMatch(/^\/api\/v1\/users\/user-1\/upload\/[a-z0-9]+$/);
      uploadUrl = url;
      const file = init.body.get("files");
      expect(file.name).toBe("sunset.jpg");
      expect([...new Uint8Array(await file.arrayBuffer())]).toEqual([255, 216, 255, 217]);
    } else {
      expect(init.method).toBe("PUT");
      expect(url).toBe(uploadUrl);
      expect(JSON.parse(init.body)).toEqual({ albums: ["album-1"] });
    }
    return json({ code: 200 });
  }, async (root, path) => {
    expect(root).toBe("pictures");
    expect(path).toBe("trip/sunset.jpg");
    return { data: Uint8Array.from([255, 216, 255, 217]), size: 4, modifiedMs: 0, version: "1" };
  });
  expect(await handlers.get("upload_photos")({ root: "pictures", paths: ["trip/sunset.jpg"], albums: ["album-1"] }, call()))
    .toEqual({ ok: true, output: { uploaded: 1, albums: ["album-1"] } });
});

test("date search selects the entire calendar day", async () => {
  const handlers = loadActions(async (url, init = {}) => {
    if (url.endsWith("/session") && init.method === "POST") return json({ access_token: "fixture-token", user: { UID: "user-1" } });
    if (url.endsWith("/session")) return json({}, 401);
    expect(new Headers(init.headers).get("x-auth-token")).toBe("fixture-token");
    const params = new URL(url, "http://localhost").searchParams;
    expect(params.get("q")).toBe("sunset");
    expect(params.get("year")).toBe("2026");
    expect(params.get("month")).toBe("12");
    expect(params.get("day")).toBe("7");
    expect(params.has("before")).toBe(false);
    expect(params.has("after")).toBe(false);
    return json([{ UID: "photo-1" }]);
  });
  expect((await handlers.get("search_photos")({ query: "sunset", date: "2026-12-07" }, call())).output.count).toBe(1);
});

test("invalid upload paths, roots, dates and null inputs fail before I/O", async () => {
  let requests = 0;
  const handlers = loadActions(async () => { requests++; return json({}, 401); });
  for (const args of [null, { root: "pictures", paths: [42] }, { root: "other", paths: ["photo.jpg"] }, { root: "pictures", paths: ["../photo.jpg"] }]) {
    expect((await handlers.get("upload_photos")(args, call())).error.code).toBe("bad_args");
  }
  expect((await handlers.get("create_album")(null, call())).error.code).toBe("bad_args");
  expect((await handlers.get("search_photos")({ date: "2026-02-30" }, call())).error.code).toBe("bad_args");
  expect(requests).toBe(0);
});
