import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App as CapApp } from "@capacitor/app";
import { Shell } from "@/components/shell";
import { normalizeMagnet } from "@/lib/magnet";
import { playSource } from "@/lib/torrent/engine";
import "./styles.css";

function handleIncomingUri(rawUri: string | null | undefined) {
  if (!rawUri) return;
  const trimmed = rawUri.trim();
  if (!trimmed.toLowerCase().startsWith("magnet:")) return;
  const normalized = normalizeMagnet(trimmed);
  if (normalized) {
    void playSource({ kind: "magnet", uri: normalized });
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

const rootEl = document.getElementById("root");
if (rootEl) {
  createRoot(rootEl).render(
    <StrictMode>
      <Shell />
    </StrictMode>,
  );
}
