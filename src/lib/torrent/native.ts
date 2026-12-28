import { Capacitor, registerPlugin } from "@capacitor/core";

export interface NativeFile {
  index: number;
  name: string;
  path: string;
  length: number;
}

export interface NativeStatus {
  phase: "idle" | "metadata" | "live" | "error";
  error?: string;
  streamUrl?: string;
  fileIndex?: number;
  name?: string;
  infoHash?: string;
  files?: NativeFile[];
  downloadSpeed?: number;
  uploadSpeed?: number;
  numPeers?: number;
  dhtNodes?: number;
  downloaded?: number;
  length?: number;
  progress?: number;
}

interface NativeTorrentPlugin {
  start(options: { magnet: string }): Promise<{ started: boolean }>;
  startFromTorrent(options: { base64: string; name?: string }): Promise<{ started: boolean }>;
  getStatus(options?: { includeFiles?: boolean }): Promise<NativeStatus>;
  selectFile(options: { index: number }): Promise<void>;
  readSubtitle(options: { index: number }): Promise<{ name: string; text: string }>;
  stop(): Promise<void>;
  openExternal(options: { uri: string }): Promise<void>;
  openStreamExternal(options: { url: string; mime?: string }): Promise<void>;
  openNativePlayer(opts: { url: string; title?: string }): Promise<{ ok: boolean }>;
}

export const isNativeBt = () => Capacitor.isNativePlatform();
export const NativeTorrent = registerPlugin<NativeTorrentPlugin>("NativeTorrent");


export async function openNativePlayer(url: string, title?: string): Promise<void> {
  if (!NativeTorrent || typeof NativeTorrent.openNativePlayer !== 'function') {
    throw new Error('当前环境不支持内置原生播放器');
  }
  await NativeTorrent.openNativePlayer({ url, title: title || '磁映原生播放' });
}
