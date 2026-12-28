package com.tarik.dadoplayer.tv;

import android.content.Context;
import android.graphics.Color;
import android.graphics.Outline;
import android.media.AudioManager;
import android.net.Uri;
import android.util.Log;
import android.view.Gravity;
import android.view.TextureView;
import android.view.View;
import android.view.ViewOutlineProvider;
import android.webkit.WebView;
import android.widget.FrameLayout;
import androidx.annotation.OptIn;
import androidx.core.util.Consumer;
import androidx.media3.common.AudioAttributes;
import androidx.media3.common.C;
import androidx.media3.common.MediaItem;
import androidx.media3.common.PlaybackException;
import androidx.media3.common.Player;
import androidx.media3.common.VideoSize;
import androidx.media3.common.util.UnstableApi;
import androidx.media3.exoplayer.DefaultLoadControl;
import androidx.media3.exoplayer.ExoPlayer;
import androidx.media3.exoplayer.analytics.AnalyticsListener;
import androidx.media3.ui.AspectRatioFrameLayout;
import java.io.IOException;
import java.util.LinkedHashMap;
import java.util.Map;
import org.json.JSONException;
import org.json.JSONObject;

/** The Multiview windows. Each one is a player with the same sound decoders as Live TV. */
@OptIn(markerClass = UnstableApi.class)
final class TvTiles {
    private static final int LIMIT = 4;
    private static final int BUFFER_MS = 10_000;
    private static final int BUFFER_BYTES = 12 * 1024 * 1024;

    private final FrameLayout root;
    private final WebView web;
    private final String testVideo;
    private final Map<Long, Tile> tiles = new LinkedHashMap<>();
    // The windows share one audio focus. With one each they would silence each other.
    private final AudioManager audio;
    private final AudioManager.OnAudioFocusChangeListener focus = change -> { };
    private boolean foreground = true;

    TvTiles(FrameLayout root, WebView web, String testVideo) {
        this.root = root;
        this.web = web;
        this.testVideo = testVideo;
        audio = (AudioManager) root.getContext().getSystemService(Context.AUDIO_SERVICE);
    }

    void command(String command, JSONObject data, Consumer<String> reply) {
        // The web client can be newer than this APK, so it asks before it uses the windows.
        if ("tiles".equals(command)) {
            reply.accept("{\"event\":\"tiles\"}");
            return;
        }
        long id = data.optLong("tile");
        Tile tile = tiles.get(id);
        switch (command) {
            case "tile-open" -> {
                if (id > 0 && tile == null && tiles.size() < LIMIT) open(id, data, reply);
            }
            case "tile-rect" -> {
                if (tile != null) tile.place(data);
            }
            case "tile-audio" -> {
                if (tile != null) tile.listen(data.optBoolean("audible"));
            }
            case "tile-close" -> close(id);
            default -> { /* Only the bundled TV client sends supported commands. */ }
        }
    }

    private void open(long id, JSONObject data, Consumer<String> reply) {
        Uri uri;
        try {
            uri = TvPlayback.source(data.optString("url"), testVideo);
        } catch (IOException ignored) {
            send(reply, id, "error");
            return;
        }
        if (tiles.isEmpty()) focus(true);
        tiles.put(id, new Tile(id, uri, data, reply));
    }

    private void close(long id) {
        Tile tile = tiles.remove(id);
        if (tile == null) return;
        tile.release();
        arrange();
        if (tiles.isEmpty()) focus(false);
    }

    void closeAll() {
        for (Long id : tiles.keySet().toArray(new Long[0])) close(id);
    }

    void foreground(boolean visible) {
        foreground = visible;
        for (Tile tile : tiles.values()) tile.player.setPlayWhenReady(visible);
        if (!tiles.isEmpty()) focus(visible);
    }

    @SuppressWarnings("deprecation")
    private void focus(boolean wanted) {
        if (wanted) audio.requestAudioFocus(focus, AudioManager.STREAM_MUSIC, AudioManager.AUDIOFOCUS_GAIN);
        else audio.abandonAudioFocus(focus);
    }

    /** In the grid the windows lie over the page, in fullscreen the page with its controls lies on top. */
    private void arrange() {
        boolean fullscreen = false;
        for (Tile tile : tiles.values()) fullscreen |= tile.fullscreen;
        if (fullscreen || tiles.isEmpty()) {
            if (root.getChildAt(root.getChildCount() - 1) != web) web.bringToFront();
            return;
        }
        for (Tile tile : tiles.values())
            if (root.indexOfChild(tile.video) < root.indexOfChild(web)) tile.video.bringToFront();
    }

    private static void send(Consumer<String> reply, long id, String event) {
        try {
            reply.accept(new JSONObject().put("tile", id).put("event", event).toString());
        } catch (JSONException | IllegalStateException ignored) {
            // The WebView may have closed or reloaded the page.
        }
    }

    private final class Tile {
        private final long id;
        private final FrameLayout video;
        private final TextureView texture;
        private final ExoPlayer player;
        private boolean firstFrame;
        private boolean fullscreen;
        private boolean obscured = true;
        private boolean released;
        private float cornerRadius;

        Tile(long id, Uri uri, JSONObject data, Consumer<String> reply) {
            this.id = id;
            Context context = root.getContext();
            video = new FrameLayout(context);
            video.setBackgroundColor(Color.BLACK);
            video.setAlpha(0);
            video.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS);
            video.setOutlineProvider(new ViewOutlineProvider() {
                @Override public void getOutline(View view, Outline outline) {
                    outline.setRoundRect(0, 0, view.getWidth(), view.getHeight(), cornerRadius);
                }
            });
            video.setClipToOutline(true);
            AspectRatioFrameLayout picture = new AspectRatioFrameLayout(context);
            texture = new TextureView(context);
            picture.addView(texture, new FrameLayout.LayoutParams(-1, -1));
            video.addView(picture, new FrameLayout.LayoutParams(-1, -1, Gravity.CENTER));
            root.addView(video, 0, new FrameLayout.LayoutParams(1, 1));

            player = TvPlayback.player(context, data.optString("userAgent"), new DefaultLoadControl.Builder()
                    .setBufferDurationsMs(BUFFER_MS, BUFFER_MS + 5000, 750, 1500)
                    .setTargetBufferBytes(BUFFER_BYTES).build());
            player.setAudioAttributes(AudioAttributes.DEFAULT, false);
            player.setTrackSelectionParameters(player.getTrackSelectionParameters().buildUpon()
                    .setTrackTypeDisabled(C.TRACK_TYPE_TEXT, true).build());
            player.setVideoTextureView(texture);
            player.addListener(new Player.Listener() {
                @Override public void onPlaybackStateChanged(int state) {
                    if (released) return;
                    if (state == Player.STATE_BUFFERING) send(reply, id, "buffer");
                    else if (state == Player.STATE_ENDED) send(reply, id, "ended");
                }
                @Override public void onIsPlayingChanged(boolean playing) {
                    if (playing && !released) send(reply, id, "playing");
                }
                @Override public void onVideoSizeChanged(VideoSize size) {
                    if (size.height > 0)
                        picture.setAspectRatio(size.width * size.pixelWidthHeightRatio / size.height);
                }
                @Override public void onRenderedFirstFrame() {
                    firstFrame = true;
                    reveal();
                }
                @Override public void onPlayerError(PlaybackException error) {
                    if (!released) send(reply, id, "error");
                }
            });
            if (BuildConfig.DEBUG) player.addAnalyticsListener(new AnalyticsListener() {
                @Override public void onAudioDecoderInitialized(EventTime time, String name, long at, long took) {
                    Log.i("DadoTile", "tile=" + id + " decoder=" + name);
                }
            });
            listen(data.optBoolean("audible"));
            player.setMediaItem(MediaItem.fromUri(uri));
            player.prepare();
            player.setPlayWhenReady(foreground);
        }

        void listen(boolean audible) {
            player.setVolume(audible ? 1 : 0);
            if (BuildConfig.DEBUG) Log.i("DadoTile", "tile=" + id + " audible=" + audible);
        }

        void place(JSONObject bounds) {
            fullscreen = bounds.optBoolean("fullscreen");
            obscured = bounds.optBoolean("obscured");
            cornerRadius = TvPlayback.place(root, video, bounds);
            video.invalidateOutline();
            arrange();
            reveal();
        }

        private void reveal() {
            video.setAlpha(firstFrame && !obscured ? 1 : 0);
        }

        void release() {
            released = true;
            player.clearVideoTextureView(texture);
            player.release();
            root.removeView(video);
        }
    }
}
