export const WSS_TRACKERS = [
  "wss://tracker.openwebtorrent.com",
  "wss://tracker.btorrent.xyz",
  "wss://tracker.webtorrent.dev",
];

/** Accepts a complete magnet URI or a raw v1 BTIH hash. */
export function normalizeMagnet(input: string): string | null {
  const raw = input.trim().split(/\s+/)[0]?.replace(/^['\"]|['\"]$/g, "");
  if (!raw) return null;

  if (/^[a-f0-9]{40}$/i.test(raw) || /^[a-z2-7]{32}$/i.test(raw)) {
    return ensureTrackers(`magnet:?xt=urn:btih:${raw}`);
  }

  if (!/^magnet:\?/i.test(raw)) return null;
  try {
    const parsed = new URL(raw);
    const xtValues = parsed.searchParams.getAll("xt");
    const hasSupportedTopic = xtValues.some((value) =>
      /^urn:btih:(?:[a-f0-9]{40}|[a-z2-7]{32})$/i.test(value) || /^urn:btmh:1220[a-f0-9]{64}$/i.test(value),
    );
    if (!hasSupportedTopic) return null;
    return ensureTrackers(parsed.toString());
  } catch {
    return null;
  }
}

export function ensureTrackers(magnet: string): string {
  try {
    const parsed = new URL(magnet);
    const existing = parsed.searchParams.getAll("tr").map((value) => value.toLowerCase());
    for (const tracker of WSS_TRACKERS) {
      if (!existing.includes(tracker.toLowerCase())) parsed.searchParams.append("tr", tracker);
    }
    return parsed.toString().replace(/xt=urn%3A(btih|btmh)%3A/gi, "xt=urn:$1:");
  } catch {
    return magnet;
  }
}

export function nameFromMagnet(magnet: string): string | null {
  try {
    return new URL(magnet).searchParams.get("dn");
  } catch {
    return null;
  }
}

export function infoHashFromMagnet(magnet: string): string | null {
  try {
    const topics = new URL(magnet).searchParams.getAll("xt");
    const topic = topics.find((value) => /^urn:(btih|btmh):/i.test(value));
    const match = topic?.match(/^urn:btih:([a-z0-9]+)$/i) ?? topic?.match(/^urn:btmh:1220([a-f0-9]{64})$/i);
    return match?.[1]?.toLowerCase() ?? null;
  } catch {
    return null;
  }
}
