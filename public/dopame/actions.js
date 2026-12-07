import { actions } from "acde:actions";
import { fs } from "acde:fs";

const api = "/api/v1";
const admin = { username: "admin", password: "photoprism" };
let authToken = "";

function apiFetch(url, init = {}) {
  const headers = new Headers(init.headers);
  if (authToken) headers.set("X-Auth-Token", authToken);
  return fetch(url, { ...init, headers });
}

function badArgs(message) {
  return { error: { code: "bad_args", message } };
}

function failed(res, text) {
  return { error: { code: "failed", message: `${res.status}: ${text}` } };
}

function randomToken() {
  if (crypto.randomUUID) return crypto.randomUUID().replaceAll("-", "");
  return Array.from({ length: 16 }, () => Math.floor(Math.random() * 16).toString(16)).join("");
}

async function login(call) {
  const login = await fetch(`${api}/session`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(admin),
    signal: call?.signal,
  });
  if (!login.ok) return false;
  const data = await login.json();
  authToken = typeof data.access_token === "string" ? data.access_token : "";
  return authToken.length > 0;
}

async function ensureSession(call) {
  if (authToken) {
    const res = await apiFetch(`${api}/session`, { signal: call?.signal });
    if (res.ok) return true;
    authToken = "";
  }
  return login(call);
}

async function sessionUserUid(call) {
  const res = await apiFetch(`${api}/session`, { headers: { accept: "application/json" }, signal: call?.signal });
  if (!res.ok) return null;
  const data = await res.json();
  return data.user?.UID ?? data.user?.uid ?? data.user?.UserUID ?? null;
}

actions.handle("login_admin", async (args, call) => {
  if (!(await login(call))) return { error: { code: "login_failed", message: "管理员登录失败或未返回会话令牌" } };
  return { ok: true, output: { ok: true } };
});

actions.handle("upload_photos", async (args, call) => {
  if (!args || !["private", "pictures"].includes(args.root) || !Array.isArray(args.paths) || args.paths.length === 0 ||
      args.paths.some((path) => typeof path !== "string" || !path || path.startsWith("/") || path.includes("\\") || path.split("/").some((part) => !part || part === ".."))) {
    return badArgs("root 必须为 private 或 pictures，paths 必须包含有效的相对文件路径");
  }
  if (args.albums !== undefined && (!Array.isArray(args.albums) || args.albums.some((uid) => typeof uid !== "string" || !uid))) {
    return badArgs("albums 必须是相册 UID 数组");
  }
  if (!(await ensureSession(call))) return { error: { code: "login_failed", message: "管理员登录失败" } };

  const uid = await sessionUserUid(call);
  if (!uid) return { error: { code: "session", message: "无法取得当前用户 UID" } };

  const token = randomToken();
  const base = `${api}/users/${encodeURIComponent(uid)}/upload/${token}`;
  let uploaded = 0;

  for (const path of args.paths) {
    call.progress?.(uploaded / args.paths.length, `正在上传 ${path}`);
    try {
      const file = await fs.readBytes(args.root, path);
      const form = new FormData();
      const blob = new Blob([file.data], { type: "application/octet-stream" });
      form.append("files", blob, path.split("/").pop());
      const res = await apiFetch(base, { method: "POST", body: form, signal: call.signal });
      if (res.ok) uploaded += 1;
      else return { error: { code: "upload_failed", message: `第 ${uploaded + 1} 个文件上传失败：${res.status}` } };
    } catch (err) {
      return { error: { code: "read_failed", message: `无法读取 ${path}：${err?.message ?? err}` } };
    }
  }

  const albums = Array.isArray(args.albums) ? args.albums : [];
  const process = await apiFetch(base, {
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ albums }),
    signal: call.signal,
  });
  if (!process.ok) return failed(process, await process.text());

  return { ok: true, output: { uploaded, albums } };
});

actions.handle("create_album", async (args, call) => {
  if (!args || typeof args.title !== "string" || !args.title.trim()) return badArgs("title 不能为空");
  if (!(await ensureSession(call))) return { error: { code: "login_failed", message: "管理员登录失败" } };

  const title = args.title.trim();
  const res = await apiFetch(`${api}/albums`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ Title: title }),
    signal: call.signal,
  });
  if (!res.ok) return failed(res, await res.text());

  const album = await res.json();
  return {
    ok: true,
    output: {
      uid: album.UID ?? album.uid ?? album.ID ?? null,
      title: album.Title ?? title,
    },
  };
});

actions.handle("search_photos", async (args, call) => {
  if (!args || typeof args !== "object" || Array.isArray(args) ||
      (args.query !== undefined && typeof args.query !== "string") ||
      (args.date !== undefined && typeof args.date !== "string")) return badArgs("query 和 date 必须是字符串");
  if (args.date) {
    const date = new Date(`${args.date}T00:00:00Z`);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(args.date) || Number.isNaN(date.valueOf()) || date.toISOString().slice(0, 10) !== args.date) {
      return badArgs("date 必须是有效的 YYYY-MM-DD 日期");
    }
  }
  if (!(await ensureSession(call))) return { error: { code: "login_failed", message: "管理员登录失败" } };

  const params = new URLSearchParams({ count: "50" });
  if (typeof args.query === "string" && args.query) params.set("q", args.query);
  if (typeof args.date === "string" && args.date) {
    const [year, month, day] = args.date.split("-");
    params.set("year", String(Number(year)));
    params.set("month", String(Number(month)));
    params.set("day", String(Number(day)));
  }

  const res = await apiFetch(`${api}/photos?${params}`, { headers: { accept: "application/json" }, signal: call.signal });
  if (!res.ok) return failed(res, await res.text());

  const data = await res.json();
  const photos = Array.isArray(data) ? data : data.photos ?? [];
  return {
    ok: true,
    output: {
      count: Array.isArray(data) ? data.length : data.total ?? photos.length,
      photos,
    },
  };
});
