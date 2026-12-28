import sintelPoster from "@/assets/posters/sintel.jpg";
import bbbPoster from "@/assets/posters/bbb.jpg";
import tosPoster from "@/assets/posters/tos.jpg";
import cosmosPoster from "@/assets/posters/cosmos.png";
import wiredPoster from "@/assets/posters/wired.jpg";

export type CatalogKind = "video" | "audio";

export interface CatalogItem {
  id: string;
  title: string;
  year: string;
  meta: string;
  license: string;
  maker: string;
  bytes: number;
  kind: CatalogKind;
  poster: string;
  blurb: string;
  magnet: string;
  infoHash: string;
  suggest?: boolean;
}

const TRACKERS =
  "tr=udp%3A%2F%2Fexplodie.org%3A6969&tr=udp%3A%2F%2Ftracker.opentrackr.org%3A1337&tr=wss%3A%2F%2Ftracker.btorrent.xyz&tr=wss%3A%2F%2Ftracker.openwebtorrent.com&tr=wss%3A%2F%2Ftracker.webtorrent.dev";

function magnet(hash: string, name: string, file: string): string {
  return `magnet:?xt=urn:btih:${hash}&dn=${encodeURIComponent(name)}&${TRACKERS}&ws=${encodeURIComponent("https://webtorrent.io/torrents/")}&xs=${encodeURIComponent(`https://webtorrent.io/torrents/${file}`)}`;
}

export const CATALOG: CatalogItem[] = [
  {
    id: "sintel",
    title: "Sintel",
    year: "2010",
    meta: "15 分钟",
    license: "CC BY",
    maker: "Blender",
    bytes: 129241752,
    kind: "video",
    poster: sintelPoster,
    blurb: "寻找小龙的开放短片。体积适中，适合先试浏览器串流。",
    infoHash: "08ada5a7a6183aae1e09d831df6748d566095a10",
    magnet: magnet("08ada5a7a6183aae1e09d831df6748d566095a10", "Sintel", "sintel.torrent"),
    suggest: true,
  },
  {
    id: "bbb",
    title: "Big Buck Bunny",
    year: "2008",
    meta: "10 分钟",
    license: "CC BY",
    maker: "Blender",
    bytes: 276134947,
    kind: "video",
    poster: bbbPoster,
    blurb: "大兔子的森林故事。经典开放电影，画质更高、体积也更大。",
    infoHash: "dd8255ecdc7ca55fb0bbf81323d87062db1f6d1c",
    magnet: magnet("dd8255ecdc7ca55fb0bbf81323d87062db1f6d1c", "Big Buck Bunny", "big-buck-bunny.torrent"),
  },
  {
    id: "cosmos",
    title: "Cosmos Laundromat",
    year: "2015",
    meta: "12 分钟",
    license: "CC BY",
    maker: "Blender",
    bytes: 220087570,
    kind: "video",
    poster: cosmosPoster,
    blurb: "一只羊的宇宙洗衣店。带多语言字幕，可在播放器里切换。",
    infoHash: "c9e15763f722f23e98a29decdfae341b98d53056",
    magnet: magnet(
      "c9e15763f722f23e98a29decdfae341b98d53056",
      "Cosmos Laundromat",
      "cosmos-laundromat.torrent",
    ),
  },
  {
    id: "tos",
    title: "Tears of Steel",
    year: "2012",
    meta: "12 分钟",
    license: "CC BY",
    maker: "Blender",
    bytes: 571346576,
    kind: "video",
    poster: tosPoster,
    blurb: "阿姆斯特丹的科幻短片。WebM，体积很大，网络不稳时会等更久。",
    infoHash: "209c8226b299b308beaf2b9cd3fb49212dbd13ec",
    magnet: magnet("209c8226b299b308beaf2b9cd3fb49212dbd13ec", "Tears of Steel", "tears-of-steel.torrent"),
  },
  {
    id: "wired",
    title: "WIRED CD",
    year: "2004",
    meta: "16 首",
    license: "CC",
    maker: "WIRED",
    bytes: 56070710,
    kind: "audio",
    poster: wiredPoster,
    blurb: "随刊样本唱片 Rip. Sample. Mash. Share。点开后可以逐首切换。",
    infoHash: "a88fda5954e89178c372716a6a78b8180ed4dad3",
    magnet: magnet(
      "a88fda5954e89178c372716a6a78b8180ed4dad3",
      "The WIRED CD - Rip. Sample. Mash. Share",
      "wired-cd.torrent",
    ),
  },
];

export function posterFor(infoHash: string): string | null {
  const key = infoHash.toLowerCase();
  return CATALOG.find((item) => item.infoHash === key)?.poster ?? null;
}
