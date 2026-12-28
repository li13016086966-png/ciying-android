import { useSyncExternalStore } from "react";

export interface MediaSnap {
  paused: boolean;
  current: number;
  duration: number;
  muted: boolean;
  rate: number;
  buffered: number;
  ready: boolean;
}

const EMPTY: MediaSnap = {
  paused: true,
  current: 0,
  duration: 0,
  muted: false,
  rate: 1,
  buffered: 0,
  ready: false,
};

let current: HTMLMediaElement | null = null;
let snap: MediaSnap = EMPTY;
const listeners = new Set<() => void>();

function read(): MediaSnap {
  const el = current;
  if (!el) return EMPTY;
  let buffered = 0;
  try {
    if (el.buffered.length) buffered = el.buffered.end(el.buffered.length - 1);
  } catch {
    buffered = 0;
  }
  return {
    paused: el.paused,
    current: el.currentTime || 0,
    duration: Number.isFinite(el.duration) ? el.duration : 0,
    muted: el.muted,
    rate: el.playbackRate || 1,
    buffered,
    ready: true,
  };
}

function emit() {
  snap = read();
  listeners.forEach((listener) => listener());
}

export function bindMedia(el: HTMLMediaElement | null) {
  if (current) {
    current.removeEventListener("play", emit);
    current.removeEventListener("pause", emit);
    current.removeEventListener("timeupdate", emit);
    current.removeEventListener("durationchange", emit);
    current.removeEventListener("progress", emit);
    current.removeEventListener("ratechange", emit);
    current.removeEventListener("volumechange", emit);
  }
  current = el;
  if (current) {
    current.addEventListener("play", emit);
    current.addEventListener("pause", emit);
    current.addEventListener("timeupdate", emit);
    current.addEventListener("durationchange", emit);
    current.addEventListener("progress", emit);
    current.addEventListener("ratechange", emit);
    current.addEventListener("volumechange", emit);
  }
  emit();
}

export function getMedia() {
  return current;
}

export function toggleMedia() {
  const el = current;
  if (!el) return;
  if (el.paused) void el.play().catch(() => undefined);
  else el.pause();
}

export function seekBy(delta: number) {
  const el = current;
  if (!el || !Number.isFinite(el.duration)) return;
  el.currentTime = Math.min(el.duration, Math.max(0, (el.currentTime || 0) + delta));
}

export function seekTo(time: number) {
  if (!current) return;
  current.currentTime = time;
}

export function cycleRate() {
  const el = current;
  if (!el) return;
  const steps = [1, 1.25, 1.5, 2];
  const index = steps.findIndex((step) => Math.abs(step - el.playbackRate) < 0.01);
  el.playbackRate = steps[(index + 1) % steps.length] ?? 1;
  emit();
}

export function toggleMute() {
  if (!current) return;
  current.muted = !current.muted;
  emit();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useMediaSnap() {
  return useSyncExternalStore(subscribe, () => snap, () => EMPTY);
}
