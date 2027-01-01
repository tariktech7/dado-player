package com.tarik.dadoplayer.tv;

import android.app.Activity;
import android.content.Intent;
import android.graphics.Color;
import android.os.Build;
import android.os.Bundle;
import android.view.KeyEvent;
import android.view.View;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import android.widget.FrameLayout;
import androidx.core.util.Consumer;
import androidx.webkit.WebViewAssetLoader;
import androidx.webkit.WebViewClientCompat;
import androidx.webkit.WebViewCompat;
import androidx.webkit.WebViewFeature;
import org.json.JSONException;
import org.json.JSONObject;
import java.io.ByteArrayInputStream;
import java.nio.charset.StandardCharsets;

public final class GoogleTvActivity extends Activity {
    private static final String ORIGIN = "https://appassets.androidplatform.net";
    private static final String ASSETS = ORIGIN + "/assets/tv/";
    private static final String INDEX = ASSETS + "index.html";
    private static final String DEVICE_IDENTITY = ASSETS + "device-identity.json";
    private static final String AMAZON_IAP = ASSETS + "amazon-iap.json";
    private static final int TRAILER = 1;
    private WebView web;
    private TvPlayback playback;
    private TvTiles tiles;
    private TvStore store;
    private boolean clientReady;

    @Override protected void onCreate(Bundle savedState) {
        super.onCreate(savedState);
        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(Color.BLACK);
        setContentView(root);
        immersive();
        boolean modernBridge = WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER);
        web = new WebView(this);
        web.setBackgroundColor(Color.TRANSPARENT);
        web.setFocusable(true);
        web.setFocusableInTouchMode(true);
        web.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_YES);
        web.getSettings().setJavaScriptEnabled(true);
        web.getSettings().setDomStorageEnabled(true);
        // Honor the device-width viewport set by the shared client's Google TV adapter.
        web.getSettings().setUseWideViewPort(true);
        web.getSettings().setMediaPlaybackRequiresUserGesture(false);
        web.getSettings().setAllowFileAccess(false);
        web.getSettings().setAllowContentAccess(false);
        if ((getApplicationInfo().flags & android.content.pm.ApplicationInfo.FLAG_DEBUGGABLE) != 0)
            WebView.setWebContentsDebuggingEnabled(true);
        playback = new TvPlayback(root, web, ASSETS + "test-video.mp4");
        tiles = new TvTiles(root, web, ASSETS + "test-video.mp4");
        store = new TvStore(getApplicationContext(), () -> {
            if (web != null && INDEX.equals(web.getUrl())) {
                web.evaluateJavascript("window.dispatchEvent(new Event('dado-amazon-purchases'))", null);
            }
        });
        root.addView(web, new FrameLayout.LayoutParams(-1, -1));

        ProviderRequests providers = new ProviderRequests(ORIGIN);
        WebViewAssetLoader assets = new WebViewAssetLoader.Builder()
                .addPathHandler("/assets/", new WebViewAssetLoader.AssetsPathHandler(this)).build();
        web.setWebViewClient(new WebViewClientCompat() {
            @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                if (!request.isForMainFrame() && "GET".equals(request.getMethod())
                        && DEVICE_IDENTITY.equals(request.getUrl().toString())) {
                    return TvDeviceIdentity.response(GoogleTvActivity.this);
                }
                if (BuildConfig.AMAZON_STORE && !request.isForMainFrame() && "GET".equals(request.getMethod())
                        && AMAZON_IAP.equals(request.getUrl().toString())) {
                    return new WebResourceResponse("application/json", "UTF-8", 200, "OK",
                            java.util.Collections.singletonMap("Cache-Control", "no-store"),
                            new ByteArrayInputStream(store.snapshot().getBytes(StandardCharsets.UTF_8)));
                }
                WebResourceResponse packaged = assets.shouldInterceptRequest(request.getUrl());
                if (packaged != null && (BuildConfig.AMAZON_STORE || !modernBridge)
                        && INDEX.equals(request.getUrl().toString())) {
                    // Older WebViews expose JavascriptInterface to every frame.
                    // Keep the bridge in the packaged document and forbid child documents.
                    java.util.Map<String, String> headers = new java.util.HashMap<>();
                    headers.put("Content-Security-Policy",
                            "frame-src 'none'; child-src 'none'; object-src 'none'; base-uri 'none'; script-src "
                                    + (BuildConfig.AMAZON_STORE ? ASSETS + "boot.js " + ASSETS + "app.js" : "'self' 'unsafe-inline'"));
                    packaged.setResponseHeaders(headers);
                }
                return packaged == null ? providers.intercept(request) : packaged;
            }
            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                return !request.isForMainFrame() || !INDEX.equals(request.getUrl().toString());
            }
            @Override public boolean shouldOverrideUrlLoading(WebView view, String url) {
                return !INDEX.equals(url);
            }
            @Override public void onPageStarted(WebView view, String url, android.graphics.Bitmap icon) {
                clientReady = false;
                tiles.closeAll();
                playback.close();
            }
            @Override public void onPageFinished(WebView view, String url) {
                clientReady = INDEX.equals(url);
            }
        });
        if (modernBridge) {
            WebViewCompat.addWebMessageListener(web, "DadoGoogleTv", java.util.Collections.singleton(ORIGIN),
                    (view, message, sourceOrigin, mainFrame, reply) -> {
                        if (mainFrame && ORIGIN.equals(sourceOrigin.toString()))
                            handleCommand(view, message.getData(), reply::postMessage);
                    });
        } else {
            web.addJavascriptInterface(new LegacyBridge(), "DadoGoogleTvNative");
        }
        web.loadUrl(INDEX);
        web.requestFocus();
    }

    private final class LegacyBridge {
        @JavascriptInterface
        public void postMessage(String raw) {
            runOnUiThread(() -> handleCommand(web, raw, message -> {
                if (web != null && INDEX.equals(web.getUrl())) {
                    web.evaluateJavascript("window.DadoGoogleTv && window.DadoGoogleTv.onmessage && "
                            + "window.DadoGoogleTv.onmessage({data:" + JSONObject.quote(message) + "})", null);
                }
            }));
        }
    }

    private void handleCommand(WebView view, String raw, Consumer<String> reply) {
        if (view == null || !INDEX.equals(view.getUrl()) || raw == null || raw.length() > 65_536) return;
        try {
            JSONObject data = new JSONObject(raw);
            String command = data.getString("command");
            switch (command) {
                case "screensaver" -> {
                    if (data.optBoolean("enabled")) getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                    else getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                }
                case "exit" -> finish();
                case "trailer" -> {
                    String id = data.optString("id");
                    if (TrailerActivity.valid(id)) {
                        trailerEvent("open");
                        startActivityForResult(new Intent(this, TrailerActivity.class).putExtra(TrailerActivity.ID, id), TRAILER);
                    }
                }
                case "amazon-buy", "amazon-restore", "amazon-fulfilled" -> store.command(command, data);
                default -> {
                    if (command.startsWith("tile")) tiles.command(command, data, reply);
                    else playback.command(command, data, reply);
                }
            }
        } catch (JSONException ignored) {
            // Accept only structured commands from the packaged interface.
        }
    }

    private void trailerEvent(String state) {
        if (web != null && INDEX.equals(web.getUrl()))
            web.evaluateJavascript("window.dispatchEvent(new CustomEvent('dado-trailer', { detail: '" + state + "' }))", null);
    }

    @Override protected void onActivityResult(int request, int result, Intent data) {
        super.onActivityResult(request, result, data);
        if (request == TRAILER) trailerEvent(result == TrailerActivity.FAILED ? "error" : "ended");
    }

    @Override public boolean dispatchKeyEvent(KeyEvent event) {
        int code = switch (event.getKeyCode()) {
            case KeyEvent.KEYCODE_PROG_RED, KeyEvent.KEYCODE_F1 -> 403;
            case KeyEvent.KEYCODE_PROG_GREEN, KeyEvent.KEYCODE_F2 -> 404;
            case KeyEvent.KEYCODE_PROG_YELLOW, KeyEvent.KEYCODE_F3 -> 405;
            case KeyEvent.KEYCODE_PROG_BLUE, KeyEvent.KEYCODE_F4 -> 406;
            case KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE -> 10252;
            case KeyEvent.KEYCODE_MEDIA_PLAY -> 415;
            case KeyEvent.KEYCODE_MEDIA_PAUSE -> 19;
            case KeyEvent.KEYCODE_MEDIA_STOP -> 413;
            case KeyEvent.KEYCODE_MEDIA_FAST_FORWARD -> 417;
            case KeyEvent.KEYCODE_MEDIA_REWIND -> 412;
            case KeyEvent.KEYCODE_CHANNEL_UP -> 427;
            case KeyEvent.KEYCODE_CHANNEL_DOWN -> 428;
            default -> 0;
        };
        boolean info = event.getKeyCode() == KeyEvent.KEYCODE_INFO;
        if (clientReady && (code != 0 || info)) {
            if (event.getAction() == KeyEvent.ACTION_DOWN)
                sendKey(info ? "Info" : "Unidentified", code, event.getRepeatCount() > 0);
            return true;
        }
        return super.dispatchKeyEvent(event);
    }

    @Override public void onBackPressed() {
        if (clientReady) sendKey("Escape", 27, false);
        else super.onBackPressed();
    }

    private void sendKey(String key, int code, boolean repeat) {
        web.evaluateJavascript("(() => { const event = new KeyboardEvent('keydown', { key: "
                + JSONObject.quote(key) + ", repeat: " + repeat + ", bubbles: true, cancelable: true });"
                + "Object.defineProperty(event, 'keyCode', { value: " + code + " });"
                + "(document.activeElement || document.body).dispatchEvent(event); })()", null);
    }

    @Override public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) immersive();
    }

    @SuppressWarnings("deprecation")
    private void immersive() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            WindowInsetsController controller = getWindow().getDecorView().getWindowInsetsController();
            if (controller != null) {
                controller.hide(WindowInsets.Type.systemBars());
                controller.setSystemBarsBehavior(WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
            }
        } else {
            getWindow().getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_FULLSCREEN
                    | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION | View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
                    | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
                    | View.SYSTEM_UI_FLAG_LAYOUT_STABLE);
        }
    }

    @Override protected void onResume() {
        super.onResume();
        if (web != null) {
            playback.foreground(true);
            tiles.foreground(true);
            web.onResume();
            store.resume();
        }
    }

    @Override protected void onPause() {
        if (web != null) {
            store.pause();
            playback.foreground(false);
            tiles.foreground(false);
            web.onPause();
        }
        super.onPause();
    }

    @Override protected void onDestroy() {
        if (web != null) {
            store.close();
            tiles.closeAll();
            playback.close();
            ((FrameLayout) web.getParent()).removeView(web);
            web.destroy();
            web = null;
        }
        super.onDestroy();
    }
}
