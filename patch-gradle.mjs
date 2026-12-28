import fs from "node:fs";
const p = "android/app/build.gradle";
let g = fs.readFileSync(p, "utf8");
if (!g.includes("libtorrent4j")) {
  g = g.replace(
    "dependencies {",
    `dependencies {
    implementation "org.libtorrent4j:libtorrent4j:2.1.0-38"
    implementation "org.libtorrent4j:libtorrent4j-android-arm64:2.1.0-38"
    implementation "org.libtorrent4j:libtorrent4j-android-arm:2.1.0-38"
    implementation "org.libtorrent4j:libtorrent4j-android-x86_64:2.1.0-38"`
  );
  g = g.replace(
    "android {",
    "android {\n    packagingOptions { jniLibs { useLegacyPackaging true } }"
  );
  fs.writeFileSync(p, g);
  console.log("Patched android/app/build.gradle OK");
}

// === CIYING_STAGE4_MEDIA3 ===
const gradleFile = 'android/app/build.gradle';
if (fs.existsSync(gradleFile)) {
  let g = fs.readFileSync(gradleFile, 'utf8');
  if (!g.includes('androidx.media3:media3-exoplayer')) {
    g = g.replace(
      /dependencies\s*\{/,
      `dependencies {\n    implementation 'androidx.media3:media3-exoplayer:1.5.1'\n    implementation 'androidx.media3:media3-ui:1.5.1'`
    );
    fs.writeFileSync(gradleFile, g, 'utf8');
    console.log('✅ 已注入 Media3 (ExoPlayer 1.5.1) 依赖');
  }
}
