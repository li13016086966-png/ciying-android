declare module "webtorrent" {
  export interface WtFile {
    name: string;
    path: string;
    length: number;
    downloaded: number;
    progress: number;
    select: (priority?: number) => void;
    deselect: () => void;
    readonly streamURL: string;
    arrayBuffer: (opts?: { start?: number; end?: number }) => Promise<ArrayBuffer>;
  }

  export interface WtTorrent {
    infoHash: string;
    name: string;
    magnetURI: string;
    files: WtFile[];
    ready: boolean;
    downloadSpeed: number;
    uploadSpeed: number;
    numPeers: number;
    length: number;
    on: (event: string, listener: (arg: Error) => void) => void;
  }

  export interface WtClient {
    add: (
      torrentId: string | Uint8Array,
      opts: Record<string, unknown>,
      ontorrent?: (torrent: WtTorrent) => void,
    ) => WtTorrent;
    remove: (torrentId: unknown, opts?: { destroyStore?: boolean }) => Promise<void>;
    createServer: (opts: { controller: ServiceWorkerRegistration }) => void;
    on: (event: "error", listener: (err: Error) => void) => void;
  }

  interface WtCtor {
    new (opts?: Record<string, unknown>): WtClient;
  }

  const WebTorrent: WtCtor;
  export default WebTorrent;
}
