package com.tarik.dadoplayer.tv;

import android.app.Activity;
import android.content.Context;
import android.os.Bundle;
import android.util.Log;
import androidx.annotation.OptIn;
import androidx.media3.common.MediaItem;
import androidx.media3.common.PlaybackException;
import androidx.media3.common.Player;
import androidx.media3.common.audio.AudioProcessor;
import androidx.media3.common.util.UnstableApi;
import androidx.media3.exoplayer.DefaultRenderersFactory;
import androidx.media3.exoplayer.ExoPlayer;
import androidx.media3.exoplayer.analytics.AnalyticsListener;
import androidx.media3.exoplayer.audio.AudioSink;
import androidx.media3.exoplayer.audio.DefaultAudioSink;
import androidx.media3.exoplayer.audio.TeeAudioProcessor;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;

/** Debug builds only: plays one file with the renderers of the app and logs whether sound comes out. */
@OptIn(markerClass = UnstableApi.class)
public final class AudioProbeActivity extends Activity {
    private ExoPlayer player;
    private String decoder = "none";
    private volatile int peak;

    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        String url = getIntent().getStringExtra("url");
        DefaultRenderersFactory renderers = new DefaultRenderersFactory(this) {
            @Override protected AudioSink buildAudioSink(Context context, boolean floats, boolean params) {
                return new DefaultAudioSink.Builder(context).setAudioProcessors(new AudioProcessor[] {
                    new TeeAudioProcessor(new TeeAudioProcessor.AudioBufferSink() {
                        @Override public void flush(int rate, int channels, int encoding) {}
                        @Override public void handleBuffer(ByteBuffer buffer) {
                            ByteBuffer pcm = buffer.duplicate().order(ByteOrder.LITTLE_ENDIAN);
                            while (pcm.remaining() > 1) peak = Math.max(peak, Math.abs(pcm.getShort()));
                        }
                    })}).build();
            }
        };
        if (!getIntent().getBooleanExtra("platformOnly", false)) TvPlayback.audible(renderers);
        player = new ExoPlayer.Builder(this, renderers).build();
        player.addAnalyticsListener(new AnalyticsListener() {
            @Override public void onAudioDecoderInitialized(EventTime time, String name, long at, long took) {
                decoder = name;
            }
        });
        player.addListener(new Player.Listener() {
            @Override public void onPlaybackStateChanged(int value) {
                if (value == Player.STATE_ENDED) report(url, "ended");
            }
            @Override public void onPlayerError(PlaybackException error) { report(url, error.getErrorCodeName()); }
        });
        player.setMediaItem(MediaItem.fromUri(url));
        player.prepare();
        player.play();
    }

    private void report(String url, String result) {
        Log.i("DadoAudioProbe", url.substring(url.lastIndexOf('/') + 1) + " " + result
                + " decoder=" + decoder + " peak=" + peak);
        finish();
    }

    @Override protected void onDestroy() {
        player.release();
        super.onDestroy();
    }
}
