package com.ciying.player;

import android.content.Intent;
import android.net.Uri;
import android.util.Base64;
import android.util.Log;
import androidx.core.content.FileProvider;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import org.libtorrent4j.FileStorage;
import org.libtorrent4j.Priority;
import java.lang.reflect.Constructor;
import android.content.Context;
import android.content.SharedPreferences;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import org.json.JSONArray;
import org.json.JSONObject;
import android.os.StatFs;
import org.libtorrent4j.SessionManager;
import org.libtorrent4j.SessionParams;
import org.libtorrent4j.SettingsPack;
import org.libtorrent4j.TorrentFlags;
import org.libtorrent4j.TorrentHandle;
import org.libtorrent4j.TorrentInfo;
import org.libtorrent4j.TorrentStatus;
import org.libtorrent4j.swig.settings_pack;
import java.io.BufferedReader;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.IOException;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.io.RandomAccessFile;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.util.Set;
import java.util.List;
import java.util.LinkedHashSet;
import java.util.ArrayList;
import java.net.URL;
import java.net.HttpURLConnection;
import java.io.FileOutputStream;
import java.nio.charset.StandardCharsets;
import java.util.Locale;
import java.util.UUID;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicInteger;

@CapacitorPlugin(name = "NativeTorrent")
public class NativeTorrentPlugin extends Plugin {
    private static final String TAG = "CiyingNativeBT";
    private static final String[] PUBLIC_TRACKERS = {
            "udp://tracker.opentrackr.org:1337/announce",
            "udp://open.stealth.si:80/announce",
            "udp://tracker.torrent.eu.org:451/announce",
            "udp://exodus.desync.com:6969/announce",
            "udp://tracker.openbittorrent.com:6969/announce",
            "udp://explodie.org:6969/announce",
            "https://tracker.tamersunion.org:443/announce",
            "http://tracker.openbittorrent.com:80/announce",
            "https://tracker.opentrackr.org:443/announce",
            "https://tracker.gbitt.info:443/announce",
            "http://tracker.gbitt.info:80/announce",
            "https://tracker.lilithraws.org:443/announce"
    };

    private volatile List<String> dynamicTrackers = new ArrayList<>();
    private volatile boolean trackerFetchStarted = false;

    private void startTrackerRefreshAsync() {
        if (trackerFetchStarted) return;
        trackerFetchStarted = true;
        fetchExecutor.execute(() -> {
            try {
                URL url = new URL("https://cf.trackerslist.com/best.txt");
                HttpURLConnection conn = (HttpURLConnection) url.openConnection();
                conn.setConnectTimeout(5000);
                conn.setReadTimeout(5000);
                if (conn.getResponseCode() == 200) {
                    try (BufferedReader br = new BufferedReader(new InputStreamReader(conn.getInputStream()))) {
                        List<String> fresh = new ArrayList<>();
                        String line;
                        while ((line = br.readLine()) != null && fresh.size() < 40) {
                            String t = line.trim();
                            if (t.startsWith("udp://") || t.startsWith("http://") || t.startsWith("https://")) {
                                fresh.add(t);
                            }
                        }
                        if (!fresh.isEmpty()) dynamicTrackers = fresh;
                    }
                }
                conn.disconnect();
            } catch (Exception ignored) { /* 离线或超时自动回退内置列表 */ }
        });
    }

    private File metadataCacheFile(String magnet) {
        String lower = magnet.toLowerCase(Locale.ROOT);
        int idx = lower.indexOf("urn:btih:");
        if (idx < 0) return null;
        String rest = lower.substring(idx + 9);
        int end = rest.indexOf('&');
        String hash = (end >= 0 ? rest.substring(0, end) : rest).trim();
        if (!hash.matches("[a-f0-9]{40}|[a-z2-7]{32}")) return null;
        File dir = new File(getContext().getFilesDir(), "metadata_cache");
        if (!dir.exists()) dir.mkdirs();
        return new File(dir, hash + ".torrent");
    }

    private byte[] readCachedMetadata(String magnet) {
        File f = metadataCacheFile(magnet);
        if (f == null || !f.exists() || f.length() <= 0 || f.length() > 10L * 1024L * 1024L) return null;
        try (FileInputStream fis = new FileInputStream(f)) {
            ByteArrayOutputStream bos = new ByteArrayOutputStream();
            byte[] buf = new byte[8192]; int n;
            while ((n = fis.read(buf)) > 0) bos.write(buf, 0, n);
            return bos.toByteArray();
        } catch (Exception ignored) { return null; }
    }

    private void saveCachedMetadata(String magnet, byte[] data) {
        if (data == null || data.length == 0 || data.length > 10L * 1024L * 1024L) return;
        File f = metadataCacheFile(magnet);
        if (f == null) return;
        try (FileOutputStream fos = new FileOutputStream(f)) {
            fos.write(data);
        } catch (Exception ignored) {}
    }

    private String enrichMagnet(String raw) {
        StringBuilder sb = new StringBuilder(raw);
        String lower = raw.toLowerCase(Locale.ROOT);
        Set<String> all = new LinkedHashSet<>();
        for (String tr : PUBLIC_TRACKERS) all.add(tr);
        for (String tr : dynamicTrackers) all.add(tr);
        for (String tr : all) {
            if (!lower.contains(tr.toLowerCase(Locale.ROOT))) {
                sb.append("&tr=").append(Uri.encode(tr));
            }
        }
        return sb.toString();
    }
    private static final String DHT_BOOTSTRAP =
            "router.bittorrent.com:6881,dht.transmissionbt.com:6881,router.utorrent.com:6881,dht.aelitis.com:6881,dht.libtorrent.org:25401,router.silotis.us:6881,dht.anacrolix.link:42069";

    private static final class StreamTarget {
        final File file;
        final long length;
        final int fileIndex;
        final int gen;
        final String token;
        final int pieceLength;
        final long fileOffset;
        final TorrentHandle handle;

        StreamTarget(File file, long length, int fileIndex, int gen, String token, int pieceLength, long fileOffset, TorrentHandle handle) {
            this.file = file;
            this.length = length;
            this.fileIndex = fileIndex;
            this.gen = gen;
            this.token = token;
            this.pieceLength = pieceLength;
            this.fileOffset = fileOffset;
            this.handle = handle;
        }
    }

    private final ExecutorService fetchExecutor = Executors.newCachedThreadPool();
    private final ExecutorService httpExecutor = Executors.newFixedThreadPool(8);
    private final AtomicInteger generation = new AtomicInteger(0);
    private volatile SessionManager session;
    private volatile TorrentHandle currentHandle;
    private volatile TorrentInfo currentInfo;
    private volatile File currentSaveDir;
    private volatile StreamTarget currentTarget;
    private volatile String currentPhase = "idle";
    private volatile String currentError = null;
    private volatile String currentStreamUrl = null;
    private volatile ServerSocket httpServer;
    private volatile int httpPort = 0;

    @Override
    public void load() {
        super.load();
        // 清理上次 App 被系统强杀残留的 bt_* 缓存目录
        File cache = getContext().getCacheDir();
        File[] children = cache != null ? cache.listFiles() : null;
        if (children != null) {
            for (File f : children) {
                if (f.getName().startsWith("bt_")) deleteRecursive(f);
            }
        }
    }

    private synchronized SessionManager ensureSession() {
        if (session == null) {
            SettingsPack sp = new SettingsPack();
            sp.setBoolean(settings_pack.bool_types.enable_dht.swigValue(), true);
            sp.setBoolean(settings_pack.bool_types.enable_lsd.swigValue(), true);
            sp.setBoolean(settings_pack.bool_types.enable_upnp.swigValue(), true);
            sp.setBoolean(settings_pack.bool_types.enable_natpmp.swigValue(), true);
            sp.setString(settings_pack.string_types.dht_bootstrap_nodes.swigValue(), DHT_BOOTSTRAP);
            sp.setInteger(settings_pack.int_types.alert_queue_size.swigValue(), 1000);
            sp.setInteger(settings_pack.int_types.connections_limit.swigValue(), 250);
            sp.setInteger(settings_pack.int_types.connection_speed.swigValue(), 60);
            sp.setInteger(settings_pack.int_types.active_dht_limit.swigValue(), 160);
            sp.setInteger(settings_pack.int_types.max_peerlist_size.swigValue(), 6000);
            // 5G 移动网络优化：双栈 IPv4/IPv6 + 协议加密 + 并发 HTTP/HTTPS/UDP Tracker
            sp.setString(settings_pack.string_types.listen_interfaces.swigValue(), "0.0.0.0:0,[::]:0");
            sp.setBoolean(settings_pack.bool_types.enable_outgoing_tcp.swigValue(), true);
            sp.setBoolean(settings_pack.bool_types.enable_outgoing_utp.swigValue(), true);
            sp.setBoolean(settings_pack.bool_types.enable_incoming_tcp.swigValue(), true);
            sp.setBoolean(settings_pack.bool_types.enable_incoming_utp.swigValue(), true);
            sp.setBoolean(settings_pack.bool_types.prefer_udp_trackers.swigValue(), false);
            sp.setBoolean(settings_pack.bool_types.announce_to_all_trackers.swigValue(), true);
            sp.setBoolean(settings_pack.bool_types.announce_to_all_tiers.swigValue(), true);
            sp.setBoolean(settings_pack.bool_types.prefer_rc4.swigValue(), true);
            sp.setInteger(settings_pack.int_types.in_enc_policy.swigValue(), settings_pack.enc_policy.pe_enabled.swigValue());
            sp.setInteger(settings_pack.int_types.out_enc_policy.swigValue(), settings_pack.enc_policy.pe_enabled.swigValue());
            sp.setInteger(settings_pack.int_types.allowed_enc_level.swigValue(), settings_pack.enc_level.pe_both.swigValue());
            SessionManager sm = new SessionManager();
            sm.start(buildSessionParamsWithDht(sp));
            
        attachFastResumeListenerIfNeeded(session);
session = sm;
        }
        return session;
    }

    private synchronized String ensureHttpServer() throws IOException {
        if (httpServer == null || httpServer.isClosed()) {
            httpServer = new ServerSocket(0, 16, InetAddress.getByName("127.0.0.1"));
            httpPort = httpServer.getLocalPort();
            final ServerSocket srv = httpServer;
            new Thread(() -> {
                while (!srv.isClosed()) {
                    try {
                        final Socket client = srv.accept();
                        httpExecutor.execute(() -> handleClient(client));
                    } catch (IOException ignored) { break; }
                }
            }, "ciying-http-accept").start();
        }
        return "http://127.0.0.1:" + httpPort;
    }

    private String mimeTypeFor(String name) {
        String l = name.toLowerCase(Locale.ROOT);
        if (l.endsWith(".mp4") || l.endsWith(".m4v")) return "video/mp4";
        if (l.endsWith(".webm")) return "video/webm";
        if (l.endsWith(".mkv")) return "video/x-matroska";
        if (l.endsWith(".mov")) return "video/quicktime";
        if (l.endsWith(".mp3")) return "audio/mpeg";
        if (l.endsWith(".m4a")) return "audio/mp4";
        if (l.endsWith(".ogg") || l.endsWith(".oga")) return "audio/ogg";
        if (l.endsWith(".flac")) return "audio/flac";
        if (l.endsWith(".wav")) return "audio/wav";
        return "application/octet-stream";
    }

    private String corsHeaders() {
        return "Access-Control-Allow-Origin: https://localhost\r\n"
             + "Access-Control-Allow-Methods: GET, HEAD, OPTIONS\r\n"
             + "Access-Control-Allow-Headers: Range, Content-Type\r\n"
             + "Access-Control-Expose-Headers: Content-Range, Content-Length, Accept-Ranges\r\n";
    }

    private boolean waitForPieceReady(StreamTarget t, long filePos) throws InterruptedException {
        if (t.handle == null || !t.handle.isValid() || t.pieceLength <= 0) return true;
        int numPieces = currentInfo != null ? currentInfo.numPieces() : Integer.MAX_VALUE;
        int piece = (int) ((t.fileOffset + filePos) / t.pieceLength);
        if (piece < 0 || piece >= numPieces) return false;
        try {
            t.handle.setPieceDeadline(piece, 0);
            if (piece + 1 < numPieces) t.handle.setPieceDeadline(piece + 1, 150);
            if (piece + 2 < numPieces) t.handle.setPieceDeadline(piece + 2, 300);
        } catch (Exception ignored) {}
        for (int i = 0; i < 60; i++) {
            if (t.gen != generation.get() || currentTarget != t) return false;
            try {
                if (t.handle.havePiece(piece)) return true;
            } catch (Exception ignored) { return true; }
            Thread.sleep(200);
        }
        return false;
    }

    private void handleClient(Socket socket) {
        try {
            socket.setSoTimeout(15000);
            BufferedReader reader = new BufferedReader(new InputStreamReader(socket.getInputStream()));
            String requestLine = reader.readLine();
            if (requestLine == null) { socket.close(); return; }
            String[] reqParts = requestLine.split(" ");
            String method = reqParts.length > 0 ? reqParts[0].toUpperCase(Locale.ROOT) : "GET";
            String rawPath = reqParts.length > 1 ? reqParts[1].split("\\?", 2)[0] : "";
            String rangeHeader = null, line;
            while ((line = reader.readLine()) != null && !line.isEmpty()) {
                if (line.toLowerCase(Locale.ROOT).startsWith("range:")) rangeHeader = line.substring(6).trim();
            }
            OutputStream out = socket.getOutputStream();
            if ("OPTIONS".equals(method)) {
                out.write(("HTTP/1.1 204 No Content\r\n" + corsHeaders() + "Connection: close\r\n\r\n").getBytes());
                out.flush(); return;
            }
            StreamTarget t = currentTarget;
            if (t == null || t.length <= 0 || !rawPath.equals("/" + t.token + "/stream")) {
                out.write(("HTTP/1.1 404 Not Found\r\n" + corsHeaders() + "Content-Length: 0\r\n\r\n").getBytes());
                out.flush(); return;
            }
            long totalLen = t.length, start = 0, end = totalLen - 1;
            boolean partial = false;
            if (rangeHeader != null && rangeHeader.toLowerCase(Locale.ROOT).startsWith("bytes=")) {
                partial = true;
                String spec = rangeHeader.substring(6).split(",")[0].trim();
                String[] parts = spec.split("-", -1);
                try {
                    if (parts.length != 2) throw new IllegalArgumentException();
                    if (parts[0].isEmpty()) {
                        long suffix = Long.parseLong(parts[1]);
                        if (suffix <= 0) throw new IllegalArgumentException();
                        start = Math.max(0, totalLen - suffix);
                        end = totalLen - 1;
                    } else {
                        start = Long.parseLong(parts[0]);
                        end = parts[1].isEmpty() ? totalLen - 1 : Math.min(Long.parseLong(parts[1]), totalLen - 1);
                    }
                    if (start < 0 || start >= totalLen || end < start) throw new IllegalArgumentException();
                } catch (Exception bad) {
                    out.write(("HTTP/1.1 416 Range Not Satisfiable\r\n" + corsHeaders()
                            + "Content-Range: bytes */" + totalLen + "\r\nContent-Length: 0\r\n\r\n").getBytes());
                    out.flush(); return;
                }
            }
            long contentLen = end - start + 1;
            StringBuilder h = new StringBuilder();
            h.append(partial ? "HTTP/1.1 206 Partial Content\r\n" : "HTTP/1.1 200 OK\r\n");
            h.append(corsHeaders());
            h.append("Content-Type: ").append(mimeTypeFor(t.file.getName())).append("\r\n");
            h.append("Accept-Ranges: bytes\r\nContent-Length: ").append(contentLen).append("\r\n");
            if (partial) h.append("Content-Range: bytes ").append(start).append("-").append(end).append("/").append(totalLen).append("\r\n");
            h.append("Connection: close\r\n\r\n");
            out.write(h.toString().getBytes()); out.flush();
            if ("HEAD".equals(method)) return;

            int waits = 0;
            while (!t.file.exists() && waits < 40 && t.gen == generation.get()) { Thread.sleep(250); waits++; }
            if (!t.file.exists() || t.gen != generation.get()) return;

            try (RandomAccessFile raf = new RandomAccessFile(t.file, "r")) {
                byte[] buf = new byte[65536];
                long pos = start, rem = contentLen;
                int zeroReads = 0;
                while (rem > 0 && t.gen == generation.get() && currentTarget == t) {
                    if (!waitForPieceReady(t, pos)) {
                        // 再给一次机会，避免短暂抖动直接截断 HTTP 响应导致播放器卡死
                        if (!waitForPieceReady(t, pos)) break;
                    }
                    raf.seek(pos);
                    int toRead = (int) Math.min(buf.length, rem);
                    if (t.pieceLength > 0) {
                        int offsetInPiece = (int) ((t.fileOffset + pos) % t.pieceLength);
                        toRead = Math.min(toRead, t.pieceLength - offsetInPiece);
                    }
                    int n = raf.read(buf, 0, toRead);
                    if (n <= 0) {
                        if (!t.file.exists() || t.gen != generation.get() || ++zeroReads > 40) break;
                        Thread.sleep(150);
                        continue;
                    }
                    zeroReads = 0;
                    out.write(buf, 0, n);
                    out.flush(); // 关键：每 64KB 立即推送，防止播放器等缓冲卡死或 0:00/0:00
                    pos += n; rem -= n;
                }
            }
        } catch (Exception ignored) {
        } finally {
            try { socket.close(); } catch (IOException ignored) {}
        }
    }

    private void deleteRecursive(File f) {
        if (f == null || !f.exists()) return;
        if (f.isDirectory()) {
            File[] c = f.listFiles();
            if (c != null) for (File x : c) deleteRecursive(x);
        }
        f.delete();
    }

    private void stopInternal() {
        currentPhase = "idle"; currentError = null; currentStreamUrl = null; currentTarget = null;
        final TorrentHandle th = currentHandle; currentHandle = null; currentInfo = null;
        final File dir = currentSaveDir; currentSaveDir = null;
        fetchExecutor.execute(() -> {
            if (session != null && th != null) { try { session.remove(th); } catch (Exception ignored) {} }
            // 普通 stop 保留下载目录，仅 clearDownloads() 清理
        });
    }

    private int pickBestFileIndex(FileStorage fs) {
        int bv = -1, ba = -1; long bvs = -1, bas = -1;
        for (int i = 0; i < fs.numFiles(); i++) {
            String n = fs.fileName(i).toLowerCase(Locale.ROOT); long sz = fs.fileSize(i);
            if (n.endsWith(".mp4") || n.endsWith(".m4v") || n.endsWith(".webm") || n.endsWith(".mov") || n.endsWith(".mkv")) {
                if (sz > bvs) { bvs = sz; bv = i; }
            } else if (n.endsWith(".mp3") || n.endsWith(".m4a") || n.endsWith(".ogg") || n.endsWith(".flac") || n.endsWith(".wav")) {
                if (sz > bas) { bas = sz; ba = i; }
            }
        }
        return bv >= 0 ? bv : (ba >= 0 ? ba : 0);
    }

    private void selectFileInternal(int index, int myGen) {
        TorrentInfo ti = currentInfo; File dir = currentSaveDir; TorrentHandle th = currentHandle;
        if (ti == null || dir == null) return;
        FileStorage fs = ti.files();
        if (index < 0 || index >= fs.numFiles()) return;
        Priority[] pr = new Priority[fs.numFiles()];
        for (int i = 0; i < pr.length; i++) pr[i] = (i == index) ? Priority.TOP_PRIORITY : Priority.IGNORE;
        if (th != null && th.isValid()) th.prioritizeFiles(pr);
        String token = UUID.randomUUID().toString().replace("-", "");
        StreamTarget target = new StreamTarget(
                new File(dir, fs.filePath(index)), fs.fileSize(index), index, myGen,
                token, ti.pieceLength(), fs.fileOffset(index), th);
        currentTarget = target;
        currentStreamUrl = "http://127.0.0.1:" + httpPort + "/" + token + "/stream";
    }


    private void runWithMetadata(byte[] metadata, File saveDir, int myGen) {
        try {
            SessionManager sm = ensureSession();
            TorrentInfo ti = new TorrentInfo(metadata);
            sm.download(ti, saveDir);
            if (myGen != generation.get()) {
                try { TorrentHandle stale = sm.find(ti.infoHash()); if (stale != null && stale.isValid()) sm.remove(stale); } catch (Exception ignored) {}
                // 普通 stop 保留下载目录以便断点续传/重开；需清空空间请走 clearDownloads()
                // deleteRecursive(saveDir);
                return;
            }
            TorrentHandle th = null;
            for (int r = 0; r < 15 && myGen == generation.get(); r++) {
                th = sm.find(ti.infoHash());
                if (th != null && th.isValid()) break;
                Thread.sleep(100);
            }
            if (th != null && th.isValid() && ti.files().numFiles() == 1) th.setFlags(TorrentFlags.SEQUENTIAL_DOWNLOAD);
            currentInfo = ti; currentHandle = th;
            selectFileInternal(pickBestFileIndex(ti.files()), myGen);
            currentPhase = "live";
        } catch (Exception ex) {
            if (myGen != generation.get()) return;
            currentPhase = "error";
            currentError = "原生 BT 引擎错误：" + (ex.getMessage() != null ? ex.getMessage() : "未知错误");
        }
    }

    @PluginMethod
    public void startFromTorrent(PluginCall call) {
markTaskStarted();
        applySavedNetworkSettingsInternal();
        startBgService("正在读取种子并连接节点...");
        final String b64 = call.getString("base64");
        if (b64 == null || b64.trim().isEmpty()) { call.reject("Missing torrent data"); return; }
        final byte[] metadata;
        try {
            metadata = Base64.decode(b64, Base64.DEFAULT);
        } catch (Exception ex) {
            call.reject("种子文件解码失败"); return;
        }
        final int myGen = generation.incrementAndGet();
        stopInternal(); currentPhase = "metadata"; currentError = null;
        final File saveDir = new File(getPersistentDownloadRoot(), "bt_" + System.currentTimeMillis() + "_" + myGen);
        saveDir.mkdirs(); currentSaveDir = saveDir;
        fetchExecutor.execute(() -> {
            try {
                ensureHttpServer();
                runWithMetadata(metadata, saveDir, myGen);
            } catch (Exception ex) {
                if (myGen != generation.get()) return;
                currentPhase = "error";
                currentError = "原生 BT 引擎错误：" + (ex.getMessage() != null ? ex.getMessage() : "未知错误");
            }
        });
        JSObject ret = new JSObject(); ret.put("started", true); call.resolve(ret);
    }

    @PluginMethod
    public void start(PluginCall call) {
        try { final String _mag = call.getString("magnet", ""); if (_mag != null && _mag.startsWith("magnet:")) fetchExecutor.execute(() -> tryFetchPublicTorrentMeta(_mag)); } catch (Throwable ignored) {}
try { recordTaskEntry(call.getString("magnet", ""), call.getString("title", "")); } catch (Throwable ignored) {}
        markTaskStarted();
        applySavedNetworkSettingsInternal();
        startBgService("正在连接节点并解析磁力...");
        final String magnet = call.getString("magnet");
        if (magnet == null || magnet.trim().isEmpty()) { call.reject("Missing magnet"); return; }
        final int myGen = generation.incrementAndGet();
        stopInternal(); currentPhase = "metadata"; currentError = null;
        final File saveDir = new File(getPersistentDownloadRoot(), "bt_" + System.currentTimeMillis() + "_" + myGen);
        saveDir.mkdirs(); currentSaveDir = saveDir;
        fetchExecutor.execute(() -> {
            try {
                ensureHttpServer();
                SessionManager sm = ensureSession();
                byte[] metadata = readCachedMetadata(magnet);
                if (metadata == null || metadata.length == 0) {
                    metadata = sm.fetchMagnet(enrichMagnet(magnet), 120, saveDir);
                    if (metadata != null && metadata.length > 0) saveCachedMetadata(magnet, metadata);
                }
                if (myGen != generation.get()) { deleteRecursive(saveDir); return; }
                if (metadata == null || metadata.length == 0) {
                    currentPhase = "error";
                    currentError = "120 秒内未获取到种子元数据（若 DHT 节点一直为 0 可能是网络屏蔽了 UDP；若 DHT > 0 说明当前无人做种）";
                    return;
                }
                TorrentInfo ti = new TorrentInfo(metadata);
                sm.download(ti, saveDir);
                if (myGen != generation.get()) {
                    try { TorrentHandle stale = sm.find(ti.infoHash()); if (stale != null && stale.isValid()) sm.remove(stale); } catch (Exception ignored) {}
                    // 普通 stop 保留下载目录以便断点续传/重开；需清空空间请走 clearDownloads()
                    // deleteRecursive(saveDir);
                    return;
                }
                TorrentHandle th = null;
                for (int r = 0; r < 15 && myGen == generation.get(); r++) {
                    th = sm.find(ti.infoHash());
                    if (th != null && th.isValid()) break;
                    Thread.sleep(100);
                }
                if (th != null && th.isValid()) th.setFlags(TorrentFlags.SEQUENTIAL_DOWNLOAD);
                currentInfo = ti; currentHandle = th;
                selectFileInternal(pickBestFileIndex(ti.files()), myGen);
                currentPhase = "live";
            } catch (Exception ex) {
                if (myGen != generation.get()) return;
                currentPhase = "error";
                currentError = "原生 BT 引擎错误：" + (ex.getMessage() != null ? ex.getMessage() : "未知错误");
            }
        });
        JSObject ret = new JSObject(); ret.put("started", true); call.resolve(ret);
    }

    @PluginMethod
    public void getStatus(PluginCall call) {
        boolean includeFiles = Boolean.TRUE.equals(call.getBoolean("includeFiles", false));
        JSObject ret = new JSObject();
        ret.put("phase", currentPhase);
        if (currentError != null) ret.put("error", currentError);
        if (currentStreamUrl != null) ret.put("streamUrl", currentStreamUrl);
        StreamTarget t = currentTarget;
        ret.put("fileIndex", t != null ? t.fileIndex : 0);
        try { ret.put("dhtNodes", session != null ? session.stats().dhtNodes() : 0);
            try { maybeTriggerPeriodicFastResume(currentHandle); } catch (Throwable ignored) {} } catch (Exception ignored) { ret.put("dhtNodes", 0); }
        if (currentInfo != null) {
            ret.put("name", currentInfo.name());
            ret.put("infoHash", currentInfo.infoHash().toHex().toLowerCase(Locale.ROOT));
            if (includeFiles) {
                JSArray files = new JSArray();
                FileStorage fs = currentInfo.files();
                for (int i = 0; i < fs.numFiles(); i++) {
                    JSObject f = new JSObject();
                    f.put("index", i); f.put("name", fs.fileName(i));
                    f.put("path", fs.filePath(i)); f.put("length", fs.fileSize(i));
                    files.put(f);
                }
                ret.put("files", files);
            }
        }
        TorrentHandle th = currentHandle;
        if (th != null && th.isValid()) {
            TorrentStatus st = th.status();
            ret.put("downloadSpeed", st.downloadRate());
            ret.put("uploadSpeed", st.uploadRate());
            ret.put("numPeers", st.numPeers());
            long fileDone = st.totalWantedDone();
            long fileLen = t != null ? t.length : st.totalWanted();
            double fileProg = st.progress();
            if (t != null) {
                try {
                    long[] fp = th.fileProgress();
                    if (fp != null && t.fileIndex >= 0 && t.fileIndex < fp.length) {
                        fileDone = fp[t.fileIndex];
                        fileProg = fileLen > 0 ? Math.min(1.0, (double) fileDone / (double) fileLen) : 0.0;
                    }
                } catch (Exception ignored) {}
            }
            ret.put("downloaded", fileDone);
            ret.put("length", fileLen);
            ret.put("progress", fileProg);
        } else {
            ret.put("downloadSpeed", 0); ret.put("uploadSpeed", 0); ret.put("numPeers", 0);
            ret.put("downloaded", 0); ret.put("length", t != null ? t.length : 0); ret.put("progress", 0);
        }
        try { ret.put("healthHint", computeHealthHint(ret.optLong("downloadSpeed", 0L), ret.optInt("numPeers", 0), ret.optLong("dhtNodes", 0L), ret.optBoolean("ready", false))); } catch (Throwable ignored) {}
        try { updateBgService(ret.optLong("downloadSpeed", 0L), ret.optLong("dhtNodes", 0L), ret.optInt("numPeers", 0)); } catch (Throwable ignored) {}
        call.resolve(ret);
    }

    @PluginMethod
    public void selectFile(PluginCall call) {
        Integer index = call.getInt("index");
        if (index != null) selectFileInternal(index, generation.get());
        call.resolve();
    }

    @PluginMethod
    public void readSubtitle(PluginCall call) {
        Integer index = call.getInt("index");
        if (index == null || currentInfo == null || currentSaveDir == null || currentHandle == null) {
            call.reject("找不到字幕"); return;
        }
        fetchExecutor.execute(() -> {
            try {
                final int subGen = generation.get();
                TorrentInfo ti = currentInfo; TorrentHandle th = currentHandle; File dir = currentSaveDir;
                if (ti == null || th == null || dir == null || !th.isValid() || subGen != generation.get()) { call.reject("已取消"); return; }
                FileStorage fs = ti.files();
                if (index < 0 || index >= fs.numFiles()) { call.reject("字幕索引无效"); return; }
                long subSize = fs.fileSize(index);
                if (subSize <= 0 || subSize > 10L * 1024L * 1024L) { call.reject("字幕大小异常（超过 10MB）"); return; }
                th.filePriority(index, Priority.TOP_PRIORITY);
                int pieceLen = ti.pieceLength();
                long offset = fs.fileOffset(index);
                int firstP = pieceLen > 0 ? (int) (offset / pieceLen) : 0;
                int lastP = pieceLen > 0 ? (int) ((offset + subSize - 1) / pieceLen) : 0;
                for (int pIdx = firstP; pIdx <= lastP; pIdx++) {
                    try { th.setPieceDeadline(pIdx, 0); } catch (Exception ignored) {}
                }
                File sub = new File(dir, fs.filePath(index));
                boolean ready = false;
                for (int i = 0; i < 60; i++) {
                    if (subGen != generation.get()) { call.reject("已取消"); return; }
                    boolean allHave = sub.exists();
                    if (allHave && pieceLen > 0) {
                        for (int pIdx = firstP; pIdx <= lastP; pIdx++) {
                            if (!th.havePiece(pIdx)) { allHave = false; break; }
                        }
                    }
                    if (allHave) { ready = true; break; }
                    Thread.sleep(250);
                }
                if (!ready) { call.reject("字幕下载超时"); return; }
                ByteArrayOutputStream bos = new ByteArrayOutputStream();
                try (FileInputStream fis = new FileInputStream(sub)) {
                    byte[] buf = new byte[8192]; int n;
                    while ((n = fis.read(buf)) > 0) bos.write(buf, 0, n);
                }
                JSObject ret = new JSObject();
                ret.put("name", fs.fileName(index));
                String text = new String(bos.toByteArray(), StandardCharsets.UTF_8);
                if (text.indexOf('\uFFFD') >= 0) { try { text = new String(bos.toByteArray(), "GB18030"); } catch (Exception ignored) {} }
                ret.put("text", text);
                call.resolve(ret);
            } catch (Exception ex) { call.reject("读取字幕失败"); }
        });
    }

    @PluginMethod
    public void stop(PluginCall call) {
        saveTorrentMetaSnapshot(currentHandle);
        stopBgService();
        generation.incrementAndGet(); stopInternal(); call.resolve();
    }

    @PluginMethod
    public void openExternal(PluginCall call) {
        String uri = call.getString("uri");
        if (uri == null || uri.trim().isEmpty()) { call.reject("Missing URI"); return; }
        try {
            Intent intent = new Intent(Intent.ACTION_VIEW, Uri.parse(uri));
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(Intent.createChooser(intent, "选择 BT 下载器或云盘打开"));
            call.resolve();
        } catch (Exception ex) { call.reject("未找到可打开此链接的应用"); }
    }

    @PluginMethod
    public void openStreamExternal(PluginCall call) {
        StreamTarget t = currentTarget;
        TorrentHandle th = currentHandle;
        if (t == null || t.file == null || !t.file.exists()) {
            call.reject("缓冲尚未就绪，请稍后再用外部播放器");
            return;
        }
        long done = 0;
        if (th != null && th.isValid()) {
            try {
                long[] fp = th.fileProgress();
                if (fp != null && t.fileIndex >= 0 && t.fileIndex < fp.length) done = fp[t.fileIndex];
            } catch (Exception ignored) {}
        }
        long total = t.length;
        boolean enough = (done >= 2L * 1024L * 1024L) || (total > 0 && done * 20L >= total) || (total > 0 && done >= total);
        if (!enough) {
            call.reject("缓冲不足（需至少 2MB 或 5%），请稍后再用外部播放器");
            return;
        }
        try {
            Uri contentUri = FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".fileprovider", t.file);
            Intent intent = new Intent(Intent.ACTION_VIEW);
            intent.setDataAndType(contentUri, mimeTypeFor(t.file.getName()));
            intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(Intent.createChooser(intent, "选择外部播放器（推荐 VLC / MX Player）"));
            call.resolve();
        } catch (Exception ex) {
            call.reject("无法唤起外部播放器：" + (ex.getMessage() != null ? ex.getMessage() : "未找到应用"));
        }
    }

    @Override
    protected void handleOnDestroy() {
        closeHttpServer();
        saveTorrentMetaSnapshot(currentHandle);
        stopBgService();
        saveDhtStateIfReady(session, true);
        generation.incrementAndGet(); stopInternal();
        if (httpServer != null) { try { httpServer.close(); } catch (IOException ignored) {} }
        if (session != null) { try { session.stop(); } catch (Exception ignored) {} }
        httpExecutor.shutdownNow();
        fetchExecutor.shutdownNow();
        super.handleOnDestroy();
    }

    // === CIYING_STAGE1_DHT_STATE ===
    private long lastDhtSaveAt = 0L;
    private long lastDhtBoostAt = 0L;

    private File getDhtStateFile() {
        return new File(getContext().getFilesDir(), "dht.state");
    }

    private void saveDhtStateIfReady(SessionManager sessionMgr, boolean force) {
        if (sessionMgr == null) return;
        try {
            long now = System.currentTimeMillis();
            if (!force && (now - lastDhtSaveAt < 45000L)) return;
            long nodes = 0L;
            try { nodes = sessionMgr.stats().dhtNodes(); } catch (Throwable ignored) {}
            if (!force && nodes < 10) return;
            byte[] state = sessionMgr.saveState();
            if (state != null && state.length > 0) {
                File out = getDhtStateFile();
                File tmp = new File(out.getParentFile(), "dht.state.tmp");
                try (FileOutputStream fos = new FileOutputStream(tmp)) {
                    fos.write(state);
                    fos.flush();
                }
                if (tmp.renameTo(out) || (out.delete() && tmp.renameTo(out))) {
                    lastDhtSaveAt = now;
                }
            }
        } catch (Throwable ignored) {}
    }

    private org.libtorrent4j.SessionParams buildSessionParamsWithDht(org.libtorrent4j.SettingsPack sp) {
        try {
            File f = getDhtStateFile();
            if (f.exists() && f.length() > 32 && f.length() < 4 * 1024 * 1024) {
                byte[] buf = new byte[(int) f.length()];
                try (FileInputStream fis = new FileInputStream(f)) {
                    int off = 0, r;
                    while (off < buf.length && (r = fis.read(buf, off, buf.length - off)) > 0) off += r;
                }
                // 兼容 libtorrent4j 2.x 不同小版本的 bdecode / SessionParams 构造
                try {
                    Constructor<org.libtorrent4j.SessionParams> ctor =
                        org.libtorrent4j.SessionParams.class.getConstructor(byte[].class);
                    return ctor.newInstance((Object) buf);
                } catch (Throwable ignored) {}
                try {
                    Class<?> entryCls = Class.forName("org.libtorrent4j.Entry");
                    java.lang.reflect.Method bdec = entryCls.getMethod("bdecode", byte[].class);
                    Object entry = bdec.invoke(null, (Object) buf);
                    Constructor<org.libtorrent4j.SessionParams> ctor =
                        org.libtorrent4j.SessionParams.class.getConstructor(entryCls);
                    return ctor.newInstance(entry);
                } catch (Throwable ignored) {}
            }
        } catch (Throwable ignored) {}
        return new org.libtorrent4j.SessionParams(sp);
    }

    private void boostDhtIfLow(SessionManager sessionMgr, org.libtorrent4j.TorrentHandle th) {
        if (sessionMgr == null) return;
        try {
            long now = System.currentTimeMillis();
            if (now - lastDhtBoostAt < 12000L) return;
            long nodes = 0L;
            try { nodes = sessionMgr.stats().dhtNodes(); } catch (Throwable ignored) {}
            if (nodes < 8) {
                lastDhtBoostAt = now;
                String[][] routers = new String[][]{
                    {"router.bittorrent.com", "6881"},
                    {"dht.transmissionbt.com", "6881"},
                    {"router.utorrent.com", "6881"},
                    {"dht.aelitis.com", "6881"},
                    {"dht.libtorrent.org", "25401"},
                    {"router.silotis.us", "6881"},
                    {"dht.anacrolix.link", "42069"}
                };
                for (String[] rt : routers) {
                    try {
                        try {
                        java.lang.reflect.Method mAdd = sessionMgr.getClass().getMethod("addDhtNode", String.class, int.class);
                        mAdd.invoke(sessionMgr, rt[0], Integer.parseInt(rt[1]));
                    } catch (Throwable ignored) {
                        try {
                            Object swigSession = sessionMgr.swig();
                            if (swigSession != null) {
                                Class<?> pairCls = Class.forName("org.libtorrent4j.swig.string_int_pair");
                                Object sip = pairCls.getConstructor(String.class, int.class).newInstance(rt[0], Integer.parseInt(rt[1]));
                                swigSession.getClass().getMethod("add_dht_node", pairCls).invoke(swigSession, sip);
                            }
                        } catch (Throwable ignored2) {}
                    }
                    } catch (Throwable ignored) {}
                }
                if (th != null && th.isValid()) {
                    try {
                        th.getClass().getMethod("forceDHTAnnounce").invoke(th);
                    } catch (Throwable ignored) {
                        try { th.getClass().getMethod("forceDhtAnnounce").invoke(th); } catch (Throwable ignored2) {}
                    }
                    try { th.forceReannounce(); } catch (Throwable ignored) {}
                }
            }
        } catch (Throwable ignored) {}
    }
    // === END CIYING_STAGE1_DHT_STATE ===


    // === CIYING_STAGE2_FGS ===
    private long lastNotifUpdateAt = 0L;

    private void startBgService(String text) {
        try { TorrentForegroundService.start(getContext(), text); } catch (Throwable ignored) {}
    }

    private void stopBgService() {
        try { TorrentForegroundService.stop(getContext()); } catch (Throwable ignored) {}
    }

    private void updateBgService(long speedBps, long dhtNodes, int peers) {
        try {
            long now = System.currentTimeMillis();
            if (now - lastNotifUpdateAt < 3000L) return;
            lastNotifUpdateAt = now;
            String spd;
            if (speedBps >= 1024 * 1024) spd = String.format(java.util.Locale.US, "%.1f MB/s", speedBps / (1024.0 * 1024.0));
            else if (speedBps >= 1024) spd = String.format(java.util.Locale.US, "%.0f KB/s", speedBps / 1024.0);
            else spd = speedBps + " B/s";
            TorrentForegroundService.update(getContext(), spd + " · 节点 " + peers + " · DHT " + dhtNodes);
        } catch (Throwable ignored) {}
    }
    // === END CIYING_STAGE2_FGS ===


    // === CIYING_STAGE3_PERSIST ===
    private File getPersistentDownloadRoot() {
        File base = null;
        try { base = getContext().getExternalFilesDir(null); } catch (Throwable ignored) {}
        if (base == null) base = getContext().getFilesDir();
        File dir = new File(base, "ciying_downloads");
        if (!dir.exists()) dir.mkdirs();
        return dir;
    }

    private File getResumeDir() {
        File dir = new File(getContext().getFilesDir(), "resume_data");
        if (!dir.exists()) dir.mkdirs();
        return dir;
    }

    private void saveTorrentMetaSnapshot(org.libtorrent4j.TorrentHandle th) {
        if (th == null) return;
        try {
            if (!th.isValid()) return;
            String hash = null;
            try { hash = th.infoHash().toHex().toLowerCase(Locale.US); } catch (Throwable ignored) {}
            if (hash == null || hash.isEmpty()) return;

            org.libtorrent4j.TorrentInfo ti = null;
            try { ti = th.torrentFile(); } catch (Throwable ignored) {}
            if (ti == null) return;

            // 保存 bencoded .torrent 元数据，下次打开同一磁力直接秒开
            File metaDir = new File(getContext().getFilesDir(), "metadata_cache");
            if (!metaDir.exists()) metaDir.mkdirs();
            File metaFile = new File(metaDir, hash + ".torrent");
            if (!metaFile.exists() || metaFile.length() == 0) {
                try {
                    byte[] bencode = null;
                    try {
                        Object entry = ti.getClass().getMethod("toEntry").invoke(ti);
                        if (entry != null) {
                            Object res = entry.getClass().getMethod("bencode").invoke(entry);
                            if (res instanceof byte[]) bencode = (byte[]) res;
                        }
                    } catch (Throwable ignored) {}
                    if (bencode == null) {
                        try {
                            Object res = ti.getClass().getMethod("bencode").invoke(ti);
                            if (res instanceof byte[]) bencode = (byte[]) res;
                        } catch (Throwable ignored) {}
                    }
                    if (bencode != null && bencode.length > 0) {
                        File tmp = new File(metaDir, hash + ".torrent.tmp");
                        try (FileOutputStream fos = new FileOutputStream(tmp)) {
                            fos.write(bencode);
                            fos.flush();
                        }
                        if (!tmp.renameTo(metaFile)) {
                            metaFile.delete();
                            tmp.renameTo(metaFile);
                        }
                    }
                } catch (Throwable ignored) {}
            }

            // 触发 libtorrent4j 异步保存 resume_data（兼容不同小版本方法签名）
            try {
                th.getClass().getMethod("saveResumeData").invoke(th);
            } catch (Throwable ignored) {}
        } catch (Throwable ignored) {}
    }

    private void cleanupOldTempDirs(long maxAgeMs) {
        try {
            File cache = getContext().getCacheDir();
            if (cache == null || !cache.isDirectory()) return;
            File[] items = cache.listFiles();
            if (items == null) return;
            long now = System.currentTimeMillis();
            for (File f : items) {
                if (f != null && f.isDirectory() && f.getName().startsWith("bt_")) {
                    if (now - f.lastModified() > maxAgeMs) {
                        deleteDirQuietly(f);
                    }
                }
            }
        } catch (Throwable ignored) {}
    }

    private void deleteDirQuietly(File f) {
        if (f == null || !f.exists()) return;
        if (f.isDirectory()) {
            File[] children = f.listFiles();
            if (children != null) {
                for (File c : children) deleteDirQuietly(c);
            }
        }
        try { f.delete(); } catch (Throwable ignored) {}
    }

    @PluginMethod
    public void getStorageStats(PluginCall call) {
        try {
            File root = getPersistentDownloadRoot();
            long used = dirSizeBytes(root);
            JSObject ret = new JSObject();
            ret.put("path", root.getAbsolutePath());
            ret.put("usedBytes", used);
            ret.put("availableBytes", getAvailableStorageBytes());
            call.resolve(ret);
        } catch (Throwable t) {
            call.reject("获取存储信息失败: " + t.getMessage());
        }
    }

    @PluginMethod
    public void clearDownloads(PluginCall call) {
        try {
            File root = getPersistentDownloadRoot();
            deleteDirQuietly(root);
            root.mkdirs();
            cleanupOldTempDirs(0L);
            JSObject ret = new JSObject();
            ret.put("ok", true);
            call.resolve(ret);
        } catch (Throwable t) {
            call.reject("清理缓存失败: " + t.getMessage());
        }
    }

    private long dirSizeBytes(File f) {
        if (f == null || !f.exists()) return 0L;
        if (f.isFile()) return f.length();
        long sum = 0L;
        File[] children = f.listFiles();
        if (children != null) {
            for (File c : children) sum += dirSizeBytes(c);
        }
        return sum;
    }
    // === END CIYING_STAGE3_PERSIST ===


    @PluginMethod
    public void openNativePlayer(PluginCall call) {
        String url = call.getString("url", "");
        String title = call.getString("title", "磁映原生播放");
        if (url == null || url.trim().isEmpty()) {
            call.reject("播放地址为空，请等待缓冲开始");
            return;
        }
        try {
            android.content.Intent i = new android.content.Intent(getContext(), NativePlayerActivity.class);
            i.putExtra(NativePlayerActivity.EXTRA_URL, url);
            i.putExtra(NativePlayerActivity.EXTRA_TITLE, title);
            if (getActivity() != null) {
                getActivity().startActivity(i);
            } else {
                i.addFlags(android.content.Intent.FLAG_ACTIVITY_NEW_TASK);
                getContext().startActivity(i);
            }
            JSObject ret = new JSObject();
            ret.put("ok", true);
            call.resolve(ret);
        } catch (Throwable t) {
            call.reject("启动内置播放器失败: " + t.getMessage());
        }
    }


    // === CIYING_STAGE5_SETTINGS_DIAG ===
    private static final String PREFS_NAME = "ciying_bt_prefs";
    private long taskStartedAt = 0L;

    private SharedPreferences getBtPrefs() {
        return getContext().getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
    }

    private void markTaskStarted() {
        taskStartedAt = System.currentTimeMillis();
    }

    private void applySavedNetworkSettingsInternal() {
        try {
            SharedPreferences p = getBtPrefs();
            int maxConn = p.getInt("maxConnections", 200);
            int dlLimit = p.getInt("downloadLimitBps", 0);
            int ulLimit = p.getInt("uploadLimitBps", 0);
            applyLimitsToSession(maxConn, dlLimit, ulLimit);
        } catch (Throwable ignored) {}
    }

    private void applyLimitsToSession(int maxConn, int dlLimit, int ulLimit) {
        SessionManager s = session;
        if (s == null) return;
        try {
            org.libtorrent4j.SettingsPack sp = new org.libtorrent4j.SettingsPack();
            sp.connectionsLimit(Math.max(20, Math.min(1000, maxConn)));
            sp.downloadRateLimit(Math.max(0, dlLimit));
            sp.uploadRateLimit(Math.max(0, ulLimit));
            // === CIYING_SPEED_BOOST: 面向高延迟 4G/5G 的激进请求队列与淘汰策略 ===
            try { sp.setInteger(org.libtorrent4j.swig.settings_pack.int_types.connection_speed.swigValue(), 120); } catch (Throwable ignored) {}
            try { sp.setInteger(org.libtorrent4j.swig.settings_pack.int_types.max_out_request_queue.swigValue(), 1500); } catch (Throwable ignored) {}
            try { sp.setInteger(org.libtorrent4j.swig.settings_pack.int_types.request_queue_time.swigValue(), 5); } catch (Throwable ignored) {}
            try { sp.setInteger(org.libtorrent4j.swig.settings_pack.int_types.peer_connect_timeout.swigValue(), 7); } catch (Throwable ignored) {}
            try { sp.setInteger(org.libtorrent4j.swig.settings_pack.int_types.handshake_timeout.swigValue(), 7); } catch (Throwable ignored) {}
            try { sp.setInteger(org.libtorrent4j.swig.settings_pack.int_types.mixed_mode_algorithm.swigValue(), 0); } catch (Throwable ignored) {}
            try { sp.setBoolean(org.libtorrent4j.swig.settings_pack.bool_types.announce_to_all_trackers.swigValue(), true); } catch (Throwable ignored) {}
            try { sp.setBoolean(org.libtorrent4j.swig.settings_pack.bool_types.announce_to_all_tiers.swigValue(), true); } catch (Throwable ignored) {}
            // === END CIYING_SPEED_BOOST ===
            s.applySettings(sp);
        } catch (Throwable ignored) {}
    }

    private String computeHealthHint(long speedBps, int peers, long dhtNodes, boolean hasMetadata) {
        long elapsedSec = taskStartedAt > 0L ? (System.currentTimeMillis() - taskStartedAt) / 1000L : 0L;
        if (speedBps > 0) return "downloading";
        if (peers > 0 && hasMetadata) return "connected_buffering";
        if (elapsedSec >= 20 && dhtNodes < 5 && peers == 0) return "udp_blocked";
        if (elapsedSec >= 45 && !hasMetadata && peers == 0 && dhtNodes >= 10) return "likely_dead_link";
        if (elapsedSec >= 35 && hasMetadata && peers == 0) return "no_seeds";
        return "searching";
    }

    @PluginMethod
    public void getNetworkSettings(PluginCall call) {
        SharedPreferences p = getBtPrefs();
        JSObject ret = new JSObject();
        ret.put("maxConnections", p.getInt("maxConnections", 200));
        ret.put("downloadLimitBps", p.getInt("downloadLimitBps", 0));
        ret.put("uploadLimitBps", p.getInt("uploadLimitBps", 0));
        call.resolve(ret);
    }

    @PluginMethod
    public void applyNetworkSettings(PluginCall call) {
        SharedPreferences p = getBtPrefs();
        int maxConn = call.getInt("maxConnections", p.getInt("maxConnections", 200));
        int dlLimit = call.getInt("downloadLimitBps", p.getInt("downloadLimitBps", 0));
        int ulLimit = call.getInt("uploadLimitBps", p.getInt("uploadLimitBps", 0));
        maxConn = Math.max(20, Math.min(1000, maxConn));
        dlLimit = Math.max(0, dlLimit);
        ulLimit = Math.max(0, ulLimit);
        p.edit()
            .putInt("maxConnections", maxConn)
            .putInt("downloadLimitBps", dlLimit)
            .putInt("uploadLimitBps", ulLimit)
            .apply();
        applyLimitsToSession(maxConn, dlLimit, ulLimit);
        JSObject ret = new JSObject();
        ret.put("maxConnections", maxConn);
        ret.put("downloadLimitBps", dlLimit);
        ret.put("uploadLimitBps", ulLimit);
        call.resolve(ret);
    }

    @PluginMethod
    public void pauseTask(PluginCall call) {
        try {
            org.libtorrent4j.TorrentHandle th = currentHandle;
            if (th != null && th.isValid()) {
                th.pause();
                saveTorrentMetaSnapshot(th);
                JSObject ret = new JSObject();
                ret.put("paused", true);
                call.resolve(ret);
                return;
            }
            call.reject("当前没有可暂停的任务");
        } catch (Throwable t) {
            call.reject("暂停失败: " + t.getMessage());
        }
    }

    @PluginMethod
    public void resumeTask(PluginCall call) {
        try {
            org.libtorrent4j.TorrentHandle th = currentHandle;
            if (th != null && th.isValid()) {
                th.resume();
                try { th.forceReannounce(); } catch (Throwable ignored) {}
                JSObject ret = new JSObject();
                ret.put("paused", false);
                call.resolve(ret);
                return;
            }
            call.reject("当前没有可继续的任务");
        } catch (Throwable t) {
            call.reject("继续失败: " + t.getMessage());
        }
    }
    // === END CIYING_STAGE5_SETTINGS_DIAG ===


    // === CIYING_STAGE6_MULTITASK ===
    private final Map<String, org.libtorrent4j.TorrentHandle> taskHandles = new ConcurrentHashMap<>();

    private File getTasksJsonFile() {
        return new File(getContext().getFilesDir(), "tasks.json");
    }

    private JSONArray loadTasksJson() {
        try {
            File f = getTasksJsonFile();
            if (!f.exists() || f.length() == 0) return new JSONArray();
            byte[] buf = new byte[(int) f.length()];
            try (FileInputStream fis = new FileInputStream(f)) {
                int off = 0, r;
                while (off < buf.length && (r = fis.read(buf, off, buf.length - off)) > 0) off += r;
            }
            String s = new String(buf, StandardCharsets.UTF_8);
            return new JSONArray(s);
        } catch (Throwable ignored) {
            return new JSONArray();
        }
    }

    private synchronized void saveTasksJson(JSONArray arr) {
        try {
            File out = getTasksJsonFile();
            File tmp = new File(out.getParentFile(), "tasks.json.tmp");
            byte[] bytes = arr.toString().getBytes(StandardCharsets.UTF_8);
            try (FileOutputStream fos = new FileOutputStream(tmp)) {
                fos.write(bytes);
                fos.flush();
            }
            if (!tmp.renameTo(out)) {
                out.delete();
                tmp.renameTo(out);
            }
        } catch (Throwable ignored) {}
    }

    private synchronized void recordTaskEntry(String magnet, String title) {
        try {
            if (magnet == null || magnet.trim().isEmpty()) return;
            String hash = extractInfoHashHex(magnet);
            if (hash == null || hash.isEmpty()) return;
            JSONArray arr = loadTasksJson();
            JSONArray next = new JSONArray();
            boolean updated = false;
            for (int i = 0; i < arr.length(); i++) {
                JSONObject o = arr.optJSONObject(i);
                if (o == null) continue;
                if (hash.equalsIgnoreCase(o.optString("hash", ""))) {
                    o.put("magnet", magnet);
                    if (title != null && !title.isEmpty()) o.put("title", title);
                    o.put("updatedAt", System.currentTimeMillis());
                    next.put(o);
                    updated = true;
                } else {
                    next.put(o);
                }
            }
            if (!updated) {
                JSONObject item = new JSONObject();
                item.put("hash", hash);
                item.put("magnet", magnet);
                item.put("title", (title != null && !title.isEmpty()) ? title : ("磁力 " + hash.substring(0, Math.min(8, hash.length()))));
                item.put("addedAt", System.currentTimeMillis());
                item.put("updatedAt", System.currentTimeMillis());
                next.put(item);
            }
            saveTasksJson(next);
        } catch (Throwable ignored) {}
    }

    private String extractInfoHashHex(String magnet) {
        if (magnet == null) return "";
        String lower = magnet.toLowerCase(Locale.US);
        int idx = lower.indexOf("xt=urn:btih:");
        if (idx < 0) return "";
        String rest = lower.substring(idx + "xt=urn:btih:".length());
        int amp = rest.indexOf('&');
        if (amp > 0) rest = rest.substring(0, amp);
        return rest.trim();
    }

    private void trackActiveHandleIfAny() {
        try {
            org.libtorrent4j.TorrentHandle th = currentHandle;
            if (th != null && th.isValid()) {
                String h = th.infoHash().toHex().toLowerCase(Locale.US);
                if (!h.isEmpty()) taskHandles.put(h, th);
            }
        } catch (Throwable ignored) {}
    }

    @PluginMethod
    public void listTasks(PluginCall call) {
        trackActiveHandleIfAny();
        try {
            JSONArray saved = loadTasksJson();
            JSONArray out = new JSONArray();
            for (int i = 0; i < saved.length(); i++) {
                JSONObject base = saved.optJSONObject(i);
                if (base == null) continue;
                String h = base.optString("hash", "").toLowerCase(Locale.US);
                JSONObject item = new JSONObject();
                item.put("hash", h);
                item.put("magnet", base.optString("magnet", ""));
                item.put("title", base.optString("title", h));
                item.put("addedAt", base.optLong("addedAt", 0L));
                item.put("updatedAt", base.optLong("updatedAt", 0L));
                item.put("active", false);
                item.put("paused", false);
                item.put("progress", 0.0);
                item.put("downloadSpeed", 0L);
                item.put("numPeers", 0);

                org.libtorrent4j.TorrentHandle th = taskHandles.get(h);
                if (th != null && th.isValid()) {
                    try {
                        org.libtorrent4j.TorrentStatus st = th.status();
                        item.put("active", true);
                        item.put("progress", st.progress());
                        item.put("downloadSpeed", st.downloadPayloadRate());
                        item.put("numPeers", st.numPeers());
                        String nm = st.name();
                        if (nm != null && !nm.isEmpty()) item.put("title", nm);
                        try {
                            Object flags = st.getClass().getMethod("flags").invoke(st);
                            item.put("paused", flags != null && flags.toString().toLowerCase(Locale.US).contains("paused"));
                        } catch (Throwable ignored) {}
                    } catch (Throwable ignored) {}
                }
                out.put(item);
            }
            JSObject ret = new JSObject();
            ret.put("tasks", out);
            call.resolve(ret);
        } catch (Throwable t) {
            call.reject("读取任务列表失败: " + t.getMessage());
        }
    }

    @PluginMethod
    public void pauseTaskByHash(PluginCall call) {
        trackActiveHandleIfAny();
        String hash = call.getString("hash", "").toLowerCase(Locale.US).trim();
        org.libtorrent4j.TorrentHandle th = hash.isEmpty() ? currentHandle : taskHandles.get(hash);
        if (th == null || !th.isValid()) {
            call.reject("任务未在运行中");
            return;
        }
        try {
            th.pause();
            JSObject ret = new JSObject();
            ret.put("ok", true);
            ret.put("paused", true);
            call.resolve(ret);
        } catch (Throwable t) {
            call.reject("暂停任务失败: " + t.getMessage());
        }
    }

    @PluginMethod
    public void resumeTaskByHash(PluginCall call) {
        trackActiveHandleIfAny();
        String hash = call.getString("hash", "").toLowerCase(Locale.US).trim();
        org.libtorrent4j.TorrentHandle th = hash.isEmpty() ? currentHandle : taskHandles.get(hash);
        if (th == null || !th.isValid()) {
            call.reject("任务未在活跃队列中，请直接从列表重新打开该磁力");
            return;
        }
        try {
            th.resume();
            try { th.forceReannounce(); } catch (Throwable ignored) {}
            JSObject ret = new JSObject();
            ret.put("ok", true);
            ret.put("paused", false);
            call.resolve(ret);
        } catch (Throwable t) {
            call.reject("继续任务失败: " + t.getMessage());
        }
    }

    @PluginMethod
    public void removeTaskByHash(PluginCall call) {
        String hash = call.getString("hash", "").toLowerCase(Locale.US).trim();
        if (hash.isEmpty()) {
            call.reject("缺少任务 hash");
            return;
        }
        try {
            org.libtorrent4j.TorrentHandle th = taskHandles.remove(hash);
            if (th != null && th.isValid()) {
                try { th.pause(); } catch (Throwable ignored) {}
            }
            JSONArray saved = loadTasksJson();
            JSONArray next = new JSONArray();
            for (int i = 0; i < saved.length(); i++) {
                JSONObject o = saved.optJSONObject(i);
                if (o != null && !hash.equalsIgnoreCase(o.optString("hash", ""))) {
                    next.put(o);
                }
            }
            saveTasksJson(next);
            JSObject ret = new JSObject();
            ret.put("ok", true);
            call.resolve(ret);
        } catch (Throwable t) {
            call.reject("移除任务失败: " + t.getMessage());
        }
    }
    // === END CIYING_STAGE6_MULTITASK ===


    // === CIYING_STAGE7_BIGTORRENT ===
    private boolean isBitCometPaddingFile(String name) {
        if (name == null || name.isEmpty()) return false;
        String lower = name.toLowerCase(java.util.Locale.US);
        return lower.contains("_____padding_file_")
            || lower.contains(".____padding_file")
            || lower.contains("__padding_file");
    }

    private void ignorePaddingFilesSafely(org.libtorrent4j.TorrentHandle th) {
        if (th == null) return;
        try {
            if (!th.isValid()) return;
            org.libtorrent4j.TorrentInfo ti = th.torrentFile();
            if (ti == null) return;
            int n = ti.numFiles();
            if (n <= 0 || n > 2000) return;
            org.libtorrent4j.FileStorage fs = ti.files();
            for (int i = 0; i < n; i++) {
                String path = fs.filePath(i);
                if (isBitCometPaddingFile(path)) {
                    try { th.filePriority(i, org.libtorrent4j.Priority.IGNORE); } catch (Throwable ignored) {}
                }
            }
        } catch (Throwable ignored) {}
    }

    private long getAvailableStorageBytes() {
        try {
            java.io.File root = getPersistentDownloadRoot();
            StatFs stat = new StatFs(root.getAbsolutePath());
            return stat.getAvailableBytes();
        } catch (Throwable ignored) {
            return -1L;
        }
    }
    // === END CIYING_STAGE7_BIGTORRENT ===


    // === CIYING_CLOSE_HTTP_SERVER ===
    private synchronized void closeHttpServer() {
        try {
            if (httpServer != null) {
                try { httpServer.close(); } catch (Throwable ignored) {}
                httpServer = null;
            }
        } catch (Throwable ignored) {}
    }


    // === CIYING_FASTRESUME_LOOP ===
    private volatile boolean resumeListenerAttached = false;
    private long lastResumeTriggerAt = 0L;

    private java.io.File getFastResumeFile(String hashHex) {
        String h = (hashHex == null ? "" : hashHex.toLowerCase(java.util.Locale.US).trim());
        java.io.File dir = getResumeDir();
        return new java.io.File(dir, h + ".fastresume");
    }

    private void attachFastResumeListenerIfNeeded(org.libtorrent4j.SessionManager sessionMgr) {
        if (sessionMgr == null || resumeListenerAttached) return;
        resumeListenerAttached = true;
        try {
            sessionMgr.addListener(new org.libtorrent4j.AlertListener() {
                @Override
                public int[] types() {
                    return new int[]{ org.libtorrent4j.alerts.AlertType.SAVE_RESUME_DATA.swig() };
                }

                @Override
                public void alert(org.libtorrent4j.alerts.Alert<?> alert) {
                    try {
                        if (!(alert instanceof org.libtorrent4j.alerts.SaveResumeDataAlert)) return;
                        org.libtorrent4j.alerts.SaveResumeDataAlert srda =
                            (org.libtorrent4j.alerts.SaveResumeDataAlert) alert;
                        org.libtorrent4j.TorrentHandle handle = srda.handle();
                        if (handle == null || !handle.isValid()) return;
                        String hash = handle.infoHash().toHex().toLowerCase(java.util.Locale.US);
                        if (hash == null || hash.isEmpty()) return;

                        byte[] buf = serializeResumeParamsSafely(srda.params());
                        if (buf != null && buf.length > 0) {
                            writeFastResumeAtomic(hash, buf);
                        }
                    } catch (Throwable ignored) {}
                }
            });
        } catch (Throwable ignored) {
            resumeListenerAttached = false;
        }
    }

    private byte[] serializeResumeParamsSafely(org.libtorrent4j.AddTorrentParams params) {
        if (params == null) return null;
        try {
            Object swigParams = params.swig();
            if (swigParams != null) {
                Class<?> ltCls = Class.forName("org.libtorrent4j.swig.libtorrent");
                java.lang.reflect.Method writeBuf = ltCls.getMethod("write_resume_data_buf", swigParams.getClass());
                Object byteVec = writeBuf.invoke(null, swigParams);
                if (byteVec != null) {
                    Class<?> vecCls = Class.forName("org.libtorrent4j.Vectors");
                    java.lang.reflect.Method toBytes = vecCls.getMethod("byte_vector2bytes", byteVec.getClass());
                    Object res = toBytes.invoke(null, byteVec);
                    if (res instanceof byte[]) return (byte[]) res;
                }
            }
        } catch (Throwable ignored) {}
        try {
            Object res = params.getClass().getMethod("bencode").invoke(params);
            if (res instanceof byte[]) return (byte[]) res;
        } catch (Throwable ignored) {}
        return null;
    }

    private void writeFastResumeAtomic(String hash, byte[] data) {
        try {
            java.io.File out = getFastResumeFile(hash);
            java.io.File tmp = new java.io.File(out.getParentFile(), hash + ".fastresume.tmp");
            try (java.io.FileOutputStream fos = new java.io.FileOutputStream(tmp)) {
                fos.write(data);
                fos.flush();
            }
            if (!tmp.renameTo(out)) {
                out.delete();
                tmp.renameTo(out);
            }
        } catch (Throwable ignored) {}
    }

    private byte[] loadFastResumeBytes(String hash) {
        try {
            java.io.File f = getFastResumeFile(hash);
            if (!f.exists() || f.length() == 0 || f.length() > 16 * 1024 * 1024) return null;
            byte[] buf = new byte[(int) f.length()];
            try (java.io.FileInputStream fis = new java.io.FileInputStream(f)) {
                int off = 0, r;
                while (off < buf.length && (r = fis.read(buf, off, buf.length - off)) > 0) off += r;
            }
            return buf;
        } catch (Throwable ignored) {
            return null;
        }
    }

    private void maybeTriggerPeriodicFastResume(org.libtorrent4j.TorrentHandle th) {
        if (th == null) return;
        try {
            long now = System.currentTimeMillis();
            if (now - lastResumeTriggerAt < 60000L) return;
            if (!th.isValid()) return;
            lastResumeTriggerAt = now;
            try { th.getClass().getMethod("saveResumeData").invoke(th); } catch (Throwable ignored) {}
        } catch (Throwable ignored) {}
    }

    @PluginMethod
    public void getResumeInfo(PluginCall call) {
        String hash = call.getString("hash", "").toLowerCase(java.util.Locale.US).trim();
        if (hash.isEmpty()) {
            org.libtorrent4j.TorrentHandle th = currentHandle;
            if (th != null && th.isValid()) {
                try { hash = th.infoHash().toHex().toLowerCase(java.util.Locale.US); } catch (Throwable ignored) {}
            }
        }
        java.io.File f = getFastResumeFile(hash);
        JSObject ret = new JSObject();
        ret.put("hash", hash);
        ret.put("exists", f.exists() && f.length() > 0);
        ret.put("sizeBytes", f.exists() ? f.length() : 0L);
        ret.put("updatedAt", f.exists() ? f.lastModified() : 0L);
        call.resolve(ret);
    }
    // === END CIYING_FASTRESUME_LOOP ===


    // === CIYING_ITORRENTS_FALLBACK ===
    private java.io.File tryFetchPublicTorrentMeta(String magnet) {
        try {
            String hash = extractInfoHashHex(magnet);
            if (hash == null || !hash.matches("[a-fA-F0-9]{40}")) return null;
            String lower = hash.toLowerCase(java.util.Locale.US);
            String upper = hash.toUpperCase(java.util.Locale.US);

            java.io.File metaDir = new java.io.File(getContext().getFilesDir(), "metadata_cache");
            if (!metaDir.exists()) metaDir.mkdirs();
            java.io.File cached = new java.io.File(metaDir, lower + ".torrent");
            if (cached.exists() && cached.length() > 32) return cached;

            java.net.URL url = new java.net.URL("https://itorrents.org/torrent/" + upper + ".torrent");
            java.net.HttpURLConnection conn = (java.net.HttpURLConnection) url.openConnection();
            conn.setConnectTimeout(4500);
            conn.setReadTimeout(6000);
            conn.setRequestProperty("User-Agent", "Mozilla/5.0 (Linux; Android) CiyingPlayer");
            conn.setInstanceFollowRedirects(true);
            int code = conn.getResponseCode();
            if (code != 200) { conn.disconnect(); return null; }

            java.io.ByteArrayOutputStream bos = new java.io.ByteArrayOutputStream();
            try (java.io.InputStream is = conn.getInputStream()) {
                byte[] buf = new byte[16384];
                int n;
                int total = 0;
                while ((n = is.read(buf)) > 0) {
                    total += n;
                    if (total > 5 * 1024 * 1024) { conn.disconnect(); return null; }
                    bos.write(buf, 0, n);
                }
            }
            conn.disconnect();

            byte[] data = bos.toByteArray();
            // bencoded .torrent 字典必须以 'd' 开头
            if (data.length < 32 || data[0] != 'd') return null;

            java.io.File tmp = new java.io.File(metaDir, lower + ".torrent.tmp");
            try (java.io.FileOutputStream fos = new java.io.FileOutputStream(tmp)) {
                fos.write(data);
                fos.flush();
            }
            if (!tmp.renameTo(cached)) {
                cached.delete();
                tmp.renameTo(cached);
            }
            return cached.exists() ? cached : null;
        } catch (Throwable ignored) {
            return null;
        }
    }

    @PluginMethod
    public void prefetchTorrentMeta(PluginCall call) {
        String magnet = call.getString("magnet", "");
        if (magnet == null || magnet.trim().isEmpty()) {
            call.reject("缺少 magnet 参数");
            return;
        }
        fetchExecutor.execute(() -> {
            java.io.File f = tryFetchPublicTorrentMeta(magnet);
            JSObject ret = new JSObject();
            ret.put("found", f != null && f.exists());
            ret.put("sizeBytes", f != null ? f.length() : 0L);
            call.resolve(ret);
        });
    }
    // === END CIYING_ITORRENTS_FALLBACK ===

}
