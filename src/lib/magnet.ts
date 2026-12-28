export const PUBLIC_TRACKERS = [
  "udp://tracker.opentrackr.org:1337/announce",
  "udp://open.stealth.si:80/announce",
  "udp://tracker.torrent.eu.org:451/announce",
  "udp://exodus.desync.com:6969/announce",
  "udp://tracker.openbittorrent.com:6969/announce",
  "udp://explodie.org:6969/announce",
  "https://tracker.tamersunion.org:443/announce",
  "http://tracker.openbittorrent.com:80/announce",
];

export const WSS_TRACKERS = [
  "wss://tracker.openwebtorrent.com",
  "wss://tracker.btorrent.xyz",
  "wss://tracker.webtorrent.dev",
];

function decodeXtColons(uri: string): string {
  return uri.replace(/xt=urn%3A(btih|btmh)%3A/gi, "xt=urn:$1:");
}

function cleanInput(input: string): string {
  return input
    .replace(/[\u200B-\u200D\uFEFF]/g, "")
    .replace(/：/g, ":")
    .replace(/？/g, "?")
    .replace(/＆/g, "&")
    .replace(/＝/g, "=")
    .trim();
}

export function repairMagnet(input: string): { magnet: string; changes: string[] } | null {
  const changes: string[] = [];
  const cleaned = cleanInput(input);
  if (!cleaned) return null;
  if (cleaned !== input.trim()) changes.push("已清理隐藏字符/全角符号");

  const decoded = decodeXtColons(cleaned);
  if (decoded !== cleaned) changes.push("已还原 urn:btih 冒号编码");

  let raw = "";
  const magIdx = decoded.search(/magnet:\?/i);
  if (magIdx >= 0) {
    // 截取到换行/引号/尖括号为止，保留 dn= 中未编码的空格并转为 %20
    const slice = decoded.slice(magIdx).split(/[\r\n"'<>]/, 1)[0] ?? "";
    const noTabs = slice.replace(/\t+/g, " ").trim();
    raw = noTabs.replace(/ +/g, "%20");
    if (magIdx > 0 || decoded !== raw) changes.push("已提取并修复磁力链空格/前后缀");
  } else {
    const firstToken = decoded.split(/\s+/)[0]?.replace(/^['"]|['"]$/g, "") ?? "";
    const hexMatch = (/^[a-f0-9]{40}$/i.test(firstToken) ? firstToken : null) ?? decoded.match(/\b([a-f0-9]{40})\b/i)?.[1];
    const b32Match = (/^[a-z2-7]{32}$/i.test(firstToken) ? firstToken : null) ?? decoded.match(/\b([a-z2-7]{32})\b/i)?.[1];
    const hash = hexMatch ?? b32Match;
    if (!hash) return null;
    raw = `magnet:?xt=urn:btih:${hash.toLowerCase()}`;
    changes.push("已将哈希值补全为标准 magnet 链接");
  }

  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    return null;
  }

  const xtValues = parsed.searchParams.getAll("xt");
  const validXt = xtValues.filter(
    (v) => /^urn:btih:(?:[a-f0-9]{40}|[a-z2-7]{32})$/i.test(v) || /^urn:btmh:1220[a-f0-9]{64}$/i.test(v),
  );
  if (!validXt.length) {
    const hashFallback = decoded.match(/btih[^a-f0-9]*([a-f0-9]{40})/i)?.[1];
    if (!hashFallback) return null;
    validXt.push(`urn:btih:${hashFallback.toLowerCase()}`);
    changes.push("已修复异常 xt 参数");
  }

  const out = new URL("magnet:?");
  out.searchParams.set(
    "xt",
    validXt[0]!.replace(/^urn:(btih|btmh):([a-z0-9]+)$/i, (_, k, h) => `urn:${k.toLowerCase()}:${h.toLowerCase()}`),
  );

  const dn = parsed.searchParams.get("dn");
  if (dn) out.searchParams.set("dn", dn.trim());

  const wsSeen = new Set<string>();
  for (const ws of parsed.searchParams.getAll("ws")) {
    const trimmed = ws.trim();
    if (/^https?:\/\//i.test(trimmed) && !wsSeen.has(trimmed)) {
      wsSeen.add(trimmed);
      out.searchParams.append("ws", trimmed);
    }
  }

  const trSeen = new Set<string>();
  for (const tr of parsed.searchParams.getAll("tr")) {
    const trimmed = tr.trim();
    if (/^(wss|https?|udp):\/\//i.test(trimmed) && !trSeen.has(trimmed.toLowerCase())) {
      trSeen.add(trimmed.toLowerCase());
      out.searchParams.append("tr", trimmed);
    }
  }
  let addedWss = 0;
  for (const tracker of [...PUBLIC_TRACKERS, ...WSS_TRACKERS]) {
    if (!trSeen.has(tracker.toLowerCase())) {
      trSeen.add(tracker.toLowerCase());
      out.searchParams.append("tr", tracker);
      addedWss++;
    }
  }
  if (addedWss > 0) changes.push(`已补全 ${addedWss} 个 WebRTC 节点服务器`);

  return { magnet: decodeXtColons(out.toString()), changes };
}

export function normalizeMagnet(input: string): string | null {
  return repairMagnet(input)?.magnet ?? null;
}

export function ensureTrackers(magnet: string): string {
  return repairMagnet(magnet)?.magnet ?? decodeXtColons(magnet);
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
    const topics = new URL(decodeXtColons(magnet)).searchParams.getAll("xt");
    const topic = topics.find((value) => /^urn:(btih|btmh):/i.test(value));
    const match = topic?.match(/^urn:btih:([a-z0-9]+)$/i) ?? topic?.match(/^urn:btmh:1220([a-f0-9]{64})$/i);
    return match?.[1]?.toLowerCase() ?? null;
  } catch {
    return null;
  }
}
