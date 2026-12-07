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
- [x] 本地 `acdev check` / `acdev build` 验证（含真实运行时）
- [x] 推送到 GitHub 并查看 Actions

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

### 2026-12-07 运行时构建与适配层验证

- Docker Desktop 代理从 `7890` 改为实际在听的 `7897`，Docker 数据仍在
  `D:\Docker\data`。
- 本地优先使用官方 Linux 包（`dl.photoprism.app/pkg/linux/amd64.tar.gz`，
  406 MB）构建了 `runtime/`，并补齐 libvips 依赖闭包、静态 ffmpeg、
  exiftool 和 Perl 模块；验证 `photoprism --version` 为
  `261029-963b58c50-Linux-AMD64-Plus`，`ldd` 无缺失库。
- 用 Ubuntu 容器真实启动 PhotoPrism：SQLite 迁移成功，
  `/api/v1/status` 返回 `{"status":"operational"}`。
- 用官方 `oven/bun:debian` 跑构建好的 `backend/src/server.js`：
  `/api/v1/status` 200、`/dopame/actions.js` 200、首页 HTML 已注入
  actions 脚本。
- 修复 `src/server.ts`：改用 `PHOTOPRISM_*` 环境变量启动；
  修正打包后 `../runtime`、`../public` 相对路径；兼容相对
  `req.url`；转发时去掉 `content-encoding`，保证注入后的 HTML 正常。
- CI 仍从上游源码构建 `runtime/`（`scripts/build-runtime.sh`），
  本地 `runtime/` 不入库。
- 首次 CI 失败：`build-runtime.sh` 外层单引号被内层 awk 单引号截断，
  改为字符串截取提取 `ldd` 路径后修复；`bash -n` 语法检查通过。
- 第二次 CI 失败：容器里只挂 `upstream/`，`git describe` 找不到父仓库的
  `.git/modules/upstream`；改为挂整个项目根，容器内 `cd upstream` 后修复。

### 2026-12-07 接续修复 CI

- 目标：修复运行时构建失败，完成本地检查与 Linux CI 验证。
- CI `47785188401` 的失败日志确认：容器 root 与源码所有者不同，Git
  拒绝执行 `git describe`，阻断 `make install`。
- 保留用户新增的精确 `safe.directory` 配置和版本预检，并恢复被替换掉的
  `cd upstream`；只在临时构建容器内信任该子模块路径。
- 修正 FFmpeg 安装器调用为 `latest /out/ffmpeg`（上游第一个参数是版本）。
- 在干净 Bun/Debian 容器复现未设置动态库路径时报缺库；后端为子进程设置
  随包 `runtime/lib` 后，真实状态接口和管理员登录通过。
- 验证：`bash -n`、`acdev check --platform linux`、`acdev build` 通过；
  Linux 临时仓库成功复现跨用户 Git 拒绝，并验证精确 safe.directory 可解除。
- 本地 SDK 1.2.3 与 acdev 1.2.3-ces.2 的版本提示、约 1.9 GB 包体积提示仍在；
  CI 使用匹配 SDK 的 acdev 1.2.3。接下来确认 CI 完整源码构建。

### 2026-12-07 功能回归与完整包验证

- 修复 actions 会话令牌遗漏、同日日期过滤和上传参数校验；5 项测试、
  34 个断言通过，`acdev check --platform linux` 与 `acdev build` 再次通过。
- 修复 WebSocket 上游连接尚未打开时丢失首次认证消息的问题，等待连接后发送。
- CI `47813539941` 已成功编译安装 PhotoPrism，后续 FFmpeg latest 选择失败；
  改用固定公开构建 URL 与发布资产 SHA-256 校验，保留 FFmpeg 许可证。
- 新增合成 JPEG 与完整包冒烟测试，并纳入 CI；已验证启动、首页注入、管理员
  action 登录，剩余功能待 CI 验证，不能视为已通过。
- 本机 Docker/WSL 在测试时多次退出，随后 Windows 报分页空间不足；停止 Docker
  释放测试资源，完整运行验证交由 GitHub Linux CI。

### 2026-12-07 适配 Dopame 私有套接字

- 官方后端文档与生成的 `acde-listen.js` 证明 `net.listen(0)` 会被改写为
  `0.sock`，不能用于寻找原生服务的 TCP 端口。改用上游原生 Unix socket
  支持，路径为 `$ACDE_APP_SOCKETS/photoprism.sock`；HTTP 使用 Bun 的 unix
  参数，WebSocket 使用固定 `ws` 版本的 Unix 客户端。
- 冒烟测试改为加载真实 `acde-listen.js`，经应用私有 socket 发请求。
- 本地 Bun HTTP/WS Unix socket 收发验证通过；check、build、5 项回归通过。
- CI `47815006982` 的源码构建与打包已全部成功，真实上传、索引与缩略图生成
  日志正常；关键词查询未命中。测试素材补充标准 EXIF 描述关键词，并增加
  查询诊断，下一轮确认完整验收。
- CI `47816230625` 已验证真实 preload 与上游私有 socket 启动；测试客户端
  自动跟随首页重定向时丢失 Unix socket 参数，改为显式保持 socket 跟随。
- 增加按上游提交和构建脚本隔离的 runtime 缓存，源码构建成功即保存，避免
  每次功能测试修正都重新编译。

### 2026-12-07 验收通过与交付

- CI `47817531697`：源码构建、5 项 actions 回归、`acdev check`、
  `acdev build`、加载真实 preload 的完整功能冒烟均成功。
- 实测通过：管理员登录、上传并索引、JPEG 缩略图、相机 EXIF、创建相册并
  加入照片、关键词/同日查询、排除其他日期、WebSocket 首条认证与配置事件。
- 安装产物改为 `photoprism-linux-x64.tar.gz`，保留 Linux 可执行权限和符号链接；
  不将本地 1.9 GB runtime 或导出包提交 Git。
- 将任务分支快进提交到审核使用的 main；最终 main CI 和下载入口见交付回复。
- 验证范围为真实 Linux 程序/API、总管处理函数及 Dopame preload；尚未在
  完整 Dopame OS 图形界面中进行人工审核。
