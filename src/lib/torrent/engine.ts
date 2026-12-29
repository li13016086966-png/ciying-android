let lastSubtitleBlobUrl: string | null = null;
import { isNativeBt, NativeTorrent } from "@/lib/torrent/native";
import { infoHashFromMagnet, nameFromMagnet, WSS_TRACKERS } from "@/lib/magnet";
import { posterFor } from "@/lib/torrent/catalog";
import { useAppStore, type FileKind, type MediaFile, type Playback, type SubtitleCue } from "@/lib/torrent/store";
import type { WtClient, WtFile, WtTorrent } from "webtorrent";

interface Slot {
  client: WtClient | null;
  server: boolean;
  torrent: WtTorrent | null;
  fileIndex: number;
  gen: number;
  timer: number | null;
  startedAt: number;
  stallAt: number;
  savedHash: string;
}

const root = globalThis as { __ciying?: Slot };
const slot: Slot = root.__ciying ?? {
  client: null,
  server: false,
  torrent: null,
  fileIndex: 0,
  gen: 0,
  timer: null,
  startedAt: 0,
  stallAt: 0,
  savedHash: "",
};
root.__ciying = slot;

const LANG: Record<string, string> = {
  en: "英语",
  zh: "中文",
  de: "德语",
  es: "西班牙语",
  fr: "法语",
  it: "意大利语",
  nl: "荷兰语",
  pl: "波兰语",
  pt: "葡萄牙语",
  ru: "俄语",
  no: "挪威语",
  ja: "日语",
  ko: "韩语",
};

export function kindOf(name: string): FileKind {
  if (/\.(mp4|m4v|webm|ogv|mov|mkv)$/i.test(name)) return "video";
  if (/\.(mp3|m4a|aac|ogg|oga|flac|wav|opus)$/i.test(name)) return "audio";
  if (/\.(jpg|jpeg|png|gif|webp|avif)$/i.test(name)) return "image";
  if (/\.(srt|vtt)$/i.test(name)) return "subtitle";
  return "other";
}

function subLang(name: string): string {
  const match = name.match(/\.([a-z]{2})(?:[-_][a-z]+)?\.(?:srt|vtt)$/i);
  return (match?.[1] ?? "und").toLowerCase();
}

function subLabel(name: string): string {
  const lang = subLang(name);
  return LANG[lang] ?? lang.toUpperCase();
}

function mapFiles(files: WtFile[]): MediaFile[] {
  return files.map((file, index) => ({
    index,
    name: file.name,
    path: file.path,
    length: file.length,
    kind: kindOf(file.name),
  }));
}

function pickIndex(files: MediaFile[], prefer: FileKind | null): number {
  const videos = files.filter((file) => file.kind === "video");
  if (videos.length && prefer !== "audio") {
    return [...videos].sort((a, b) => b.length - a.length)[0]?.index ?? 0;
  }
  const audios = files.filter((file) => file.kind === "audio").sort((a, b) => a.name.localeCompare(b.name));
  if (audios.length) return audios[0]?.index ?? 0;
  const images = files.filter((file) => file.kind === "image");
  if (images.length) return images[0]?.index ?? 0;
  return files[0]?.index ?? 0;
}

function selectOnly(index: number) {
  const torrent = slot.torrent;
  if (!torrent?.files) return;
  torrent.files.forEach((file) => file.deselect());
  torrent.files[index]?.select(1);
  slot.fileIndex = index;
}

function noticeFor(phase: Playback["phase"], progress: number, speed: number, nativeMode = false): string | null {
  const elapsed = Date.now() - slot.startedAt;
  if (phase === "metadata" && elapsed > 18000) {
    return nativeMode ? "正在继续搜索 DHT/UDP 节点，若长期无响应可能是死链或网络限制。" : "还没有影片信息。浏览器只能连接 WebRTC 节点，或读取链接里的 Web Seed。";
  }
  if (phase === "live" && progress < 0.005 && speed < 1500) {
    if (!slot.stallAt) slot.stallAt = Date.now();
    if (Date.now() - slot.stallAt > 12000) {
      return nativeMode ? "当前下载速度很低，正在等待更多 TCP/UDP 节点响应；若一直卡住可尝试用其他 BT 工具打开。" : "几乎没有数据进来。这条链接可能没有网页节点，也没有可用的 Web Seed。";
    }
  } else {
    slot.stallAt = 0;
  }
  return null;
}

function publish() {
  const playback = useAppStore.getState().playback;
  if (!playback || playback.phase === "error") return;
  const torrent = slot.torrent;
  if (!torrent) return;

  if (!torrent.ready || !torrent.files?.length) {
    if (Date.now() - slot.startedAt > 30000) {
      fail(slot.gen, "连接超时：未找到可用的 WebRTC 节点或 Web Seed（普通 TCP/UDP 磁力链无法在 WebView 内直接连接）。");
      return;
    }
    useAppStore.getState().patchPlayback({
      phase: "metadata",
      downloadSpeed: torrent.downloadSpeed || 0,
      uploadSpeed: torrent.uploadSpeed || 0,
      numPeers: torrent.numPeers || 0,
      notice: noticeFor("metadata", 0, torrent.downloadSpeed || 0),
    });
    return;
  }

  const files = mapFiles(torrent.files);
  if (!files[slot.fileIndex]) slot.fileIndex = pickIndex(files, playback.kind);
  const file = torrent.files[slot.fileIndex];
  if (!file) return;
  const kind = kindOf(file.name);
  let streamUrl: string | null = null;
  if (kind === "video" || kind === "audio" || kind === "image") {
    try {
      streamUrl = file.streamURL;
    } catch {
      streamUrl = null;
    }
  }
  const speed = torrent.downloadSpeed || 0;
  const downloaded = file.downloaded || 0;
  const length = file.length || 0;
  const progress = length ? downloaded / length : 0;
  const infoHash = (torrent.infoHash || "").toLowerCase();
  const poster = posterFor(infoHash) ?? playback.poster;
  const subtitles: SubtitleCue[] = files
    .filter((item) => item.kind === "subtitle")
    .map((item) => ({ index: item.index, lang: subLang(item.name), label: subLabel(item.name) }));

  useAppStore.getState().patchPlayback({
    infoHash,
    name: torrent.name || playback.name,
    magnet: torrent.magnetURI || playback.magnet,
    phase: "live",
    error: null,
    notice: noticeFor("live", progress, speed),
    downloadSpeed: speed,
    uploadSpeed: torrent.uploadSpeed || 0,
    numPeers: torrent.numPeers || 0,
    progress,
    downloaded,
    length,
    eta: speed > 0 ? ((length - downloaded) / speed) * 1000 : Number.POSITIVE_INFINITY,
    files,
    fileIndex: slot.fileIndex,
    streamUrl,
    kind,
    subtitles,
    poster,
  });

  if (infoHash && slot.savedHash !== infoHash && (torrent.magnetURI || playback.magnet)) {
    slot.savedHash = infoHash;
    useAppStore.getState().remember({
      infoHash,
      name: torrent.name || playback.name,
      magnet: torrent.magnetURI || playback.magnet,
      poster,
      kind: kind === "audio" ? "audio" : kind === "video" ? "video" : "other",
      playedAt: Date.now(),
    });
  }
}

function ensureTick() {
  if (slot.timer !== null || typeof window === "undefined") return;
  slot.timer = window.setInterval(() => {
    if (slot.torrent) publish();
  }, 500);
}

function stopTick() {
  if (slot.timer !== null && typeof window !== "undefined") {
    window.clearInterval(slot.timer);
    slot.timer = null;
  }
}

function humanize(err: unknown): string {
  const msg = err instanceof Error ? err.message : "无法播放这条磁力链";
  if (/invalid worker/i.test(msg)) return "浏览器没有允许本地播放服务";
  if (/activated/i.test(msg)) return "播放服务还没就绪，请再点一次";
  if (/secure context/i.test(msg)) return "需要安全连接才能播放磁力链";
  return msg || "无法播放这条磁力链";
}

function fail(gen: number, message: string) {
  if (gen !== slot.gen) return;
  stopTick();
  const playback = useAppStore.getState().playback;
  if (!playback) return;
  useAppStore.getState().patchPlayback({ phase: "error", error: message, notice: null });
}

function serviceWorkerScope(): string {
  return "/";
}

function serviceWorkerUrl(): string {
  return "/sw.min.js";
}

async function bootServiceWorker(): Promise<ServiceWorkerRegistration> {
  if (!("serviceWorker" in navigator)) throw new Error("这个浏览器不能在本地串流磁力链");
  if (!window.isSecureContext) throw new Error("需要安全连接才能播放磁力链");

  let resolveControl = () => {};
  const controlled = new Promise<void>((resolve) => {
    resolveControl = resolve;
    if (navigator.serviceWorker.controller) resolve();
  });
  const onChange = () => resolveControl();
  navigator.serviceWorker.addEventListener("controllerchange", onChange);
  try {
    await navigator.serviceWorker.register(serviceWorkerUrl(), {
      scope: serviceWorkerScope(),
      updateViaCache: "none",
    });
    const reg = await Promise.race([navigator.serviceWorker.ready, new Promise<never>((_, rej) => window.setTimeout(() => rej(new Error("本地播放服务启动超时，请重试")), 6000))]);
    if (!navigator.serviceWorker.controller) {
      await Promise.race([
        controlled,
        new Promise<void>((resolve) => window.setTimeout(resolve, 4000)),
      ]);
    }
    const active = reg.active;
    if (!active || (active.state !== "activated" && active.state !== "activating")) {
      throw new Error("播放服务还没就绪，请再点一次");
    }
    return reg;
  } finally {
    navigator.serviceWorker.removeEventListener("controllerchange", onChange);
  }
}

async function ensureClient(): Promise<WtClient> {
  if (slot.client && slot.server) return slot.client;
  const imported = await import("webtorrent");
  const Ctor = imported.default;
  if (typeof Ctor !== "function") throw new Error("播放器组件加载失败");
  if (!slot.client) {
    slot.client = new Ctor({ maxConns: 55, webSeeds: true });
    slot.client.on("error", (err) => {
      fail(slot.gen, humanize(err));
    });
  }
  if (!slot.server) {
    const reg = await bootServiceWorker();
    slot.client.createServer({ controller: reg });
    slot.server = true;
  }
  return slot.client;
}

async function dropCurrent(client: WtClient) {
  const torrent = slot.torrent;
  slot.torrent = null;
  if (!torrent) return;
  try {
    await client.remove(torrent, { destroyStore: true });
  } catch {
    /* already removed */
  }
}

export interface PlayHint {
  name?: string;
  poster?: string | null;
  kind?: FileKind | null;
}



function uint8ToBase64(bytes: Uint8Array): string {
  let bin = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(bin);
}

let nativeTimer: number | null = null;
let nativeActive = false;
let nativePollBusy = false;
let nativeFilesCache: MediaFile[] = [];
function stopNativePoll() { nativePollBusy = false; nativeActive = false;
  if (nativeTimer !== null) {
    window.clearInterval(nativeTimer);
    nativeTimer = null;
  }
}

async function startNativeSource(gen: number, source: string | Uint8Array, hint: PlayHint) {
  stopNativePoll();
  nativeFilesCache = [];
  if (slot.client) { void dropCurrent(slot.client); }
  useAppStore.getState().patchPlayback({ phase: "metadata", notice: "正在通过原生 BT 引擎 (TCP/UDP/DHT) 寻找节点..." });
  try {
    nativeActive = true;
    if (typeof source === "string") {
      await NativeTorrent.start({ magnet: source });
    } else {
      await NativeTorrent.startFromTorrent({ base64: uint8ToBase64(source), name: hint.name });
    }
  } catch (err) {
    fail(gen, humanize(err));
    return;
  }
  nativeTimer = window.setInterval(async () => {
    if (gen !== slot.gen) { stopNativePoll(); return; }
    if (nativePollBusy) return;
    nativePollBusy = true;
    try {
      const needFiles = nativeFilesCache.length === 0;
      const st = await NativeTorrent.getStatus({ includeFiles: needFiles });
      if (gen !== slot.gen) return;
      if (st.phase === "error") {
        stopNativePoll();
        fail(gen, st.error || "原生 BT 连接失败");
        return;
      }
      if (st.files?.length) {
        nativeFilesCache = st.files.map((f) => ({ index: f.index, name: f.name, path: f.path, length: f.length, kind: kindOf(f.name) }));
      }
      if (st.phase === "live" && nativeFilesCache.length) {
        const mapped = nativeFilesCache;
        const idx = st.fileIndex ?? 0;
        const chosen = mapped[idx] ?? mapped[0];
        const speed = st.downloadSpeed ?? 0;
        const downloaded = st.downloaded ?? 0;
        const length = st.length ?? chosen?.length ?? 0;
        const infoHash = (st.infoHash || "").toLowerCase();
        useAppStore.getState().patchPlayback({
          infoHash,
          name: st.name || hint.name || "原生 BT 播放",
          phase: "live",
          error: null,
          notice: noticeFor("live", st.progress ?? (length ? downloaded / length : 0), speed, true),
          downloadSpeed: speed,
          uploadSpeed: st.uploadSpeed ?? 0,
          numPeers: st.numPeers ?? 0,
          dhtNodes: st.dhtNodes ?? 0,
          progress: st.progress ?? (length ? downloaded / length : 0),
          downloaded,
          length,
          eta: speed > 0 ? ((length - downloaded) / speed) * 1000 : Number.POSITIVE_INFINITY,
          files: mapped,
          fileIndex: idx,
          streamUrl: st.streamUrl ?? null,
          kind: chosen ? chosen.kind : "video",
          subtitles: mapped.filter((x) => x.kind === "subtitle").map((x) => ({ index: x.index, lang: subLang(x.name), label: subLabel(x.name) })),
        });
        if (infoHash && slot.savedHash !== infoHash) {
          slot.savedHash = infoHash;
          useAppStore.getState().remember({
            infoHash,
            name: st.name || hint.name || "原生 BT 播放",
            magnet: typeof source === "string" ? source : "",
            poster: hint.poster ?? null,
            kind: chosen?.kind === "audio" ? "audio" : chosen?.kind === "video" ? "video" : "other",
            playedAt: Date.now(),
          });
        }
      } else {
        useAppStore.getState().patchPlayback({
          phase: "metadata",
          downloadSpeed: st.downloadSpeed ?? 0,
          numPeers: st.numPeers ?? 0,
          dhtNodes: st.dhtNodes ?? 0,
          notice: `正在寻找节点…（DHT 节点：${st.dhtNodes ?? 0}）` + (noticeFor("metadata", 0, st.downloadSpeed ?? 0, true) ? " " + noticeFor("metadata", 0, st.downloadSpeed ?? 0, true) : ""),
        });
      }
    } catch {
      /* ignore transient poll error */
    } finally {
      nativePollBusy = false;
    }
  }, 600);
}

export async function playSource(source: string | Uint8Array, hint: PlayHint = {}) {
  stopTick();
  const gen = ++slot.gen;
  slot.startedAt = Date.now();
  slot.stallAt = 0;
  slot.savedHash = "";
  slot.fileIndex = 0;

  const magnet = typeof source === "string" ? source : "";
  const guessed = magnet ? nameFromMagnet(magnet) : null;
  const hash = magnet ? infoHashFromMagnet(magnet) : null;
  useAppStore.getState().setPlayback({
    infoHash: hash && /^[a-f0-9]{40}$/.test(hash) ? hash : "",
    name: hint.name || guessed || "正在打开",
    magnet,
    phase: "starting",
    error: null,
    notice: null,
    downloadSpeed: 0,
    uploadSpeed: 0,
    numPeers: 0,
    progress: 0,
    downloaded: 0,
    length: 0,
    eta: Number.POSITIVE_INFINITY,
    files: [],
    fileIndex: 0,
    streamUrl: null,
    kind: hint.kind ?? null,
    subtitles: [],
    poster: hint.poster ?? (hash ? posterFor(hash) : null),
  });
  useAppStore.getState().setTab("player");

  if (isNativeBt() && ((typeof source === "string" && /^magnet:/i.test(source)) || source instanceof Uint8Array)) {
    await startNativeSource(gen, source, hint);
    return;
  }
  if (isNativeBt()) { stopNativePoll(); nativeFilesCache = []; void NativeTorrent.stop().catch(() => undefined); }
  try {
    const client = await ensureClient();
    if (gen !== slot.gen) return;
    await dropCurrent(client);
    if (gen !== slot.gen) return;
    useAppStore.getState().patchPlayback({ phase: "metadata" });

    const torrent = client.add(
      source,
      {
        strategy: "sequential",
        maxWebConns: 6,
        destroyStoreOnDestroy: true,
        announce: WSS_TRACKERS,
        storeCacheSlots: 80,
      },
      (ready) => {
        if (gen !== slot.gen) return;
        slot.torrent = ready;
        const files = mapFiles(ready.files ?? []);
        const index = pickIndex(files, hint.kind ?? null);
        selectOnly(index);
        publish();
      },
    );
    slot.torrent = torrent;
    torrent.on("error", (err) => {
      if (gen !== slot.gen) return;
      fail(gen, humanize(err));
    });
    ensureTick();
    publish();
  } catch (err) {
    fail(gen, humanize(err));
  }
}

export function focusFile(index: number) {
  if (isNativeBt() && nativeActive) { const target = nativeFilesCache.find((f) => f.index === index); if (target) useAppStore.getState().patchPlayback({ fileIndex: index, kind: target.kind }); void NativeTorrent.selectFile({ index }).then(() => NativeTorrent.getStatus({ includeFiles: false })).then((st) => { if (st.streamUrl) useAppStore.getState().patchPlayback({ streamUrl: st.streamUrl, fileIndex: st.fileIndex ?? index }); }).catch(() => undefined); return; }
  const torrent = slot.torrent;
  if (!torrent?.files?.[index]) return;
  selectOnly(index);
  publish();
}

export async function loadSubtitle(index: number): Promise<{ url: string; label: string; lang: string }> {
  if (isNativeBt() && nativeActive) {
    const res = await NativeTorrent.readSubtitle({ index });
    const vtt = /\.vtt$/i.test(res.name) ? res.text : srtToVtt(res.text);
    return { url: URL.createObjectURL(new Blob([vtt], { type: "text/vtt" })), label: subLabel(res.name), lang: subLang(res.name) };
  }
  const torrent = slot.torrent;
  const file = torrent?.files[index];
  if (!torrent || !file) throw new Error("找不到字幕");
  file.select(0);
  const buf = await file.arrayBuffer();
  torrent.files[slot.fileIndex]?.select(1);
  const text = new TextDecoder("utf-8", { fatal: false }).decode(new Uint8Array(buf));
  const vtt = /\.vtt$/i.test(file.name) ? text : srtToVtt(text);
  return {
    url: URL.createObjectURL(new Blob([vtt], { type: "text/vtt" })),
    label: subLabel(file.name),
    lang: subLang(file.name),
  };
}

export async function stopPlayback() {
  if (lastSubtitleBlobUrl) { try { URL.revokeObjectURL(lastSubtitleBlobUrl); } catch {} lastSubtitleBlobUrl = null; }
  slot.gen += 1;
  stopTick();
  if (isNativeBt()) { stopNativePoll(); void NativeTorrent.stop().catch(() => undefined); }
  const client = slot.client;
  const torrent = slot.torrent;
  slot.torrent = null;
  slot.savedHash = "";
  useAppStore.getState().setPlayback(null);
  if (client && torrent) {
    try {
      void Promise.resolve(client.remove(torrent, { destroyStore: true })).catch(() => undefined);
    } catch {
      /* already removed */
    }
  }
}

function srtToVtt(srt: string): string {
  const body = srt
    .replace(/^\uFEFF/, "")
    .replace(/\r+/g, "")
    .trim()
    .replace(/(\d{2}:\d{2}:\d{2}),(\d{3})/g, "$1.$2");
  return `WEBVTT\n\n${body}\n`;
}
