import { isNativeBt } from "@/lib/torrent/native";
import { useEffect, useRef, useState } from "react";
import {
  Activity,
  ArrowRight,
  Check,
  Clipboard,
  Clock3,
  FileUp,
  Film,
  History,
  Info,
  Link2,
  LoaderCircle,
  Magnet,
  Play,
  Radio,
  ShieldCheck,
  Trash2,
  TriangleAlert,
  X,
} from "lucide-react";
import { CATALOG, type CatalogItem } from "@/lib/torrent/catalog";
import { formatWhen } from "@/lib/format";
import { normalizeMagnet } from "@/lib/magnet";
import { useAppStore, type Tab } from "@/lib/torrent/store";
import { playSource } from "@/lib/torrent/engine";
import { Player } from "@/components/player";

const NAV: { id: Tab; label: string; Icon: typeof Film }[] = [
  { id: "library", label: "片库", Icon: Film },
  { id: "player", label: "播放器", Icon: Play },
  { id: "history", label: "播放记录", Icon: History },
];

function Brand() {
  return (
    <div className="brand-lockup">
      <div className="brand-mark"><Magnet size={19} strokeWidth={2.1} /></div>
      <div>
        <div className="brand-name">磁映</div>
        <div className="brand-caption">CIYING PLAYER</div>
      </div>
    </div>
  );
}

function NavItems({ compact = false }: { compact?: boolean }) {
  const tab = useAppStore((state) => state.tab);
  const setTab = useAppStore((state) => state.setTab);
  return (
    <nav className={compact ? "mobile-nav" : "side-nav"} aria-label="主导航">
      {NAV.map(({ id, label, Icon }) => (
        <button
          type="button"
          key={id}
          className={`nav-item ${tab === id ? "active" : ""}`}
          onClick={() => setTab(id)}
          aria-current={tab === id ? "page" : undefined}
        >
          <Icon size={18} strokeWidth={1.8} />
          <span>{label}</span>
          {id === "history" && !compact && <span className="nav-count">本地</span>}
        </button>
      ))}
    </nav>
  );
}

function MagnetComposer() {
  const draft = useAppStore((state) => state.draft);
  const draftError = useAppStore((state) => state.draftError);
  const setDraft = useAppStore((state) => state.setDraft);
  const setDraftError = useAppStore((state) => state.setDraftError);
  const setTab = useAppStore((state) => state.setTab);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const [busy, setBusy] = useState(false);
  const [pasteState, setPasteState] = useState<"idle" | "done" | "error">("idle");
  const fileRef = useRef<HTMLInputElement>(null);

  async function start(magnet: string, name?: string) {
    const normalized = normalizeMagnet(magnet);
    if (!normalized) {
      setDraftError("这不是有效的磁力链接。请粘贴 magnet 链接或 40 位 BTIH 哈希。 ");
      return;
    }
    setBusy(true);
    setDraftError(null);
    try {
      await playSource(normalized, name ? { name } : {});
      setTab("player");
    } finally {
      setBusy(false);
    }
  }

  async function paste() {
    try {
      const value = await navigator.clipboard.readText();
      if (!value.trim()) {
        setPasteState("error");
        return;
      }
      setDraft(value.trim());
      setPasteState("done");
      window.setTimeout(() => setPasteState("idle"), 1800);
      inputRef.current?.focus();
    } catch {
      setPasteState("error");
      window.setTimeout(() => setPasteState("idle"), 1800);
    }
  }

  async function readTorrentFile(file: File) {
    setBusy(true);
    setDraftError(null);
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      await playSource(bytes, { name: file.name });
      setTab("player");
    } catch {
      setDraftError("无法读取这个种子文件，请检查文件是否完整。");
    } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  return (
    <section className="composer-card" aria-label="打开磁力链接">
      <div className="composer-topline">
        <div className="composer-icon"><Link2 size={17} /></div>
        <div>
          <div className="composer-title">添加磁力链接</div>
          <div className="composer-subtitle">粘贴 magnet URI，或输入 BTIH 哈希值</div>
        </div>
        <span className="private-chip"><ShieldCheck size={13} /> 本机处理</span>
      </div>
      <textarea
        ref={inputRef}
        className="magnet-input"
        value={draft}
        onChange={(event) => setDraft(event.target.value)}
        onKeyDown={(event) => {
          if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
            event.preventDefault();
            void start(draft);
          }
        }}
        placeholder="magnet:?xt=urn:btih:..."
        rows={3}
        spellCheck={false}
        aria-label="磁力链接"
      />
      {draftError && <div className="form-error"><TriangleAlert size={14} /> {draftError}</div>}
      <div className="composer-actions">
        <div className="composer-secondary-actions">
          <button type="button" className="quiet-button" onClick={() => void paste()}>
            {pasteState === "done" ? <Check size={15} /> : <Clipboard size={15} />}
            {pasteState === "error" ? "无法读取剪贴板" : pasteState === "done" ? "已粘贴" : "从剪贴板粘贴"}
          </button>
          <button type="button" className="quiet-button" onClick={() => fileRef.current?.click()}>
            <FileUp size={15} /> 导入 .torrent
          </button>
          <input
            ref={fileRef}
            className="sr-only"
            type="file"
            accept=".torrent,application/x-bittorrent"
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (file) void readTorrentFile(file);
            }}
          />
        </div>
        <button type="button" className="primary-button" disabled={busy || !draft.trim()} onClick={() => void start(draft)}>
          {busy ? <LoaderCircle className="spin" size={16} /> : <Play size={15} fill="currentColor" />}
          {busy ? "正在打开" : "开始播放"}
          {!busy && <ArrowRight size={15} />}
        </button>
      </div>
      <div className="composer-footnote">快捷键 Ctrl / ⌘ + Enter · 仅串流播放，不会自动保存整部影片</div>
    </section>
  );
}

function CatalogCard({ item, index }: { item: CatalogItem; index: number }) {
  const setTab = useAppStore((state) => state.setTab);
  const [opening, setOpening] = useState(false);
  async function open() {
    setOpening(true);
    try {
      await playSource(item.magnet, { name: item.title, poster: item.poster, kind: item.kind });
      setTab("player");
    } finally {
      setOpening(false);
    }
  }
  return (
    <button type="button" className={`catalog-card catalog-card-${index}`} onClick={() => void open()} disabled={opening}>
      <div className="poster-frame">
        <img src={item.poster} alt={`${item.title} 海报`} loading="lazy" />
        <span className="poster-play">{opening ? <LoaderCircle className="spin" size={19} /> : <Play size={18} fill="currentColor" />}</span>
        <span className="poster-kind">{item.kind === "audio" ? "音频" : "影片"}</span>
      </div>
      <div className="catalog-title-row">
        <span className="catalog-title">{item.title}</span>
        <span className="catalog-year">{item.year}</span>
      </div>
      <div className="catalog-meta">{item.meta} <span>·</span> {item.license}</div>
      <div className="catalog-description">{item.blurb}</div>
    </button>
  );
}

function LibraryView() {
  const setTab = useAppStore((state) => state.setTab);
  return (
    <div className="page-stack">
      <section className="hero-block">
        <div className="eyebrow"><span className="eyebrow-dot" /> YOUR PERSONAL STREAMING DECK</div>
        <h1>让链接，<br className="mobile-break" />直接成为画面。</h1>
        <p className="hero-copy">把磁力链接交给磁映。找到可用的节点后，从文件开头开始串流，不必等完整下载。</p>
        <MagnetComposer />
        <div className="hero-foot">
          <span><Radio size={14} /> P2P 实时连接</span>
          <span><Activity size={14} /> 速度与节点状态</span>
          <span><ShieldCheck size={14} /> 历史记录仅保存在本机</span>
        </div>
      </section>

      <section className="catalog-section">
        <div className="section-heading">
          <div>
            <div className="eyebrow">OPEN MOVIE COLLECTION</div>
            <h2>先从一部开放影片开始</h2>
            <p>这些示例来自开放影片项目，适合测试浏览器串流能力。</p>
          </div>
          <button className="text-button" type="button" onClick={() => setTab("history")}>查看记录 <ArrowRight size={14} /></button>
        </div>
        <div className="catalog-grid">{CATALOG.map((item, index) => <CatalogCard item={item} index={index} key={item.id} />)}</div>
      </section>

      <section className="compat-note">
        <div className="compat-icon"><Info size={17} /></div>
        <div>
          {isNativeBt() ? (
            <>
              <h3>关于 Android 原生 BT 引擎</h3>
              <p>当前已启用原生 <strong>libtorrent4j（TCP / UDP / DHT）</strong> 引擎，支持普通磁力链接与 <strong>.torrent</strong> 种子导入。若遇到 WebView 不支持的视频编码（如部分 MKV / HEVC / AC3），可在缓冲达到 2MB 或 5% 后点击「外部播放器」交给 VLC / MX Player 播放。请仅播放你有权访问的内容。</p>
            </>
          ) : (
            <>
              <h3>关于浏览器端 BT 连接</h3>
              <p>网页版使用 WebTorrent，只能连接支持 WebRTC 的节点或读取链接里的 Web Seed；普通 TCP / UDP 磁力链接通常无法直接在浏览器中播放。请仅播放你有权访问的内容。</p>
            </>
          )}
        </div>
      </section>
    </div>
  );
}

function HistoryView() {
  const history = useAppStore((state) => state.history);
  const forget = useAppStore((state) => state.forget);
  const clearHistory = useAppStore((state) => state.clearHistory);
  const setTab = useAppStore((state) => state.setTab);
  const [clearing, setClearing] = useState(false);
  async function replay(item: (typeof history)[number]) {
    await playSource(item.magnet, { name: item.name, poster: item.poster, kind: item.kind === "other" ? null : item.kind });
    setTab("player");
  }
  return (
    <div className="history-page page-stack">
      <div className="page-header-row">
        <div>
          <div className="eyebrow">YOUR RECENT PLAYS</div>
          <h1>播放记录</h1>
          <p>只保存在当前设备的浏览器中。</p>
        </div>
        {history.length > 0 && <button className="quiet-button danger-quiet" type="button" onClick={() => setClearing(true)}><Trash2 size={15} /> 清空记录</button>}
      </div>
      {history.length === 0 ? (
        <div className="empty-state">
          <div className="empty-icon"><Clock3 size={23} /></div>
          <h2>这里暂时还没有记录</h2>
          <p>打开一条磁力链接，播放记录会自动出现在这里。</p>
          <button type="button" className="primary-button" onClick={() => setTab("library")}>添加第一条链接 <ArrowRight size={15} /></button>
        </div>
      ) : (
        <div className="history-list">
          {history.map((item) => (
            <div className="history-row" key={item.infoHash}>
              <button className="history-main" type="button" onClick={() => void replay(item)}>
                <div className="history-poster">{item.poster ? <img src={item.poster} alt="" /> : <Film size={20} />}</div>
                <div className="history-copy">
                  <strong>{item.name}</strong>
                  <span>{item.infoHash.slice(0, 12)}…</span>
                  <small>{formatWhen(item.playedAt)}</small>
                </div>
              </button>
              <button className="icon-button" type="button" aria-label={`删除 ${item.name}`} onClick={() => forget(item.infoHash)}><X size={17} /></button>
            </div>
          ))}
        </div>
      )}
      {clearing && <div className="confirm-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setClearing(false); }}>
        <div className="confirm-card" role="dialog" aria-modal="true" aria-labelledby="clear-title">
          <div className="confirm-icon"><Trash2 size={19} /></div>
          <h2 id="clear-title">清空播放记录？</h2>
          <p>这只会删除本机保存的记录，不会影响磁力链接或其他设备。</p>
          <div className="confirm-actions"><button className="quiet-button" type="button" onClick={() => setClearing(false)}>取消</button><button className="primary-button" type="button" onClick={() => { clearHistory(); setClearing(false); }}>确认清空</button></div>
        </div>
      </div>}
    </div>
  );
}

export function Shell() {
  const tab = useAppStore((state) => state.tab);
  useEffect(() => {
    const win = window as { __ciyingPendingMagnet?: string; __ciyingPendingTorrent?: { base64?: string; name?: string } };
    if (win.__ciyingPendingMagnet) {
      const m = win.__ciyingPendingMagnet;
      delete win.__ciyingPendingMagnet;
      const fixed = normalizeMagnet(m);
      if (fixed) void playSource(fixed);
    }
    if (win.__ciyingPendingTorrent?.base64) {
      const t = win.__ciyingPendingTorrent;
      delete win.__ciyingPendingTorrent;
      try {
        const bin = atob(t.base64!);
        const bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        void playSource(bytes, { name: t.name || "imported.torrent" });
      } catch { /* ignore */ }
    }
  }, []);
  const playback = useAppStore((state) => state.playback);
  const setTab = useAppStore((state) => state.setTab);
  const [hydrated, setHydrated] = useState(false);

  useEffect(() => {
    void useAppStore.persist.rehydrate().finally(() => setHydrated(true));
  }, []);

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <Brand />
        <NavItems />
        <div className="sidebar-bottom">
          <div className="sidebar-status"><span className="status-light" /> {isNativeBt() ? "原生 BT 引擎就绪" : "浏览器串流就绪"}</div>
          <div className="sidebar-version">{isNativeBt() ? "CIYING · NATIVE BT" : "CIYING · WEB PLAYER"}</div>
        </div>
      </aside>
      <div className="main-column">
        <header className="topbar">
          <div className="topbar-mobile-brand"><Brand /></div>
          <div className="breadcrumb"><span>磁映</span><span className="breadcrumb-slash">/</span><strong>{NAV.find((item) => item.id === tab)?.label ?? "片库"}</strong></div>
          <div className="topbar-right"><span className="topbar-tag"><span /> {isNativeBt() ? "TCP/UDP · DHT" : "WEBRTC P2P"}</span><div className="topbar-divider" /><button type="button" className="topbar-help" onClick={() => setTab("library")}><Info size={16} /><span>使用说明</span></button></div>
        </header>
        <main className="main-content" key={tab}>
          {!hydrated ? <div className="loading-state"><LoaderCircle className="spin" size={20} /> 正在载入本地记录…</div> : tab === "library" ? <LibraryView /> : tab === "player" ? <Player /> : <HistoryView />}
        </main>
        {playback && tab !== "player" && (
          <button className="mini-player" type="button" onClick={() => setTab("player")}>
            <div className="mini-player-art">{playback.poster ? <img src={playback.poster} alt="" /> : <Film size={18} />}</div>
            <div className="mini-player-copy"><strong>{playback.name}</strong><span>{playback.phase === "live" ? "正在串流" : playback.phase === "error" ? "播放遇到问题" : "正在连接节点"}</span></div>
            <div className="mini-player-action"><Play size={16} fill="currentColor" /></div>
          </button>
        )}
        <footer className="mobile-dock"><NavItems compact /></footer>
      </div>
    </div>
  );
}
