import type { CapacitorConfig } from "@capacitor/cli";

const config: CapacitorConfig = {
  appId: "com.ciying.player",
  appName: "磁映",
  webDir: "dist",
  bundledWebRuntime: false,
  server: {
    // 关键：使用 https scheme，确保 WebView 中 window.isSecureContext === true，
    // 让 WebTorrent 依赖的 Service Worker (/sw.min.js) 能够正常注册和串流。
    androidScheme: "https",
    cleartext: true,
  },
  android: {
    allowMixedContent: true,
    backgroundColor: "#0b0c0e",
    buildOptions: {
      releaseType: "APK",
    },
  },
  plugins: {
    StatusBar: {
      style: "DARK",
      backgroundColor: "#0b0c0e",
      overlaysWebView: false,
    },
  },
};

export default config;
