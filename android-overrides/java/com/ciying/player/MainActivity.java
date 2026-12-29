package com.ciying.player;




import android.os.Build;import android.content.pm.PackageManager;import android.Manifest;import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.util.Base64;
import android.view.WindowManager;
import android.webkit.WebSettings;
import android.webkit.WebView;
import com.getcapacitor.BridgeActivity;
import org.json.JSONObject;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;

public class MainActivity extends BridgeActivity {
    private String pendingMagnet = null;
    private String pendingTorrentB64 = null;
    private String pendingTorrentName = null;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(NativeTorrentPlugin.class);
        super.onCreate(savedInstanceState);
        
        // Android 13+ 运行时申请通知权限，保障前台服务常驻通知正常显示
        if (Build.VERSION.SDK_INT >= 33) {
            try {
                if (checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS)
                        != PackageManager.PERMISSION_GRANTED) {
                    requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS}, 4103);
                }
            } catch (Throwable ignored) {}
        }
getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        if (this.bridge != null && this.bridge.getWebView() != null) {
            WebView webView = this.bridge.getWebView();
            WebSettings settings = webView.getSettings();
            settings.setDomStorageEnabled(true);
            settings.setMediaPlaybackRequiresUserGesture(false);
            settings.setMixedContentMode(WebSettings.MIXED_CONTENT_ALWAYS_ALLOW);
        }
        handleIncomingIntent(getIntent());
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        handleIncomingIntent(intent);
    }

    private void dispatchPending() {
        if (this.bridge == null || this.bridge.getWebView() == null) return;
        final WebView wv = this.bridge.getWebView();
        if (pendingMagnet != null) {
            final String m = pendingMagnet;
            String js = "window.__ciyingPendingMagnet = " + JSONObject.quote(m) + ";"
                    + "window.dispatchEvent(new CustomEvent('ciying-magnet', { detail: " + JSONObject.quote(m) + " }));";
            wv.post(() -> wv.evaluateJavascript(js, null));
        }
        if (pendingTorrentB64 != null) {
            final String b64 = pendingTorrentB64;
            final String name = pendingTorrentName != null ? pendingTorrentName : "imported.torrent";
            String js = "window.__ciyingPendingTorrent = { base64: " + JSONObject.quote(b64) + ", name: " + JSONObject.quote(name) + " };"
                    + "window.dispatchEvent(new CustomEvent('ciying-torrent', { detail: window.__ciyingPendingTorrent }));";
            wv.post(() -> wv.evaluateJavascript(js, null));
        }
    }

    private void handleIncomingIntent(Intent intent) {
        if (intent == null || intent.getData() == null) return;
        Uri data = intent.getData();
        String scheme = data.getScheme() != null ? data.getScheme().toLowerCase() : "";
        if ("magnet".equals(scheme)) {
            pendingMagnet = data.toString();
            pendingTorrentB64 = null;
            dispatchPending();
            return;
        }
        if ("content".equals(scheme) || "file".equals(scheme)) {
            try (InputStream is = getContentResolver().openInputStream(data)) {
                if (is == null) return;
                ByteArrayOutputStream bos = new ByteArrayOutputStream();
                byte[] buf = new byte[8192];
                int n;
                long total = 0;
                while ((n = is.read(buf)) > 0) {
                    total += n;
                    if (total > 10L * 1024L * 1024L) return; // 超过 10MB 忽略异常文件
                    bos.write(buf, 0, n);
                }
                byte[] rawBytes = bos.toByteArray();
                String seg = data.getLastPathSegment() != null ? data.getLastPathSegment().toLowerCase() : "";
                boolean isLikelyTorrent = seg.endsWith(".torrent") || (rawBytes.length > 12 && rawBytes[0] == 'd' && new String(rawBytes, 0, Math.min(rawBytes.length, 256)).contains("info"));
                if (!isLikelyTorrent) return;
                pendingTorrentB64 = Base64.encodeToString(rawBytes, Base64.NO_WRAP);
                pendingTorrentName = data.getLastPathSegment() != null ? data.getLastPathSegment() : "imported.torrent";
                pendingMagnet = null;
                dispatchPending();
            } catch (Exception ignored) {}
        }
    }
}
