#!/usr/bin/env bash
set -euo pipefail

echo "==> 1/5 安装依赖..."
npm install --legacy-peer-deps

echo "==> 2/5 构建前端静态资源 (dist/)..."
npm run build

echo "==> 3/5 初始化 Capacitor Android 工程..."
if [ ! -f "android/gradlew" ]; then
  npx cap add android
fi

echo "==> 4/5 写入磁映定制配置（图标、暗色主题、magnet: 与 .torrent 关联）..."
cp -r android-overrides/* android/app/src/main/
node patch-gradle.mjs
npx cap sync android

echo "==> 5/5 编译 Debug APK..."
cd android
chmod +x gradlew
./gradlew assembleDebug

APK_PATH="app/build/outputs/apk/debug/app-debug.apk"
if [ -f "$APK_PATH" ]; then
  echo ""
  echo "✅ APK 构建成功！输出路径：android/$APK_PATH"
else
  echo "❌ 未找到输出 APK，请检查上面的 Gradle 日志。"
  exit 1
fi
