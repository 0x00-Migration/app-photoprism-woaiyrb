# PROGRESS

## 任务

把 PhotoPrism（照片管理，Go 后端）迁移成 Dopame OS 应用，仓库为
`0x00-Migration/app-photoprism-woaiyrb`。

## 验收目标（Star Hunter 清单，B 档）

1. 管理员登录
2. 上传照片并完成索引，显示缩略图和 EXIF
3. 建相册并加入照片
4. 按日期和关键字搜索

## 迁移方案

- `upstream/` 用 git 子模块固定 PhotoPrism 发版 `261029-963b58c50`
- `patches/` 记录对上游的改动，一个补丁一件事
- `src/` 写薄 JS 后端：拉起 PhotoPrism Linux x86_64 程序、指定数据目录、
  转发页面请求
- `backend.files` 随包带 PhotoPrism 程序、ffmpeg、exiftool
- `acde.config.jsonc` 声明应用信息、后端和 actions
- `README.md` 按官方模板写迁移说明

## 步骤

- [x] 克隆空白仓库到 `D:\CodexProjects\app-photoprism-woaiyrb`
- [x] 确认 GitHub 推送权限（push: true）
- [x] 建任务分支 `codex/photoprism-migration`
- [x] 加 `upstream/` 子模块并固定版本 `261029-963b58c50`
- [x] 阅读上游构建方式，准备 Linux x86_64 构建
- [x] 写 JS 后端启动器和配置
- [x] 配置 `acde.config.jsonc` 与 actions
- [x] 写 `README.md`、`LICENSE` 和补丁说明
- [ ] 本地 `acdev check` / `acdev build` 验证
- [ ] 推送到 GitHub 并查看 Actions

## 进度记录

### 2026-12-07 工程骨架

- 克隆空白仓库到 `D:\CodexProjects\app-photoprism-woaiyrb`。
- 确认 GitHub 推送权限（push: true）。
- 建任务分支 `codex/photoprism-migration`。
- 加 PhotoPrism 上游子模块，固定到 `261029-963b58c50`（AGPL-3.0）。

### 2026-12-07 适配层初稿

- 写 `src/server.ts`：薄后端拉起 PhotoPrism 子进程、指定 SQLite 和
  数据目录、同源转发 HTTP/WebSocket，并在页面注入 actions 脚本。
- `acde.config.jsonc`：`photoprism` / `PhotoPrism`，`entry: "/"`，
  `backend.files` 带 `runtime/` 与 `public/`，声明 4 个 actions。
- 写 `scripts/build-runtime.sh` 和 CI 构建步骤；`README.md`、`LICENSE`、
  `NOTICE`、`patches/README.md` 就位。
- 尚未本地构建运行时：Docker 配置的代理端口 `7890` 与当前 Clash 实际
  监听端口 `7897` 不一致，拉取构建镜像前需要先修正或改走 CI。
- 本地 `acdev check` / `acdev build` 已通过（`runtime/` 为空占位，
  真实 PhotoPrism 运行时待构建后验证）。
