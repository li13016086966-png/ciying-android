import { isNativeBt, NativeTorrent, openNativePlayer } from "@/lib/torrent/native";
import { useEffect, useRef, useState, type CSSProperties } from "react";
import {
  ArrowDown,
  ArrowLeft,
  Captions,
  Check,
  ChevronDown,
  Clock3,
  FileVideo,
  Film,
  Gauge,
  Headphones,
  LoaderCircle,
  Maximize,
  Pause,
  Play,
  Radio,
  RotateCcw,
  RotateCw,
  ShieldCheck,
  Signal,
  Square,
  Volume2,
  VolumeX,
  AlertCircle,
} from "lucide-react";
import { formatBytes, formatClock, formatEta, formatPercent, formatSpeed } from "@/lib/format";
import { useAppStore, type Playback as PlaybackState } from "@/lib/torrent/store";
import { focusFile, loadSubtitle, stopPlayback } from "@/lib/torrent/engine";
import { bindMedia, cycleRate, getMedia, seekBy, seekTo, toggleMedia, toggleMute, useMediaSnap } from "@/lib/torrent/media";

function StatusPill({ phase }: { phase: string }) {
  const label = phase === "live" ? "正在串流" : phase === "error" ? "连接失败" : phase === "metadata" ? "正在寻找文件" : "正在启动";
  return <span className={`phase-pill phase-${phase}`}><span />{label}</span>;
}

function SubtitleTrack({ index }: { index: number | null }) {
  const [track, setTrack] = useState<{ url: string; label: string; lang: string } | null>(null);
  useEffect(() => {
    let alive = true;
    let currentUrl: string | null = null;
    if (index === null) {
      setTrack(null);
      return () => { alive = false; };
    }
    void loadSubtitle(index).then((loaded) => {
      if (!alive) {
        URL.revokeObjectURL(loaded.url);
        return;
      }
      currentUrl = loaded.url;
      setTrack({ url: loaded.url, label: loaded.label, lang: loaded.lang || "und" });
    }).catch(() => setTrack(null));
    return () => {
      alive = false;
      if (currentUrl) URL.revokeObjectURL(currentUrl);
    };
  }, [index]);
  if (!track) return null;
  return <track kind="subtitles" src={track.url} srcLang={track.lang} label={track.label} default />;
}

function VideoStage({ streamUrl, kind, poster, subtitleIndex }: { streamUrl: string | null; kind: string | null; poster: string | null; subtitleIndex: number | null }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const audioRef = useRef<HTMLAudioElement>(null);
  const [mediaError, setMediaError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  useEffect(() => { setMediaError(null); }, [streamUrl]);
  useEffect(() => {
    const media = kind === "audio" ? audioRef.current : kind === "video" ? videoRef.current : null;
    bindMedia(media);
    return () => bindMedia(null);
  }, [kind, streamUrl]);

  if (!streamUrl || (kind !== "video" && kind !== "audio" && kind !== "image")) {
    return <div className="video-stage-placeholder">
      {poster ? <img className="placeholder-poster" src={poster} alt="" /> : <div className="placeholder-mark"><Film size={32} /></div>}
      <div className="stage-placeholder-overlay"><LoaderCircle className="spin" size={22} /><span>正在准备播放画面</span></div>
    </div>;
  }
  if (kind === "image") return <div className="image-stage"><img src={streamUrl} alt="种子图片文件" /></div>;
  if (kind === "audio") return <div className="audio-stage">
    <div className="audio-art">{poster ? <img src={poster} alt="" /> : <Headphones size={46} strokeWidth={1.2} />}</div>
    <div className="audio-stage-copy"><span>NOW PLAYING</span><strong>音频串流</strong><small>使用下方控制栏播放与调整进度</small></div>
    <audio key={reloadKey} ref={audioRef} src={streamUrl} preload="metadata" onError={() => { bindMedia(null); setMediaError("音频解码失败或流暂时中断"); }} />
  </div>;
  return <div className="video-stage">
    <video key={reloadKey} ref={videoRef} src={streamUrl} poster={poster ?? undefined} playsInline preload="metadata" onError={() => { bindMedia(null); setMediaError("WebView 不支持该视频编码/音轨（如 MKV/HEVC/AC3）或流暂时中断"); }}>
      {subtitleIndex !== null && <SubtitleTrack index={subtitleIndex} />}
    </video>
    {mediaError && <div className="stage-error" style={{ zIndex: 6 }}><AlertCircle size={24} /><strong>播放出错</strong><span>{mediaError}</span><div style={{ display: "flex", gap: 8, flexWrap: "wrap", justifyContent: "center" }}><button className="quiet-button" type="button" onClick={() => { setMediaError(null); setReloadKey((k) => k + 1); }}>重试加载</button>{isNativeBt() && streamUrl && {isNativeBt() && (
              <button
                type="button"
                onClick={() => {
                  const url = (playback as any)?.streamUrl || (playback as any)?.url || '';
                  const title = (playback as any)?.fileName || (playback as any)?.title || '磁映原生播放';
                  if (!url) {
                    alert('缓冲还未生成本地流地址，请稍候几秒再点');
                    return;
                  }
                  openNativePlayer(url, title).catch((err: any) => {
                    alert(err?.message || '启动内置播放器失败');
                  });
                }}
                className="px-3 py-1.5 rounded-lg text-xs font-medium bg-emerald-500/20 text-emerald-300 border border-emerald-400/30 hover:bg-emerald-500/30 transition"
              >
                内置硬解
              </button>
            )}
            <button className="quiet-button" type="button" onClick={() => void NativeTorrent.openStreamExternal({ url: streamUrl }).catch((err: unknown) => { setMediaError(err instanceof Error ? err.message : "缓冲不足，请稍后再试"); })}>用外部播放器打开</button>}</div></div>}
  </div>;
}

function MediaControls({ kind }: { kind: string | null }) {
  const snap = useMediaSnap();
  const canSeek = snap.duration > 0 && Number.isFinite(snap.duration);
  const progress = canSeek ? (snap.current / snap.duration) * 100 : 0;
  function toggleFullScreen() {
    const media = getMedia();
    if (!media) return;
    const container = media.closest(".player-stage");
    if (!container) return;
    if (!document.fullscreenElement) void container.requestFullscreen().catch(() => undefined);
    else void document.exitFullscreen().catch(() => undefined);
  }
  return (
    <div className="media-controls">
      <input className="seek-input" type="range" min={0} max={snap.duration || 100} step={0.1} value={snap.current} disabled={!canSeek} onChange={(event) => seekTo(Number(event.target.value))} aria-label="播放进度" style={{ "--seek-progress": `${progress}%` } as CSSProperties & { "--seek-progress": string }} />
      <div className="control-row">
        <div className="control-main">
          <button className="control-icon" type="button" aria-label="后退 10 秒" onClick={() => seekBy(-10)} disabled={!canSeek}><RotateCcw size={17} /><span>10</span></button>
          <button className="control-play" type="button" aria-label={snap.paused ? "播放" : "暂停"} onClick={toggleMedia} disabled={!snap.ready}>{snap.paused ? <Play size={17} fill="currentColor" /> : <Pause size={17} fill="currentColor" />}</button>
          <button className="control-icon" type="button" aria-label="前进 10 秒" onClick={() => seekBy(10)} disabled={!canSeek}><RotateCw size={17} /><span>10</span></button>
          <span className="time-readout">{formatClock(snap.current)} <i>/</i> {formatClock(snap.duration)}</span>
        </div>
        <div className="control-options">
          <button className="control-text" type="button" onClick={cycleRate} disabled={!snap.ready}><Gauge size={15} /> {snap.rate.toFixed(snap.rate % 1 ? 2 : 0)}×</button>
          <button className="control-icon volume-control" type="button" aria-label={snap.muted ? "取消静音" : "静音"} onClick={toggleMute} disabled={!snap.ready}>{snap.muted ? <VolumeX size={17} /> : <Volume2 size={17} />}</button>
          {kind === "video" && <button className="control-icon" type="button" aria-label="全屏" onClick={toggleFullScreen}><Maximize size={16} /></button>}
        </div>
      </div>
    </div>
  );
}

function TransferStats({ playback }: { playback: PlaybackState }) {
  return <div className="transfer-stats">
    <div className="stat-cell"><span><ArrowDown size={13} /> 下载速度</span><strong>{formatSpeed(playback.downloadSpeed)}</strong></div>
    <div className="stat-cell"><span><ArrowDown size={13} /> 已接收</span><strong>{formatBytes(playback.downloaded)}</strong></div>
    <div className="stat-cell"><span><Radio size={13} /> 可用节点</span><strong>{playback.numPeers}</strong></div>
    <div className="stat-cell"><span><Clock3 size={13} /> 剩余估计</span><strong>{formatEta(playback.eta)}</strong></div>
  </div>;
}

export function Player() {
  const playback = useAppStore((state) => state.playback);
  const setTab = useAppStore((state) => state.setTab);
  const [subtitleIndex, setSubtitleIndex] = useState<number | null>(null);
  const [showAllFiles, setShowAllFiles] = useState(false);
  const [stopBusy, setStopBusy] = useState(false);
  useEffect(() => { setSubtitleIndex(null); setShowAllFiles(false); }, [playback?.infoHash]);

  if (!playback) {
    return <div className="player-empty page-stack">
      <div className="player-empty-visual"><div className="empty-ring empty-ring-one" /><div className="empty-ring empty-ring-two" /><div className="empty-ring empty-ring-three" /><div className="empty-center"><Film size={29} strokeWidth={1.4} /></div></div>
      <div className="eyebrow">READY WHEN YOU ARE</div>
      <h1>准备好开始播放</h1>
      <p>从片库添加磁力链接，或导入 .torrent 文件。磁映会自动寻找可播放的媒体文件。</p>
      <button className="primary-button" type="button" onClick={() => setTab("library")}><ArrowLeft size={15} /> 返回片库，添加链接</button>
    </div>;
  }

  const selected = playback.files.find((file) => file.index === playback.fileIndex);
  const mediaFiles = playback.files.filter((file) => file.kind === "video" || file.kind === "audio" || file.kind === "image");
  const subtitles = playback.subtitles;
  const isLoading = playback.phase === "starting" || playback.phase === "metadata";

  return (
    <div className="player-page page-stack">
      <div className="player-heading">
        <div>
          <button className="back-link" type="button" onClick={() => setTab("library")}><ArrowLeft size={14} /> 返回片库</button>
          <div className="player-title-line"><h1>{playback.name}</h1><StatusPill phase={playback.phase} /></div>
          <div className="player-subtitle">{selected?.name ?? "正在读取媒体文件"}</div>
        </div>
        <button className="icon-button stop-button" type="button" disabled={stopBusy} aria-label="停止播放" onClick={async () => { if (stopBusy) return; setStopBusy(true); try { await stopPlayback(); setTab("library"); } finally { setStopBusy(false); } }}><Square size={14} fill="currentColor" /> 停止</button>
      </div>

      <section className="player-layout">
        <div className="player-main-column">
          <div className="player-stage">
            <VideoStage streamUrl={playback.streamUrl} kind={playback.kind} poster={playback.poster} subtitleIndex={subtitleIndex} />
            {isLoading && <div className="stage-loading"><LoaderCircle className="spin" size={21} /><strong>{playback.phase === "metadata" ? "正在寻找种子文件" : "正在启动串流"}</strong><span>连接建立后会自动列出媒体文件</span><button className="quiet-button" type="button" style={{ marginTop: 12 }} onClick={() => { void stopPlayback(); setTab("library"); }}>取消并返回</button></div>}
            {playback.phase === "error" && <div className="stage-error"><AlertCircle size={24} /><strong>暂时无法连接</strong><span>{playback.error}</span><div style={{ display: "flex", gap: 8, flexWrap: "wrap", justifyContent: "center" }}><button className="quiet-button" type="button" onClick={() => setTab("library")}>重新添加链接</button>{isNativeBt() && playback.magnet && <button className="quiet-button" type="button" onClick={() => void NativeTorrent.openExternal({ uri: playback.magnet })}>用其他应用打开</button>}</div></div>}
            {playback.phase === "live" && playback.kind === "other" && <div className="stage-error"><FileVideo size={24} /><strong>没有可直接播放的媒体文件</strong><span>这个种子可能只包含压缩包、文档或其他格式。请尝试包含 MP4、WebM、MP3 等媒体文件的种子。</span></div>}
            {playback.phase === "live" && playback.kind !== "other" && <div className="stage-live-label"><span /> LIVE STREAM</div>}{playback.phase === "live" && isNativeBt() && playback.streamUrl && <button className="quiet-button" type="button" style={{ position: "absolute", right: 10, bottom: 10, zIndex: 5 }} onClick={() => void NativeTorrent.openStreamExternal({ url: playback.streamUrl! }).catch((err: unknown) => { useAppStore.getState().patchPlayback({ notice: err instanceof Error ? err.message : "缓冲不足，请稍后再试" }); })}>外部播放器</button>}
          </div>
          <MediaControls kind={playback.kind} />
          {playback.notice && <div className="playback-notice"><AlertCircle size={15} /><span>{playback.notice}</span></div>}
          {playback.phase === "live" && <TransferStats playback={playback} />}
        </div>

        <aside className="player-side-column">
          <section className="detail-panel">
            <div className="panel-heading"><div><span className="panel-kicker">TORRENT DETAILS</span><h2>传输状态</h2></div><Signal size={17} /></div>
            <StatusPill phase={playback.phase} />
            <div className="detail-progress-line"><span>当前文件进度</span><strong>{formatPercent(playback.progress)}</strong></div>
            <div className="progress-track"><span style={{ width: `${Math.min(100, playback.progress * 100)}%` }} /></div>
            <div className="detail-grid">
              <div><small>下载</small><strong>{formatSpeed(playback.downloadSpeed)}</strong></div>
              <div><small>上传</small><strong>{formatSpeed(playback.uploadSpeed)}</strong></div>
              <div><small>已接收</small><strong>{formatBytes(playback.downloaded)}</strong></div>
              <div><small>文件大小</small><strong>{formatBytes(playback.length)}</strong></div>
              <div><small>连接节点</small><strong>{playback.numPeers}</strong></div>
              {isNativeBt() && <div><small>DHT 节点</small><strong>{playback.dhtNodes ?? "—"}</strong></div>}
              <div><small>剩余时间</small><strong>{formatEta(playback.eta)}</strong></div>
            </div>
            <div className="info-hash"><small>INFO HASH</small><span>{playback.infoHash || "等待元数据…"}</span></div>
          </section>

          <section className="detail-panel files-panel">
            <div className="panel-heading"><div><span className="panel-kicker">IN THIS TORRENT</span><h2>文件列表 <span>{playback.files.length || "—"}</span></h2></div><FileVideo size={17} /></div>
            {playback.files.length === 0 ? <div className="file-list-empty">元数据加载后会显示文件</div> : <div className="torrent-file-list">
              {(showAllFiles ? playback.files : playback.files.filter((file) => file.kind === "video" || file.kind === "audio" || file.kind === "image" || file.kind === "subtitle")).map((file) => {
                const playable = file.kind === "video" || file.kind === "audio" || file.kind === "image";
                const isSelected = file.index === playback.fileIndex;
                return <button type="button" key={`${file.index}-${file.path}`} className={`torrent-file ${isSelected ? "selected" : ""}`} disabled={!playable} onClick={() => { if (playable) focusFile(file.index); }}>
                  <span className="file-type-icon">{file.kind === "audio" ? <Headphones size={15} /> : file.kind === "subtitle" ? <Captions size={15} /> : <Film size={15} />}</span>
                  <span className="file-copy"><strong>{file.name}</strong><small>{formatBytes(file.length)}</small></span>
                  {isSelected && <Check size={15} className="file-check" />}
                </button>;
              })}
              {playback.files.length > 6 && <button className="show-files-button" type="button" onClick={() => setShowAllFiles((value) => !value)}>{showAllFiles ? "收起文件" : "显示全部文件"}<ChevronDown size={14} className={showAllFiles ? "rotate-up" : ""} /></button>}
            </div>}
            {subtitles.length > 0 && <div className="subtitle-picker"><label htmlFor="subtitle-choice"><Captions size={14} /> 字幕</label><select id="subtitle-choice" value={subtitleIndex ?? ""} onChange={(event) => setSubtitleIndex(event.target.value ? Number(event.target.value) : null)}><option value="">关闭字幕</option>{subtitles.map((sub) => <option key={sub.index} value={sub.index}>{sub.label}</option>)}</select></div>}
          </section>
        </aside>
      </section>
      <div className="player-legal-note"><ShieldCheck size={14} /> 请仅播放你拥有、获准访问或已取得授权的内容。Android 端已启用原生 libtorrent4j (TCP/UDP/DHT) 引擎。</div>
    </div>
  );
}
