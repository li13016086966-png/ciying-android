if (typeof (Uint8Array.prototype as { toBase64?: () => string }).toBase64 !== "function") {
  (Uint8Array.prototype as { toBase64?: () => string }).toBase64 = function (this: Uint8Array) {
    let bin = "";
    for (let i = 0; i < this.length; i++) bin += String.fromCharCode(this[i]!);
    return btoa(bin);
  };
}
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App as CapApp } from "@capacitor/app";
import { Shell } from "@/components/shell";
import { normalizeMagnet } from "@/lib/magnet";
import { playSource, stopPlayback } from "@/lib/torrent/engine";
import { useAppStore } from "@/lib/torrent/store";
import "./styles.css";

let lastMagnet = "";
let lastMagnetAt = 0;
function handleIncomingUri(rawUri: string | null | undefined) {
  if (!rawUri) return;
  const trimmed = rawUri.trim();
  if (!trimmed.toLowerCase().startsWith("magnet:")) return;
  const normalized = normalizeMagnet(trimmed);
  if (normalized) {
    const now = Date.now();
    if (normalized === lastMagnet && now - lastMagnetAt < 1500) return;
    lastMagnet = normalized;
    lastMagnetAt = now;
    void playSource(normalized);
  }
}

// 接收 Android Intent 传入的 magnet: 链接（热启动 / 冷启动）
window.addEventListener("ciying-magnet", (ev: Event) => {
  const detail = (ev as CustomEvent<string>).detail;
  handleIncomingUri(detail);
});

void CapApp.addListener("appUrlOpen", ({ url }) => {
  handleIncomingUri(url);
});

void CapApp.getLaunchUrl().then((res) => {
  if (res?.url) handleIncomingUri(res.url);
});

void CapApp.addListener("backButton", () => {
  const st = useAppStore.getState();
  if (st.tab === "player") {
    void stopPlayback();
    st.setTab("library");
  } else {
    void CapApp.exitApp();
  }
});


function handleIncomingTorrent(detail: { base64?: string; name?: string } | null | undefined) {
  if (!detail?.base64) return;
  try {
    const bin = atob(detail.base64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    void playSource(bytes, { name: detail.name || "imported.torrent" });
  } catch { /* ignore invalid base64 */ }
}

window.addEventListener("ciying-torrent", (ev: Event) => {
  handleIncomingTorrent((ev as CustomEvent<{ base64?: string; name?: string }>).detail);
});

const win = window as { __ciyingPendingMagnet?: string; __ciyingPendingTorrent?: { base64?: string; name?: string } };
if (win.__ciyingPendingMagnet) {
  const m = win.__ciyingPendingMagnet;
  delete win.__ciyingPendingMagnet;
  handleIncomingUri(m);
}
if (win.__ciyingPendingTorrent) {
  const t = win.__ciyingPendingTorrent;
  delete win.__ciyingPendingTorrent;
  handleIncomingTorrent(t);
}

const rootEl = document.getElementById("root");
if (rootEl) {
  createRoot(rootEl).render(
    <StrictMode>
      <Shell />
    </StrictMode>,
  );
}
