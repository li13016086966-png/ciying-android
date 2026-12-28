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
