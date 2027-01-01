package com.tarik.dadoplayer;

import android.app.Activity;
import android.graphics.Bitmap;
import android.graphics.Color;
import android.os.Bundle;
import android.view.KeyEvent;
import android.view.View;
import android.view.WindowManager;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import android.webkit.WebViewClient;

/**
 * Plays a trailer inside Dado Player. The page comes from outside, so it gets a
 * WebView of its own without any bridge to the app.
 */
public final class TrailerActivity extends Activity {
    static final String ID = "id";
    static final int FAILED = RESULT_FIRST_USER;
    private static final String PAGE = "https://dado-connect.dado-licensing.workers.dev/trailer?v=";
    /** A trailer that has not started by then will not start on this device. */
    private static final long WAIT_MS = 15_000;
    private WebView web;
    private final Runnable late = this::fail;

    static boolean valid(String id) {
        return id != null && id.matches("[\\w-]{11}");
    }

    @Override protected void onCreate(Bundle savedState) {
        super.onCreate(savedState);
        String id = getIntent().getStringExtra(ID);
        if (!valid(id)) {
            fail();
            return;
        }
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        getWindow().getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_FULLSCREEN
                | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION | View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY);
        web = new WebView(this);
        web.setBackgroundColor(Color.BLACK);
        web.getSettings().setJavaScriptEnabled(true);
        web.getSettings().setDomStorageEnabled(true);
        web.getSettings().setMediaPlaybackRequiresUserGesture(false);
        web.getSettings().setAllowFileAccess(false);
        web.getSettings().setAllowContentAccess(false);
        String page = PAGE + id;
        web.setWebViewClient(new WebViewClient() {
            // Links of the player never leave for another app or page.
            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                return request.isForMainFrame() || !"https".equals(request.getUrl().getScheme());
            }
            @Override public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                if (request.isForMainFrame()) fail();
            }
            @Override public void onReceivedHttpError(WebView view, WebResourceRequest request, WebResourceResponse response) {
                if (request.isForMainFrame()) fail();
            }
        });
        web.setWebChromeClient(new WebChromeClient() {
            @Override public void onReceivedTitle(WebView view, String title) {
                if ("dado-trailer:playing".equals(title)) view.removeCallbacks(late);
                else if ("dado-trailer:error".equals(title)) fail();
                else if ("dado-trailer:ended".equals(title)) finish();
            }
            // Without this, Android shows a grey play symbol before the first picture.
            @Override public Bitmap getDefaultVideoPoster() {
                return Bitmap.createBitmap(1, 1, Bitmap.Config.ARGB_8888);
            }
        });
        setContentView(web);
        web.postDelayed(late, WAIT_MS);
        web.loadUrl(page);
    }

    private void fail() {
        setResult(FAILED);
        finish();
    }

    @Override public boolean dispatchKeyEvent(KeyEvent event) {
        switch (event.getKeyCode()) {
            case KeyEvent.KEYCODE_DPAD_CENTER, KeyEvent.KEYCODE_ENTER, KeyEvent.KEYCODE_NUMPAD_ENTER,
                 KeyEvent.KEYCODE_SPACE, KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE -> {
                if (web != null && event.getAction() == KeyEvent.ACTION_DOWN && event.getRepeatCount() == 0)
                    web.evaluateJavascript("window.postMessage('dado-trailer:toggle','*')", null);
                return true;
            }
            case KeyEvent.KEYCODE_DPAD_UP, KeyEvent.KEYCODE_DPAD_DOWN, KeyEvent.KEYCODE_DPAD_LEFT, KeyEvent.KEYCODE_DPAD_RIGHT -> {
                return true;
            }
            default -> {
                return super.dispatchKeyEvent(event);
            }
        }
    }

    @Override public void onBackPressed() {
        finish();
    }

    @Override protected void onPause() {
        super.onPause();
        // Leaving for the home screen ends the trailer, its sound included.
        finish();
    }

    @Override protected void onDestroy() {
        if (web != null) {
            web.removeCallbacks(late);
            web.destroy();
            web = null;
        }
        super.onDestroy();
    }
}
