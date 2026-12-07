# PhotoPrism for Dopame OS

## 原项目

- 项目：[PhotoPrism](https://github.com/photoprism/photoprism)
- 版本：`261029-963b58c50`（git 子模块固定在 `upstream/`）
- 许可证：AGPL-3.0，见 [LICENSE](LICENSE) 和 [NOTICE](NOTICE)

## 改了什么

- 未改写上游源码；上游放在 `upstream/` 子模块并固定在发版标签。
- 迁移适配放在 `src/`、`public/` 和 `scripts/`：
  - `src/server.ts`：薄 JS 后端，拉起随包的 PhotoPrism Linux x86_64 程序，
    用 SQLite，数据目录指向应用数据目录，同源转发 HTTP 与 WebSocket。
  - `public/dopame/actions.js`：注入 PhotoPrism 页面，登记总管可调用的
    actions（登录、上传、相册、搜索）。
  - `scripts/build-runtime.sh`：在 Linux/Docker 里执行 `make all install`，
    产出 `runtime/`（PhotoPrism 程序、前端资源、模型库、ffmpeg、exiftool）。
- 需要改动上游时才在 `patches/` 里放补丁，见 [patches/README.md](patches/README.md)。

## 服务

- 随包带的：
  - PhotoPrism `261029-963b58c50`（Go 程序 + TensorFlow/ONNX 库）
  - ffmpeg / ffprobe `n9.1-12-g79619c55e3`（固定 BtbN 构建与 SHA-256）
  - exiftool（Perl 脚本，需要系统 Perl）
  - SQLite（数据库文件在应用数据目录）
- 通信方式：PhotoPrism 子进程监听 `$ACDE_APP_SOCKETS/photoprism.sock`，
  JS 后端经 AF_UNIX 转发 HTTP 与 WebSocket；页面只访问同源 `/api/v1`。
- 管理员账号：`admin` / `photoprism`，首次启动时创建。

## 核心功能怎么验

1. 管理员登录：打开应用，用 `admin` / `photoprism` 登录 → 进入照片库。
2. 上传照片并完成索引：上传一张含 EXIF 的 JPEG → 出现缩略图，详情显示
   EXIF（拍摄时间、相机、镜头）。
3. 建相册并加入照片：新建相册，选择照片加入 → 相册里能看到这些照片。
4. 按日期和关键字搜索：在搜索框输入关键字或选择日期 → 结果匹配照片。

## 新功能

- `login_admin`：用内置管理员建立总管 actions 的 API 会话；界面登录仍使用原生登录页。
- `upload_photos`：从用户可访问的文件夹读照片，上传到 PhotoPrism 并触发索引。
- `create_album`：直接建相册，返回相册 UID。
- `search_photos`：按关键字/日期搜索照片，返回数量和列表。

## 总管

- 总管能操作：页面语义来自 PhotoPrism 原生界面（按钮、输入框、对话框有可读名字）。
- 总管能调用：`login_admin`、`upload_photos`、`create_album`、`search_photos`。

## AI 工具

- 迁移开发使用 Codex；PhotoPrism 自带的分类模型随包。

## 构建与运行

```sh
bash scripts/build-runtime.sh   # 在 Linux/Docker 下产出 runtime/
bun install
acdev check
acdev build
```

Pushed commits 会在 GitHub Actions 里自动构建 `runtime/` 后运行
`acdev check` 和 `acdev build`，安装包在 Actions 的 Artifacts 里。
Artifact 内的 `photoprism-linux-x64.tar.gz` 保留原生程序的 Linux 可执行权限；
解压该 tar 包后得到包含 `package.json`、`backend/` 和 `web/` 的完整应用。

CI 还会运行 `bun test scripts/actions.test.js`，并在干净 Linux 容器中执行：

```sh
bun scripts/smoke-runtime.ts .acde/backend/src/server.js
```

冒烟测试使用合成 JPEG 和独立临时数据库，检查启动、登录、上传、索引、EXIF、
缩略图、相册、关键词/日期检索及 WebSocket 认证，结束后清理测试数据。
