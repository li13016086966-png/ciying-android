$ErrorActionPreference = "Stop"

Write-Host "==> 1/5 安装依赖..."
npm install --legacy-peer-deps

Write-Host "==> 2/5 构建前端静态资源 (dist/)..."
npm run build

Write-Host "==> 3/5 初始化 Capacitor Android 工程..."
if (-not (Test-Path "android/gradlew.bat")) {
    npx cap add android
}

Write-Host "==> 4/5 写入磁映定制配置（图标、暗色主题、magnet: 与 .torrent 关联）..."
Copy-Item -Path "android-overrides\*" -Destination "android\app\src\main\" -Recurse -Force
node -e 'const fs=require("fs");const p="android/app/build.gradle";let g=fs.readFileSync(p,"utf8");if(!g.includes("libtorrent4j")){g=g.replace("dependencies {","dependencies {\n    implementation \"org.libtorrent4j:libtorrent4j:2.1.0-38\"\n    implementation \"org.libtorrent4j:libtorrent4j-android-arm64:2.1.0-38\\"\\n    implementation \\"org.libtorrent4j:libtorrent4j-android-arm:2.1.0-38\\"\\n    implementation \\"org.libtorrent4j:libtorrent4j-android-x86_64:2.1.0-38\"");g=g.replace("android {","android {\n    packagingOptions { jniLibs { useLegacyPackaging true } }");fs.writeFileSync(p,g);}'
npx cap sync android

Write-Host "==> 5/5 编译 Debug APK..."
Set-Location android
.\gradlew.bat assembleDebug

$apkPath = "app\build\outputs\apk\debug\app-debug.apk"
if (Test-Path $apkPath) {
    Write-Host "`nAPK 构建成功！输出路径：android\$apkPath"
} else {
    throw "未找到输出 APK，请检查上面的 Gradle 日志。"
}
