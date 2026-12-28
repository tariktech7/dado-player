package com.tarik.dadoplayer.tv;

import android.content.Context;
import android.graphics.Color;
import android.graphics.Outline;
import android.net.Uri;
import android.os.Handler;
import android.os.Looper;
import android.text.TextUtils;
import android.view.Gravity;
import android.view.TextureView;
import android.view.View;
import android.view.ViewOutlineProvider;
import android.webkit.WebView;
import android.widget.FrameLayout;
import androidx.annotation.OptIn;
import androidx.media3.common.AudioAttributes;
import androidx.media3.common.C;
import androidx.media3.common.Format;
import androidx.media3.common.MediaItem;
import androidx.media3.common.PlaybackException;
import androidx.media3.common.Player;
import androidx.media3.common.TrackSelectionOverride;
import androidx.media3.common.Tracks;
import androidx.media3.common.VideoSize;
import androidx.media3.common.text.Cue;
import androidx.media3.common.text.CueGroup;
import androidx.media3.common.util.Log;
import androidx.media3.common.util.UnstableApi;
import androidx.media3.datasource.DefaultDataSource;
import androidx.media3.datasource.DefaultHttpDataSource;
import androidx.media3.exoplayer.DefaultLoadControl;
import androidx.media3.exoplayer.DefaultRenderersFactory;
import androidx.media3.exoplayer.ExoPlayer;
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory;
import androidx.media3.ui.AspectRatioFrameLayout;
import androidx.core.util.Consumer;
import java.io.IOException;
import java.util.ArrayList;
import java.util.List;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

@OptIn(markerClass = UnstableApi.class)
final class TvPlayback {
    private record Track(Tracks.Group group, int index) {}

    private final FrameLayout root;
    private final WebView web;
    private final FrameLayout video;
    private final AspectRatioFrameLayout picture;
    private final TextureView texture;
    private final List<Track> tracks = new ArrayList<>();
    private final Handler handler = new Handler(Looper.getMainLooper());
    private final String testVideo;
    private Consumer<String> reply;
    private ExoPlayer player;
    private long session;
    private boolean firstFrame;
    private boolean prepared;
    private boolean obscured;
    private boolean fullscreen;
    private boolean wantsPlay;
    private boolean foreground = true;
    private float cornerRadius;
    private JSONObject bounds;

    TvPlayback(FrameLayout root, WebView web, String testVideo) {
        this.root = root;
        this.web = web;
        this.testVideo = testVideo;
        Log.setLogLevel(Log.LOG_LEVEL_OFF);
        video = new FrameLayout(root.getContext());
        video.setBackgroundColor(Color.BLACK);
        video.setVisibility(View.INVISIBLE);
        video.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS);
        video.setOutlineProvider(new ViewOutlineProvider() {
            @Override public void getOutline(View view, Outline outline) {
                outline.setRoundRect(0, 0, view.getWidth(), view.getHeight(), cornerRadius);
            }
        });
        video.setClipToOutline(true);
        picture = new AspectRatioFrameLayout(root.getContext());
        texture = new TextureView(root.getContext());
        picture.addView(texture, new FrameLayout.LayoutParams(-1, -1));
        video.addView(picture, new FrameLayout.LayoutParams(-1, -1, Gravity.CENTER));
        root.addView(video, 0, new FrameLayout.LayoutParams(-1, -1));
        root.addOnLayoutChangeListener((view, l, t, r, b, oldL, oldT, oldR, oldB) -> position());
    }

    void command(String command, JSONObject data, Consumer<String> source) throws JSONException {
        long requested = data.optLong("session");
        if ("open".equals(command) && requested > 0) {
            close();
            session = requested;
            reply = source;
            return;
        }
        if (requested == 0 || requested != session) return;
        switch (command) {
            case "prepare" -> prepare(data);
            case "rect" -> {
                bounds = data;
                fullscreen = data.optBoolean("fullscreen");
                obscured = data.optBoolean("obscured");
                position();
            }
            case "aspect" -> picture.setResizeMode(switch (data.optString("mode")) {
                case "PLAYER_DISPLAY_MODE_FULL_SCREEN" -> AspectRatioFrameLayout.RESIZE_MODE_FILL;
                case "PLAYER_DISPLAY_MODE_AUTO_ASPECT_RATIO" -> AspectRatioFrameLayout.RESIZE_MODE_ZOOM;
                default -> AspectRatioFrameLayout.RESIZE_MODE_FIT;
            });
            case "play" -> setPlaying(true);
            case "pause" -> setPlaying(false);
            case "stop", "close" -> close();
            case "seek" -> {
                boolean seekable = player != null && player.isCurrentMediaItemSeekable();
                if (seekable) player.seekTo(Math.max(0, data.optLong("position")));
                send("seek", "ok", seekable);
            }
            case "track" -> selectTrack(data.optString("type"), data.optInt("index", -1));
            case "subtitles" -> {
                if (player != null) {
                    player.setTrackSelectionParameters(player.getTrackSelectionParameters().buildUpon()
                            .setTrackTypeDisabled(C.TRACK_TYPE_TEXT, data.optBoolean("silent"))
                            .build());
                }
            }
            default -> { /* Only the bundled TV client sends supported commands. */ }
        }
    }

    /**
     * Decodes Dolby, DTS and MP2 in the app. Many TV devices have no decoder for them or pass
     * the sound to a screen that stays silent, so the bundled decoder comes first.
     */
    static DefaultRenderersFactory audible(DefaultRenderersFactory renderers) {
        return renderers.setExtensionRendererMode(DefaultRenderersFactory.EXTENSION_RENDERER_MODE_PREFER)
                .setEnableDecoderFallback(true);
    }

    static ExoPlayer player(Context context, String userAgent, DefaultLoadControl buffer) {
        DefaultHttpDataSource.Factory http = new DefaultHttpDataSource.Factory()
                .setAllowCrossProtocolRedirects(true);
        String agent = userAgent.trim();
        if (!agent.isEmpty()) http.setUserAgent(agent);
        return new ExoPlayer.Builder(context, audible(new DefaultRenderersFactory(context)))
                .setMediaSourceFactory(new DefaultMediaSourceFactory(new DefaultDataSource.Factory(context, http)))
                .setLoadControl(buffer)
                .build();
    }

    static Uri source(String address, String testVideo) throws IOException {
        return testVideo.equals(address) ? Uri.parse("asset:///tv/test-video.mp4")
                : Uri.parse(ProviderRequests.parseHttpUrl(address).toExternalForm());
    }

    private void prepare(JSONObject data) {
        if (player != null) return;
        Uri uri;
        try {
            uri = source(data.optString("url"), testVideo);
        } catch (IOException ignored) {
            send("error", "code", "ERROR_CODE_INVALID_URL");
            return;
        }
        int seconds = Math.max(5, Math.min(45, data.optInt("bufferSeconds", 20)));
        live = data.optBoolean("live");
        int maximumBuffer = live ? Math.min(50_000, seconds * 1000 + 5000) : 50_000;
        DefaultLoadControl.Builder buffer = new DefaultLoadControl.Builder()
                .setBufferDurationsMs(seconds * 1000, maximumBuffer, 750, 1500);
        if (live) buffer.setTargetBufferBytes(24 * 1024 * 1024);
        player = player(root.getContext(), data.optString("userAgent"), buffer.build());
        player.setAudioAttributes(AudioAttributes.DEFAULT, true);
        player.setHandleAudioBecomingNoisy(true);
        player.setTrackSelectionParameters(player.getTrackSelectionParameters().buildUpon()
                .setTrackTypeDisabled(C.TRACK_TYPE_TEXT, true).build());
        player.setVideoTextureView(texture);
        player.addListener(new Player.Listener() {
            @Override public void onPlaybackStateChanged(int state) {
                if (state == Player.STATE_READY && !prepared) {
                    prepared = true;
                    send("ready", null, null);
                } else if (state == Player.STATE_BUFFERING) {
                    send("buffer", "buffer", 0);
                } else if (state == Player.STATE_ENDED) {
                    send("ended", null, null);
                }
            }
            @Override public void onIsPlayingChanged(boolean playing) {
                send(playing ? "playing" : "status", null, null);
            }
            @Override public void onVideoSizeChanged(VideoSize size) {
                if (size.height > 0) picture.setAspectRatio(size.width * size.pixelWidthHeightRatio / size.height);
            }
            @Override public void onRenderedFirstFrame() {
                firstFrame = true;
                position();
            }
            @Override public void onPlayerError(PlaybackException error) {
                send("error", "code", error.getErrorCodeName());
            }
            @Override public void onCues(CueGroup cues) {
                List<String> lines = new ArrayList<>();
                for (Cue cue : cues.cues) {
                    if (cue.text != null) lines.add(cue.text.toString());
                }
                send("subtitle", "text", TextUtils.join("\n", lines));
            }
            @Override public void onTracksChanged(Tracks value) {
                tracks.clear();
                for (Tracks.Group group : value.getGroups()) {
                    if (group.getType() != C.TRACK_TYPE_AUDIO && group.getType() != C.TRACK_TYPE_TEXT) continue;
                    for (int index = 0; index < group.length; index++) {
                        if (group.isTrackSupported(index)) tracks.add(new Track(group, index));
                    }
                }
                send("tracks", null, null);
            }
        });
        player.setMediaItem(MediaItem.fromUri(uri));
        player.prepare();
        handler.post(tick);
    }

    private boolean live;

    private final Runnable tick = new Runnable() {
        @Override public void run() {
            if (player == null) return;
            if (foreground) {
                if (player.getPlaybackState() == Player.STATE_BUFFERING)
                    send("buffer", "buffer", player.getBufferedPercentage());
                else if (!live && player.isPlaying()) send("status", null, null);
            }
            handler.postDelayed(this, live ? 1500 : 1000);
        }
    };

    private void selectTrack(String type, int index) {
        if (player == null || index < 0 || index >= tracks.size()) return;
        Track entry = tracks.get(index);
        int expected = "TEXT".equals(type) ? C.TRACK_TYPE_TEXT : C.TRACK_TYPE_AUDIO;
        if (entry.group.getType() != expected) return;
        player.setTrackSelectionParameters(player.getTrackSelectionParameters().buildUpon()
                .setTrackTypeDisabled(expected, false)
                .setOverrideForType(new TrackSelectionOverride(entry.group.getMediaTrackGroup(), entry.index))
                .build());
    }

    private void setPlaying(boolean playing) {
        wantsPlay = playing;
        if (player != null) player.setPlayWhenReady(foreground && wantsPlay);
    }

    void foreground(boolean visible) {
        foreground = visible;
        if (player != null) player.setPlayWhenReady(foreground && wantsPlay);
    }

    /** Moves a video to its place on the 1920 units wide page and returns the corner radius in pixels. */
    static float place(FrameLayout root, View video, JSONObject bounds) {
        float scale = root.getWidth() / 1920f;
        FrameLayout.LayoutParams layout = (FrameLayout.LayoutParams) video.getLayoutParams();
        int left = Math.round(bounds.optInt("x") * scale);
        int top = Math.round(bounds.optInt("y") * scale);
        int width = Math.max(1, Math.round(bounds.optInt("width") * scale));
        int height = Math.max(1, Math.round(bounds.optInt("height") * scale));
        if (layout.width != width || layout.height != height || layout.leftMargin != left || layout.topMargin != top) {
            layout.width = width;
            layout.height = height;
            layout.leftMargin = left;
            layout.topMargin = top;
            video.setLayoutParams(layout);
        }
        return Math.max(0, (float) bounds.optDouble("radius", 0)) * scale;
    }

    private void position() {
        if (bounds == null || root.getWidth() <= 0) return;
        cornerRadius = place(root, video, bounds);
        video.invalidateOutline();
        View front = fullscreen ? web : video;
        if (root.getChildAt(root.getChildCount() - 1) != front) front.bringToFront();
        // INVISIBLE would destroy the TextureView surface when opening a modal.
        // Keep it attached and render it only when the decoded image is ready.
        video.setVisibility(View.VISIBLE);
        video.setAlpha(firstFrame && !obscured ? 1 : 0);
    }

    private void send(String event, String key, Object value) {
        if (reply == null) return;
        try {
            JSONObject message = new JSONObject().put("session", session).put("event", event);
            if (key != null) message.put(key, value);
            if (player != null) {
                JSONObject snapshot = new JSONObject()
                        .put("state", player.isPlaying() ? "PLAYING" : prepared ? "READY" : "IDLE")
                        .put("time", player.getCurrentPosition())
                        .put("duration", Math.max(0, player.getDuration()))
                        .put("seekable", player.isCurrentMediaItemSeekable());
                JSONArray list = new JSONArray();
                for (int index = 0; index < tracks.size(); index++) {
                    Track track = tracks.get(index);
                    if (event.equals("status") || event.equals("buffer")) break;
                    Format format = track.group.getTrackFormat(track.index);
                    JSONObject extra = new JSONObject().put("language", format.language)
                            .put("codec", format.codecs);
                    list.put(new JSONObject().put("index", index)
                            .put("type", track.group.getType() == C.TRACK_TYPE_TEXT ? "TEXT" : "AUDIO")
                            .put("extra_info", extra.toString()));
                }
                if (!event.equals("status") && !event.equals("buffer")) snapshot.put("tracks", list);
                message.put("player", snapshot);
            }
            reply.accept(message.toString());
        } catch (JSONException | IllegalStateException ignored) {
            // The WebView may have closed or reloaded the page.
        }
    }

    void close() {
        handler.removeCallbacks(tick);
        reply = null;
        session = 0;
        if (player != null) {
            player.clearVideoTextureView(texture);
            player.release();
            player = null;
        }
        firstFrame = prepared = obscured = fullscreen = wantsPlay = false;
        bounds = null;
        tracks.clear();
        picture.setAspectRatio(0);
        picture.setResizeMode(AspectRatioFrameLayout.RESIZE_MODE_FIT);
        video.setVisibility(View.INVISIBLE);
        web.bringToFront();
    }
}
