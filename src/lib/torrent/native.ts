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
}

export const isNativeBt = () => Capacitor.isNativePlatform();
export const NativeTorrent = registerPlugin<NativeTorrentPlugin>("NativeTorrent");
