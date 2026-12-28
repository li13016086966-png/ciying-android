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


export interface NetworkSettings {
  maxConnections: number;
  downloadLimitBps: number;
  uploadLimitBps: number;
}

export async function getNetworkSettings(): Promise<NetworkSettings> {
  if (!NativeTorrent || typeof (NativeTorrent as any).getNetworkSettings !== 'function') {
    return { maxConnections: 200, downloadLimitBps: 0, uploadLimitBps: 0 };
  }
  return (NativeTorrent as any).getNetworkSettings();
}

export async function applyNetworkSettings(opts: Partial<NetworkSettings>): Promise<NetworkSettings> {
  if (!NativeTorrent || typeof (NativeTorrent as any).applyNetworkSettings !== 'function') {
    throw new Error('当前环境不支持原生限速设置');
  }
  return (NativeTorrent as any).applyNetworkSettings(opts);
}

export async function pauseNativeTask(): Promise<{ paused: boolean }> {
  if (!NativeTorrent || typeof (NativeTorrent as any).pauseTask !== 'function') {
    throw new Error('当前环境不支持原生暂停');
  }
  return (NativeTorrent as any).pauseTask();
}

export async function resumeNativeTask(): Promise<{ paused: boolean }> {
  if (!NativeTorrent || typeof (NativeTorrent as any).resumeTask !== 'function') {
    throw new Error('当前环境不支持原生继续');
  }
  return (NativeTorrent as any).resumeTask();
}


export interface NativeTaskItem {
  hash: string;
  magnet: string;
  title: string;
  addedAt: number;
  updatedAt: number;
  active: boolean;
  paused: boolean;
  progress: number;
  downloadSpeed: number;
  numPeers: number;
}

export async function listNativeTasks(): Promise<NativeTaskItem[]> {
  if (!NativeTorrent || typeof (NativeTorrent as any).listTasks !== 'function') return [];
  const res = await (NativeTorrent as any).listTasks();
  return Array.isArray(res?.tasks) ? res.tasks : [];
}

export async function pauseNativeTaskByHash(hash: string): Promise<void> {
  if (!NativeTorrent || typeof (NativeTorrent as any).pauseTaskByHash !== 'function') return;
  await (NativeTorrent as any).pauseTaskByHash({ hash });
}

export async function resumeNativeTaskByHash(hash: string): Promise<void> {
  if (!NativeTorrent || typeof (NativeTorrent as any).resumeTaskByHash !== 'function') return;
  await (NativeTorrent as any).resumeTaskByHash({ hash });
}

export async function removeNativeTaskByHash(hash: string): Promise<void> {
  if (!NativeTorrent || typeof (NativeTorrent as any).removeTaskByHash !== 'function') return;
  await (NativeTorrent as any).removeTaskByHash({ hash });
}


export interface StorageStats {
  path: string;
  usedBytes: number;
  availableBytes?: number;
}

export async function getStorageStats(): Promise<StorageStats> {
  if (!NativeTorrent || typeof (NativeTorrent as any).getStorageStats !== 'function') {
    return { path: '', usedBytes: 0, availableBytes: -1 };
  }
  return (NativeTorrent as any).getStorageStats();
}

export async function clearDownloads(): Promise<void> {
  if (!NativeTorrent || typeof (NativeTorrent as any).clearDownloads !== 'function') return;
  await (NativeTorrent as any).clearDownloads();
}
