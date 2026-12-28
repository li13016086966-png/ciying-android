# 磁映 Android APK 工程（Capacitor 7）

此工程已从原始 PWA（`ciying-player-project.zip`）中精简并重构为纯客户端 Vite SPA + Capacitor 7 Android 工程，移除了不必要的 Nitro / PGLite / Better-Auth 服务端模板代码，并针对 Android 端做了原生集成：

- **本地离线打包**：所有前端资源、样式、海报和 WebTorrent Service Worker（`sw.min.js`）均直接打入 APK，无需部署后端服务器。
- **HTTPS 安全上下文**：`capacitor.config.ts` 中启用了 `server.androidScheme: "https"`，保证 WebView 内 `window.isSecureContext === true`，让 WebTorrent 的 Service Worker 串流正常注册运行。
- **系统级关联**：`AndroidManifest.xml` 已注册 `magnet:` 协议与 `.torrent` 文件打开意图（Intent Filter），点击磁力链接可直接唤起「磁映」。
- **暗色主题与防息屏**：内置全套 `mdpi` ~ `xxxhdpi` 桌面图标、深色启动图（`#0b0c0e`），并在 `MainActivity.java` 中启用了播放期间屏幕常亮与媒体自动播放支持。

---

## 方式一：GitHub Actions 云端一键出包（推荐，免装 Android Studio）

1. 将解压后的 `ciying-android` 目录推送到一个新的 GitHub 仓库（公开或私有均可）。
2. 打开仓库的 **Actions** 页面，选择 **Build Android APK** 工作流（推送到 `main`/`master` 时会自动触发，也可以手动点击 **Run workflow**）。
3. 等待约 3–5 分钟构建完成后，在运行结果页面的 **Artifacts** 中下载 `ciying-player-debug-apk`。
4. 解压得到 `app-debug.apk`，传到 Android 手机安装即可。

---

## 方式二：本机命令行构建

需要环境：**Node.js 22+**、**JDK 21**、**Android SDK**（可在 Android Studio 中安装，并设置 `ANDROID_HOME` 环境变量）。

### macOS / Linux
```bash
chmod +x build-apk.sh
./build-apk.sh
```

### Windows (PowerShell)
```powershell
.\build-apk.ps1
```

构建完成后，APK 位于：`android/app/build/outputs/apk/debug/app-debug.apk`。

如需打开 Android Studio 签名发布正式版（Release APK）：
```bash
npm run cap:open
```
在 Android Studio 顶部菜单选择 **Build → Generate Signed App Bundle / APK...** 即可。

---

## 双引擎架构说明

- **Android 原生 APK（Capacitor 7）**：内置 **`libtorrent4j 2.1.0-38`**（C++ 原生 BT 引擎），支持标准 **TCP / uTP / UDP、DHT、LSD、UPnP/NAT-PMP、顺序下载（Sequential Download）**、本地 HTTP Range 串流（支持 RFC 9110 后缀 Range 与 416）以及 **导入 `.torrent` 文件**。
- **浏览器网页模式**：回退使用 WebTorrent（WebRTC / Web Seed）。
- **解码兼容**：对于 MKV / HEVC / AC3 等 Android 系统 WebView 不支持的编码格式，可在播放页一键唤起 **VLC / MX Player / MPV** 等外部播放器流畅播放。
