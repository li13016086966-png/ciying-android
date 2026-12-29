import React, { useEffect, useState } from 'react';
import {
  isNativeBt,
  openNativePlayer,
  listNativeTasks,
  pauseNativeTaskByHash,
  resumeNativeTaskByHash,
  removeNativeTaskByHash,
  getNetworkSettings,
  applyNetworkSettings,
  getStorageStats,
  clearDownloads,
  type NativeTaskItem,
  type NetworkSettings,
  type StorageStats,
} from '../lib/torrent/native';

function fmtBytes(n: number): string {
  if (!Number.isFinite(n) || n < 0) return '未知';
  if (n >= 1024 * 1024 * 1024) return (n / (1024 * 1024 * 1024)).toFixed(2) + ' GB';
  if (n >= 1024 * 1024) return (n / (1024 * 1024)).toFixed(1) + ' MB';
  if (n >= 1024) return (n / 1024).toFixed(0) + ' KB';
  return n + ' B';
}

export function NativeToolbox() {
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<'tasks' | 'settings' | 'storage' | 'remote'>('tasks');
  const [directUrl, setDirectUrl] = useState('');
  const [ariaUrl, setAriaUrl] = useState(() => {
    try { return localStorage.getItem('ciying_aria_rpc') || ''; } catch { return ''; }
  });
  const [ariaSecret, setAriaSecret] = useState(() => {
    try { return localStorage.getItem('ciying_aria_secret') || ''; } catch { return ''; }
  });
  const [ariaMagnet, setAriaMagnet] = useState('');
  const [tasks, setTasks] = useState<NativeTaskItem[]>([]);
  const [settings, setSettings] = useState<NetworkSettings>({
    maxConnections: 200,
    downloadLimitBps: 0,
    uploadLimitBps: 0,
  });
  const [storage, setStorage] = useState<StorageStats>({ path: '', usedBytes: 0, availableBytes: -1 });
  const [msg, setMsg] = useState('');

  if (!isNativeBt()) return null;

  const refresh = async () => {
    try {
      const [t, s, st] = await Promise.all([
        listNativeTasks().catch(() => []),
        getNetworkSettings().catch(() => settings),
        getStorageStats().catch(() => storage),
      ]);
      setTasks(t);
      setSettings(s);
      setStorage(st);
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    if (!open) return;
    refresh();
    const id = window.setInterval(refresh, 3000);
    return () => window.clearInterval(id);
  }, [open]);

  const toast = (text: string) => {
    setMsg(text);
    window.setTimeout(() => setMsg(''), 2200);
  };

  const saveSettings = async (patch: Partial<NetworkSettings>) => {
    try {
      const next = await applyNetworkSettings(patch);
      setSettings(next);
      toast('已保存并实时生效');
    } catch (e: any) {
      toast(e?.message || '保存失败');
    }
  };

  const btnStyle = (active: boolean): React.CSSProperties => ({
    flex: 1,
    padding: '8px 0',
    borderRadius: 10,
    border: active ? '1px solid rgba(52,211,153,0.55)' : '1px solid rgba(255,255,255,0.12)',
    background: active ? 'rgba(16,185,129,0.22)' : 'rgba(255,255,255,0.05)',
    color: active ? '#6ee7b7' : '#d4d4d8',
    fontSize: 13,
    fontWeight: 600,
    cursor: 'pointer',
  });

  const chipStyle = (active: boolean): React.CSSProperties => ({
    padding: '6px 10px',
    borderRadius: 8,
    border: active ? '1px solid rgba(52,211,153,0.65)' : '1px solid rgba(255,255,255,0.14)',
    background: active ? 'rgba(16,185,129,0.25)' : 'rgba(255,255,255,0.06)',
    color: active ? '#a7f3d0' : '#e4e4e7',
    fontSize: 12,
    cursor: 'pointer',
  });

  return (
    <>
      <div
        style={{
          position: 'fixed',
          top: 'max(env(safe-area-inset-top, 0px), 34px)',
          right: 12,
          zIndex: 9985,
          pointerEvents: 'none',
          userSelect: 'none',
          fontSize: 10,
          letterSpacing: '0.02em',
          color: 'rgba(255,255,255,0.42)',
          textShadow: '0 1px 4px rgba(0,0,0,0.65)',
          whiteSpace: 'nowrap',
        }}
      >
        by我永远喜欢乌拉拉和他的猫娘gemini
      </div>

      <button
        type="button"
        onClick={() => setOpen(true)}
        style={{
          position: 'fixed',
          right: 14,
          bottom: 76,
          zIndex: 9990,
          padding: '8px 14px',
          borderRadius: 999,
          border: '1px solid rgba(52,211,153,0.45)',
          background: 'rgba(17,24,39,0.9)',
          color: '#6ee7b7',
          fontSize: 12,
          fontWeight: 600,
          boxShadow: '0 6px 20px rgba(0,0,0,0.45)',
          backdropFilter: 'blur(8px)',
        }}
      >
        引擎
      </button>

      {open && (
        <div
          onClick={() => setOpen(false)}
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 9995,
            background: 'rgba(0,0,0,0.62)',
            display: 'flex',
            alignItems: 'flex-end',
            justifyContent: 'center',
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              width: '100%',
              maxWidth: 520,
              maxHeight: '78vh',
              overflowY: 'auto',
              background: '#111318',
              borderTopLeftRadius: 20,
              borderTopRightRadius: 20,
              border: '1px solid rgba(255,255,255,0.1)',
              padding: 16,
              color: '#f4f4f5',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 }}>
              <div style={{ fontSize: 15, fontWeight: 700 }}>原生 BT 引擎工具箱</div>
              <button
                type="button"
                onClick={() => setOpen(false)}
                style={{
                  border: '1px solid rgba(255,255,255,0.15)',
                  background: 'rgba(255,255,255,0.06)',
                  color: '#e4e4e7',
                  borderRadius: 8,
                  padding: '4px 10px',
                  fontSize: 12,
                }}
              >
                关闭
              </button>
            </div>

            {msg && (
              <div
                style={{
                  marginBottom: 10,
                  padding: '7px 10px',
                  borderRadius: 8,
                  background: 'rgba(16,185,129,0.18)',
                  border: '1px solid rgba(52,211,153,0.4)',
                  color: '#a7f3d0',
                  fontSize: 12,
                }}
              >
                {msg}
              </div>
            )}

            <div style={{ display: 'flex', gap: 8, marginBottom: 14 }}>
              <button type="button" style={btnStyle(tab === 'tasks')} onClick={() => setTab('tasks')}>
                任务 ({tasks.length})
              </button>
              <button type="button" style={btnStyle(tab === 'settings')} onClick={() => setTab('settings')}>
                限速/连接
              </button>
              <button type="button" style={btnStyle(tab === 'storage')} onClick={() => setTab('storage')}>
                存储
              </button>
              <button type="button" style={btnStyle(tab === 'remote')} onClick={() => setTab('remote')}>
                直链/远程
              </button>
            </div>

            {tab === 'tasks' && (
              <div style={{ display: 'flex', gap: 8, marginBottom: 10 }}>
                <button
                  type="button"
                  style={{ ...btnStyle(true), fontSize: 12 }}
                  onClick={async () => {
                    const v = document.querySelector('video') as HTMLVideoElement | null;
                    const src = v?.currentSrc || v?.getAttribute('src') || '';
                    if (!src || !src.startsWith('http://127.0.0.1')) {
                      toast('请先打开磁力并等待缓冲出视频流');
                      return;
                    }
                    try {
                      await openNativePlayer(src, document.title || '磁映原生播放');
                    } catch (e: any) {
                      toast(e?.message || '启动内置播放器失败');
                    }
                  }}
                >
                  内置 ExoPlayer 硬解当前视频
                </button>
              </div>
            )}
            {tab === 'tasks' && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                {tasks.length === 0 && (
                  <div style={{ fontSize: 12, color: '#a1a1aa', textAlign: 'center', padding: '18px 0' }}>
                    暂无历史磁力任务
                  </div>
                )}
                {tasks.map((t) => (
                  <div
                    key={t.hash}
                    style={{
                      padding: 12,
                      borderRadius: 12,
                      background: 'rgba(255,255,255,0.04)',
                      border: '1px solid rgba(255,255,255,0.08)',
                    }}
                  >
                    <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 4, wordBreak: 'break-all' }}>
                      {t.title}
                    </div>
                    <div style={{ fontSize: 11, color: '#a1a1aa', marginBottom: 8 }}>
                      {t.active ? (t.paused ? '已暂停' : '运行中') : '历史记录'} · 进度{' '}
                      {(Math.min(1, Math.max(0, t.progress || 0)) * 100).toFixed(1)}% ·{' '}
                      {fmtBytes(t.downloadSpeed || 0)}/s · 节点 {t.numPeers || 0}
                    </div>
                    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                      {t.active && !t.paused && (
                        <button
                          type="button"
                          style={chipStyle(false)}
                          onClick={async () => {
                            await pauseNativeTaskByHash(t.hash).catch(() => {});
                            toast('已暂停');
                            refresh();
                          }}
                        >
                          暂停
                        </button>
                      )}
                      {t.active && t.paused && (
                        <button
                          type="button"
                          style={chipStyle(true)}
                          onClick={async () => {
                            await resumeNativeTaskByHash(t.hash).catch(() => {});
                            toast('已继续');
                            refresh();
                          }}
                        >
                          继续
                        </button>
                      )}
                      {t.magnet && (
                        <button
                          type="button"
                          style={chipStyle(true)}
                          onClick={() => {
                            setOpen(false);
                            window.location.href = t.magnet;
                          }}
                        >
                          打开
                        </button>
                      )}
                      {t.magnet && (
                        <button
                          type="button"
                          style={chipStyle(false)}
                          onClick={() => {
                            navigator.clipboard?.writeText(t.magnet).then(() => toast('已复制磁力')).catch(() => toast('复制失败'));
                          }}
                        >
                          复制磁力
                        </button>
                      )}
                      <button
                        type="button"
                        style={{ ...chipStyle(false), color: '#fca5a5', borderColor: 'rgba(248,113,113,0.35)' }}
                        onClick={async () => {
                          await removeNativeTaskByHash(t.hash).catch(() => {});
                          toast('已移除任务');
                          refresh();
                        }}
                      >
                        移除
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {tab === 'settings' && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                <div>
                  <div style={{ fontSize: 12, color: '#a1a1aa', marginBottom: 8 }}>
                    最大连接数（当前：{settings.maxConnections}）
                  </div>
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                    {[50, 200, 400, 600].map((v) => (
                      <button
                        key={v}
                        type="button"
                        style={chipStyle(settings.maxConnections === v)}
                        onClick={() => saveSettings({ maxConnections: v })}
                      >
                        {v}
                      </button>
                    ))}
                  </div>
                </div>
                <div>
                  <div style={{ fontSize: 12, color: '#a1a1aa', marginBottom: 8 }}>
                    下载限速（当前：{settings.downloadLimitBps === 0 ? '不限' : fmtBytes(settings.downloadLimitBps) + '/s'}）
                  </div>
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                    {[
                      [0, '不限'],
                      [2 * 1024 * 1024, '2 MB/s'],
                      [5 * 1024 * 1024, '5 MB/s'],
                      [10 * 1024 * 1024, '10 MB/s'],
                    ].map(([bps, label]) => (
                      <button
                        key={String(bps)}
                        type="button"
                        style={chipStyle(settings.downloadLimitBps === bps)}
                        onClick={() => saveSettings({ downloadLimitBps: Number(bps) })}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>
                <div>
                  <div style={{ fontSize: 12, color: '#a1a1aa', marginBottom: 8 }}>
                    上传限速（当前：{settings.uploadLimitBps === 0 ? '不限' : fmtBytes(settings.uploadLimitBps) + '/s'}）
                  </div>
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                    {[
                      [0, '不限'],
                      [200 * 1024, '200 KB/s'],
                      [500 * 1024, '500 KB/s'],
                      [1024 * 1024, '1 MB/s'],
                    ].map(([bps, label]) => (
                      <button
                        key={String(bps)}
                        type="button"
                        style={chipStyle(settings.uploadLimitBps === bps)}
                        onClick={() => saveSettings({ uploadLimitBps: Number(bps) })}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {tab === 'storage' && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                <div
                  style={{
                    padding: 12,
                    borderRadius: 12,
                    background: 'rgba(255,255,255,0.04)',
                    border: '1px solid rgba(255,255,255,0.08)',
                    fontSize: 13,
                    lineHeight: 1.8,
                  }}
                >
                  <div>下载已用空间：<strong>{fmtBytes(storage.usedBytes)}</strong></div>
                  <div>手机剩余可用：<strong>{fmtBytes(storage.availableBytes ?? -1)}</strong></div>
                  <div style={{ fontSize: 11, color: '#a1a1aa', marginTop: 4, wordBreak: 'break-all' }}>
                    目录：{storage.path || 'ciying_downloads'}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={async () => {
                    if (!window.confirm('确认清空已缓存的下载文件？（不会删除历史磁力列表）')) return;
                    await clearDownloads().catch(() => {});
                    toast('缓存已清空');
                    refresh();
                  }}
                  style={{
                    width: '100%',
                    padding: '10px 0',
                    borderRadius: 10,
                    border: '1px solid rgba(248,113,113,0.45)',
                    background: 'rgba(239,68,68,0.16)',
                    color: '#fca5a5',
                    fontSize: 13,
                    fontWeight: 600,
                    cursor: 'pointer',
                  }}
                >
                  一键清理下载缓存
                </button>
              </div>
            )}

            {tab === 'remote' && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                <div
                  style={{
                    padding: 12,
                    borderRadius: 12,
                    background: 'rgba(255,255,255,0.04)',
                    border: '1px solid rgba(255,255,255,0.08)',
                  }}
                >
                  <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 6 }}>
                    HTTPS 直链播放（NAS / AList / WebDAV）
                  </div>
                  <input
                    value={directUrl}
                    onChange={(e) => setDirectUrl(e.target.value)}
                    placeholder="https://example.com/video.mp4"
                    style={{
                      width: '100%',
                      boxSizing: 'border-box',
                      padding: '8px 10px',
                      borderRadius: 8,
                      border: '1px solid rgba(255,255,255,0.16)',
                      background: 'rgba(0,0,0,0.35)',
                      color: '#f4f4f5',
                      fontSize: 12,
                      marginBottom: 8,
                    }}
                  />
                  <button
                    type="button"
                    style={{ ...btnStyle(true), width: '100%' }}
                    onClick={async () => {
                      const u = directUrl.trim();
                      if (!/^https?:\/\//i.test(u)) {
                        toast('请输入 http:// 或 https:// 开头的直链');
                        return;
                      }
                      try {
                        await openNativePlayer(u, '直链播放');
                      } catch (e: any) {
                        toast(e?.message || '启动 ExoPlayer 失败');
                      }
                    }}
                  >
                    用内置 ExoPlayer 播放直链
                  </button>
                </div>

                <div
                  style={{
                    padding: 12,
                    borderRadius: 12,
                    background: 'rgba(255,255,255,0.04)',
                    border: '1px solid rgba(255,255,255,0.08)',
                  }}
                >
                  <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 6 }}>
                    推送磁力到远程 Aria2（家里电脑 / VPS）
                  </div>
                  <input
                    value={ariaUrl}
                    onChange={(e) => {
                      setAriaUrl(e.target.value);
                      try { localStorage.setItem('ciying_aria_rpc', e.target.value); } catch {}
                    }}
                    placeholder="Aria2 RPC 地址，如 https://nas.example.com/jsonrpc"
                    style={{
                      width: '100%',
                      boxSizing: 'border-box',
                      padding: '8px 10px',
                      borderRadius: 8,
                      border: '1px solid rgba(255,255,255,0.16)',
                      background: 'rgba(0,0,0,0.35)',
                      color: '#f4f4f5',
                      fontSize: 12,
                      marginBottom: 6,
                    }}
                  />
                  <input
                    type="password"
                    value={ariaSecret}
                    onChange={(e) => {
                      setAriaSecret(e.target.value);
                      try { localStorage.setItem('ciying_aria_secret', e.target.value); } catch {}
                    }}
                    placeholder="RPC Secret（没有可留空）"
                    style={{
                      width: '100%',
                      boxSizing: 'border-box',
                      padding: '8px 10px',
                      borderRadius: 8,
                      border: '1px solid rgba(255,255,255,0.16)',
                      background: 'rgba(0,0,0,0.35)',
                      color: '#f4f4f5',
                      fontSize: 12,
                      marginBottom: 6,
                    }}
                  />
                  <input
                    value={ariaMagnet}
                    onChange={(e) => setAriaMagnet(e.target.value)}
                    placeholder="粘贴 magnet:?xt=... 磁力链接"
                    style={{
                      width: '100%',
                      boxSizing: 'border-box',
                      padding: '8px 10px',
                      borderRadius: 8,
                      border: '1px solid rgba(255,255,255,0.16)',
                      background: 'rgba(0,0,0,0.35)',
                      color: '#f4f4f5',
                      fontSize: 12,
                      marginBottom: 8,
                    }}
                  />
                  <button
                    type="button"
                    style={{ ...btnStyle(true), width: '100%' }}
                    onClick={async () => {
                      const rpc = ariaUrl.trim();
                      const mag = ariaMagnet.trim();
                      if (!/^https?:\/\//i.test(rpc)) {
                        toast('请先填正确的 Aria2 RPC 地址（建议 HTTPS）');
                        return;
                      }
                      if (!mag.startsWith('magnet:')) {
                        toast('请粘贴 magnet: 开头的磁力链接');
                        return;
                      }
                      try {
                        const params: any[] = [];
                        if (ariaSecret.trim()) params.push('token:' + ariaSecret.trim());
                        params.push([mag]);
                        const res = await fetch(rpc, {
                          method: 'POST',
                          headers: { 'Content-Type': 'application/json' },
                          body: JSON.stringify({
                            jsonrpc: '2.0',
                            id: 'ciying',
                            method: 'aria2.addUri',
                            params,
                          }),
                        });
                        const data = await res.json();
                        if (data?.result) {
                          toast('已推送到 Aria2 队列！');
                          setAriaMagnet('');
                        } else {
                          toast(data?.error?.message || '推送失败');
                        }
                      } catch (e: any) {
                        toast('连接 Aria2 失败（请检查 HTTPS/CORS）');
                      }
                    }}
                  >
                    推送到远程 Aria2
                  </button>
                  <div style={{ fontSize: 11, color: '#a1a1aa', marginTop: 8, lineHeight: 1.5 }}>
                    提示：带 ws= 参数的磁力会自动启用 libtorrent4j 原生 Web Seed（HTTP + P2P 混合加速）。
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </>
  );
}
