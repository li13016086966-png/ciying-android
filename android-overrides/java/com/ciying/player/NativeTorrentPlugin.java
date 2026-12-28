package com.ciying.player;

import android.content.Intent;
import android.net.Uri;
import android.util.Log;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import org.libtorrent4j.FileStorage;
import org.libtorrent4j.Priority;
import org.libtorrent4j.SessionManager;
import org.libtorrent4j.SessionParams;
import org.libtorrent4j.SettingsPack;
import org.libtorrent4j.TorrentFlags;
import org.libtorrent4j.TorrentHandle;
import org.libtorrent4j.TorrentInfo;
import org.libtorrent4j.TorrentStatus;
import org.libtorrent4j.swig.settings_pack;
import java.io.BufferedReader;
import java.io.File;
import java.io.IOException;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.io.RandomAccessFile;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicInteger;

@CapacitorPlugin(name = "NativeTorrent")
public class NativeTorrentPlugin extends Plugin {
    private static final String TAG = "CiyingNativeBT";
    private static final String DHT_BOOTSTRAP =
            "router.bittorrent.com:6881,dht.transmissionbt.com:6881,router.utorrent.com:6881,dht.aelitis.com:6881";
    private final ExecutorService executor = Executors.newSingleThreadExecutor();
    private final AtomicInteger generation = new AtomicInteger(0);
    private volatile SessionManager session;
    private volatile TorrentHandle currentHandle;
    private volatile TorrentInfo currentInfo;
    private volatile File currentSaveDir;
    private volatile File currentTargetFile;
    private volatile long currentTargetLength = 0;
    private volatile int currentFileIndex = 0;
    private volatile String currentPhase = "idle";
    private volatile String currentError = null;
    private volatile String currentStreamUrl = null;
    private volatile ServerSocket httpServer;
    private volatile int httpPort = 0;

    private synchronized SessionManager ensureSession() {
        if (session == null) {
            SettingsPack sp = new SettingsPack();
            sp.setBoolean(settings_pack.bool_types.enable_dht.swigValue(), true);
            sp.setBoolean(settings_pack.bool_types.enable_lsd.swigValue(), true);
            sp.setBoolean(settings_pack.bool_types.enable_upnp.swigValue(), true);
            sp.setBoolean(settings_pack.bool_types.enable_natpmp.swigValue(), true);
            sp.setString(settings_pack.string_types.dht_bootstrap_nodes.swigValue(), DHT_BOOTSTRAP);
            sp.setInteger(settings_pack.int_types.alert_queue_size.swigValue(), 1000);
            sp.setInteger(settings_pack.int_types.connections_limit.swigValue(), 200);
            SessionManager sm = new SessionManager();
            sm.start(new SessionParams(sp));
            session = sm;
            Log.i(TAG, "libtorrent4j started");
        }
        return session;
    }

    private synchronized String ensureHttpServer() throws IOException {
        if (httpServer == null || httpServer.isClosed()) {
            httpServer = new ServerSocket(0, 16, InetAddress.getByName("127.0.0.1"));
            httpPort = httpServer.getLocalPort();
            final ServerSocket srv = httpServer;
            new Thread(() -> serveLoop(srv), "ciying-http-stream").start();
        }
        return "http://127.0.0.1:" + httpPort + "/stream";
    }

    private void serveLoop(ServerSocket server) {
        while (!server.isClosed()) {
            try {
                final Socket client = server.accept();
                final int reqGen = generation.get();
                new Thread(() -> handleClient(client, reqGen), "ciying-http-client").start();
            } catch (IOException ignored) { break; }
        }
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
        return "Access-Control-Allow-Origin: *\r\n"
             + "Access-Control-Allow-Methods: GET, HEAD, OPTIONS\r\n"
             + "Access-Control-Allow-Headers: Range, Content-Type\r\n"
             + "Access-Control-Expose-Headers: Content-Range, Content-Length, Accept-Ranges\r\n";
    }

    private void handleClient(Socket socket, int reqGen) {
        try {
            socket.setSoTimeout(15000);
            BufferedReader reader = new BufferedReader(new InputStreamReader(socket.getInputStream()));
            String requestLine = reader.readLine();
            if (requestLine == null) { socket.close(); return; }
            boolean isOptions = requestLine.toUpperCase(Locale.ROOT).startsWith("OPTIONS ");
            boolean isHead = requestLine.toUpperCase(Locale.ROOT).startsWith("HEAD ");
            String rangeHeader = null, line;
            while ((line = reader.readLine()) != null && !line.isEmpty()) {
                if (line.toLowerCase(Locale.ROOT).startsWith("range:")) rangeHeader = line.substring(6).trim();
            }
            OutputStream out = socket.getOutputStream();
            if (isOptions) {
                out.write(("HTTP/1.1 204 No Content\r\n" + corsHeaders() + "Connection: close\r\n\r\n").getBytes());
                out.flush(); socket.close(); return;
            }
            File file = currentTargetFile;
            long totalLen = currentTargetLength;
            if (file == null || totalLen <= 0) {
                out.write(("HTTP/1.1 404 Not Found\r\n" + corsHeaders() + "Content-Length: 0\r\n\r\n").getBytes());
                out.flush(); socket.close(); return;
            }
            int waits = 0;
            while (!file.exists() && waits < 40 && reqGen == generation.get()) { Thread.sleep(250); waits++; }
            if (!file.exists() || reqGen != generation.get()) {
                out.write(("HTTP/1.1 503 Service Unavailable\r\n" + corsHeaders() + "Content-Length: 0\r\n\r\n").getBytes());
                out.flush(); socket.close(); return;
            }
            long start = 0, end = totalLen - 1;
            boolean partial = false;
            if (rangeHeader != null && rangeHeader.startsWith("bytes=")) {
                partial = true;
                String[] parts = rangeHeader.substring(6).split(",")[0].trim().split("-", -1);
                if (!parts[0].isEmpty()) start = Long.parseLong(parts[0]);
                if (parts.length > 1 && !parts[1].isEmpty()) end = Long.parseLong(parts[1]);
                if (end >= totalLen) end = totalLen - 1;
            }
            long contentLen = Math.max(0, end - start + 1);
            StringBuilder h = new StringBuilder();
            h.append(partial ? "HTTP/1.1 206 Partial Content\r\n" : "HTTP/1.1 200 OK\r\n");
            h.append(corsHeaders());
            h.append("Content-Type: ").append(mimeTypeFor(file.getName())).append("\r\n");
            h.append("Accept-Ranges: bytes\r\nContent-Length: ").append(contentLen).append("\r\n");
            if (partial) h.append("Content-Range: bytes ").append(start).append("-").append(end).append("/").append(totalLen).append("\r\n");
            h.append("Connection: close\r\n\r\n");
            out.write(h.toString().getBytes()); out.flush();
            if (isHead) return;
            try (RandomAccessFile raf = new RandomAccessFile(file, "r")) {
                raf.seek(start);
                byte[] buf = new byte[65536];
                long rem = contentLen;
                int eofWaits = 0;
                while (rem > 0 && reqGen == generation.get() && currentTargetFile != null) {
                    int n = raf.read(buf, 0, (int) Math.min(buf.length, rem));
                    if (n <= 0) {
                        eofWaits++;
                        if (eofWaits > 60) break; // 最多等待 12 秒，避免僵尸线程
                        Thread.sleep(200);
                        continue;
                    }
                    eofWaits = 0;
                    out.write(buf, 0, n); rem -= n;
                }
                out.flush();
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
        currentPhase = "idle"; currentError = null; currentStreamUrl = null;
        currentTargetFile = null; currentTargetLength = 0;
        TorrentHandle th = currentHandle; currentHandle = null; currentInfo = null;
        if (session != null && th != null) { try { session.remove(th); } catch (Exception ignored) {} }
        File dir = currentSaveDir; currentSaveDir = null;
        if (dir != null) deleteRecursive(dir);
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

    private void selectFileInternal(int index) {
        if (currentInfo == null || currentSaveDir == null) return;
        FileStorage fs = currentInfo.files();
        if (index < 0 || index >= fs.numFiles()) return;
        Priority[] pr = new Priority[fs.numFiles()];
        for (int i = 0; i < pr.length; i++) pr[i] = (i == index) ? Priority.TOP_PRIORITY : Priority.IGNORE;
        if (currentHandle != null && currentHandle.isValid()) currentHandle.prioritizeFiles(pr);
        currentFileIndex = index;
        currentTargetFile = new File(currentSaveDir, fs.filePath(index));
        currentTargetLength = fs.fileSize(index);
    }

    @PluginMethod
    public void start(PluginCall call) {
        final String magnet = call.getString("magnet");
        if (magnet == null || magnet.trim().isEmpty()) { call.reject("Missing magnet"); return; }
        final int myGen = generation.incrementAndGet();
        stopInternal(); currentPhase = "metadata"; currentError = null;
        final File saveDir = new File(getContext().getCacheDir(), "bt_" + System.currentTimeMillis());
        saveDir.mkdirs(); currentSaveDir = saveDir;
        executor.execute(() -> {
            try {
                String streamUrl = ensureHttpServer();
                SessionManager sm = ensureSession();
                byte[] metadata = sm.fetchMagnet(magnet, 60, saveDir);
                if (myGen != generation.get()) return;
                if (metadata == null || metadata.length == 0) {
                    currentPhase = "error";
                    currentError = "60 秒内未获取到种子元数据（可能为死链或当前网络屏蔽了 DHT/UDP 节点）";
                    return;
                }
                TorrentInfo ti = new TorrentInfo(metadata);
                sm.download(ti, saveDir);
                if (myGen != generation.get()) return;
                // 重试等待句柄注册成功，确保顺序下载和单文件优先一定生效
                TorrentHandle th = null;
                for (int r = 0; r < 15 && myGen == generation.get(); r++) {
                    th = sm.find(ti.infoHash());
                    if (th != null && th.isValid()) break;
                    Thread.sleep(100);
                }
                if (th != null && th.isValid()) th.setFlags(TorrentFlags.SEQUENTIAL_DOWNLOAD);
                currentInfo = ti; currentHandle = th;
                selectFileInternal(pickBestFileIndex(ti.files()));
                currentStreamUrl = streamUrl + "?t=" + System.currentTimeMillis();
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
        JSObject ret = new JSObject();
        ret.put("phase", currentPhase);
        if (currentError != null) ret.put("error", currentError);
        if (currentStreamUrl != null) ret.put("streamUrl", currentStreamUrl);
        ret.put("fileIndex", currentFileIndex);
        if (currentInfo != null) {
            ret.put("name", currentInfo.name());
            ret.put("infoHash", currentInfo.infoHash().toHex().toLowerCase(Locale.ROOT));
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
        if (currentHandle != null && currentHandle.isValid()) {
            TorrentStatus st = currentHandle.status();
            ret.put("downloadSpeed", st.downloadRate());
            ret.put("uploadSpeed", st.uploadRate());
            ret.put("numPeers", st.numPeers());
            ret.put("downloaded", st.totalWantedDone());
            ret.put("length", currentTargetLength > 0 ? currentTargetLength : st.totalWanted());
            ret.put("progress", st.progress());
        } else {
            ret.put("downloadSpeed", 0); ret.put("uploadSpeed", 0); ret.put("numPeers", 0);
            ret.put("downloaded", 0); ret.put("length", currentTargetLength); ret.put("progress", 0);
        }
        call.resolve(ret);
    }

    @PluginMethod
    public void selectFile(PluginCall call) {
        Integer index = call.getInt("index");
        if (index != null) {
            selectFileInternal(index);
            currentStreamUrl = "http://127.0.0.1:" + httpPort + "/stream?t=" + System.currentTimeMillis();
        }
        call.resolve();
    }

    @PluginMethod
    public void stop(PluginCall call) {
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
        String url = call.getString("url");
        String mime = call.getString("mime", "video/*");
        if (url == null || url.trim().isEmpty()) { call.reject("Missing URL"); return; }
        try {
            Intent intent = new Intent(Intent.ACTION_VIEW);
            intent.setDataAndType(Uri.parse(url), mime);
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(Intent.createChooser(intent, "选择外部播放器（推荐 VLC / MX Player）"));
            call.resolve();
        } catch (Exception ex) { call.reject("未找到外部播放器"); }
    }

    @Override
    protected void handleOnDestroy() {
        generation.incrementAndGet(); stopInternal();
        if (httpServer != null) { try { httpServer.close(); } catch (IOException ignored) {} }
        if (session != null) { try { session.stop(); } catch (Exception ignored) {} }
        executor.shutdownNow();
        super.handleOnDestroy();
    }
}
