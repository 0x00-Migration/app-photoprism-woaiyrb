import { actions } from "acde:actions";
import { fs } from "acde:fs";

const api = "/api/v1";
const admin = { username: "admin", password: "photoprism" };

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

async function ensureSession(call) {
  const res = await fetch(`${api}/session`, { headers: { accept: "application/json" }, signal: call?.signal });
  if (res.ok) return true;
  const login = await fetch(`${api}/session`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(admin),
    signal: call?.signal,
  });
  return login.ok;
}

async function sessionUserUid(call) {
  const res = await fetch(`${api}/session`, { headers: { accept: "application/json" }, signal: call?.signal });
  if (!res.ok) return null;
  const data = await res.json();
  return data.user?.UID ?? data.user?.uid ?? data.user?.UserUID ?? null;
}

actions.handle("login_admin", async (args, call) => {
  const res = await fetch(`${api}/session`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(admin),
    signal: call.signal,
  });
  if (!res.ok) return { error: { code: "login_failed", message: await res.text() } };
  return { ok: true, output: { ok: true } };
});

actions.handle("upload_photos", async (args, call) => {
  if (typeof args.root !== "string" || !Array.isArray(args.paths) || args.paths.length === 0) {
    return badArgs("root 必须是文件根，paths 必须是非空数组");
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
      const blob = new Blob([file.data], { type: file.mime ?? "application/octet-stream" });
      form.append("files", blob, file.name ?? path.split("/").pop() ?? "photo.jpg");
      const res = await fetch(base, { method: "POST", body: form, signal: call.signal });
      if (res.ok) uploaded += 1;
      else return { error: { code: "upload_failed", message: `第 ${uploaded + 1} 个文件上传失败：${res.status}` } };
    } catch (err) {
      return { error: { code: "read_failed", message: `无法读取 ${path}：${err?.message ?? err}` } };
    }
  }

  const albums = Array.isArray(args.albums) ? args.albums : [];
  const process = await fetch(base, {
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ albums }),
    signal: call.signal,
  });
  if (!process.ok) return failed(process, await process.text());

  return { ok: true, output: { uploaded, albums } };
});

actions.handle("create_album", async (args, call) => {
  if (typeof args.title !== "string" || !args.title.trim()) return badArgs("title 不能为空");
  if (!(await ensureSession(call))) return { error: { code: "login_failed", message: "管理员登录失败" } };

  const title = args.title.trim();
  const res = await fetch(`${api}/albums`, {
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
  if (!(await ensureSession(call))) return { error: { code: "login_failed", message: "管理员登录失败" } };

  const params = new URLSearchParams({ count: "50" });
  if (typeof args.query === "string" && args.query) params.set("q", args.query);
  if (typeof args.date === "string" && args.date) {
    params.set("after", args.date);
    params.set("before", args.date);
  }

  const res = await fetch(`${api}/photos?${params}`, { headers: { accept: "application/json" }, signal: call.signal });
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
