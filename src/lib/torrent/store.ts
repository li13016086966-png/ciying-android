import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";

export type Tab = "library" | "player" | "history";
export type Phase = "idle" | "starting" | "metadata" | "live" | "error";
export type FileKind = "video" | "audio" | "image" | "subtitle" | "other";

export interface MediaFile {
  index: number;
  name: string;
  path: string;
  length: number;
  kind: FileKind;
}

export interface SubtitleCue {
  index: number;
  lang: string;
  label: string;
}

export interface Playback {
  infoHash: string;
  name: string;
  magnet: string;
  phase: Phase;
  error: string | null;
  notice: string | null;
  downloadSpeed: number;
  uploadSpeed: number;
  numPeers: number;
  dhtNodes?: number;
  progress: number;
  downloaded: number;
  length: number;
  eta: number;
  files: MediaFile[];
  fileIndex: number;
  streamUrl: string | null;
  kind: FileKind | null;
  subtitles: SubtitleCue[];
  poster: string | null;
}

export interface HistoryItem {
  infoHash: string;
  name: string;
  magnet: string;
  poster: string | null;
  kind: "video" | "audio" | "other";
  playedAt: number;
}

interface AppState {
  tab: Tab;
  draft: string;
  draftError: string | null;
  history: HistoryItem[];
  playback: Playback | null;
  setTab: (tab: Tab) => void;
  setDraft: (value: string) => void;
  setDraftError: (value: string | null) => void;
  setPlayback: (playback: Playback | null) => void;
  patchPlayback: (partial: Partial<Playback>) => void;
  remember: (item: HistoryItem) => void;
  forget: (infoHash: string) => void;
  clearHistory: () => void;
}

export const useAppStore = create<AppState>()(
  persist(
    (set) => ({
      tab: "library",
      draft: "",
      draftError: null,
      history: [],
      playback: null,
      setTab: (tab) => set({ tab }),
      setDraft: (draft) => set({ draft, draftError: null }),
      setDraftError: (draftError) => set({ draftError }),
      setPlayback: (playback) => set({ playback }),
      patchPlayback: (partial) =>
        set((state) => ({
          playback: state.playback ? { ...state.playback, ...partial } : state.playback,
        })),
      remember: (item) =>
        set((state) => ({
          history: [item, ...state.history.filter((entry) => entry.infoHash !== item.infoHash)].slice(0, 30),
        })),
      forget: (infoHash) =>
        set((state) => ({
          history: state.history.filter((entry) => entry.infoHash !== infoHash),
        })),
      clearHistory: () => set({ history: [] }),
    }),
    {
      name: "ciying-history",
      skipHydration: true,
      storage: createJSONStorage(() => localStorage),
      partialize: (state) => ({ history: state.history }),
    },
  ),
);
