package com.tarik.dadoplayer.tv;

import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.RectF;
import android.media.MediaMetadataRetriever;
import android.os.Build;
import android.util.Base64;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.Collections;
import java.util.concurrent.Semaphore;
import java.util.concurrent.TimeUnit;

final class EpisodeFrames {
    private static final int WIDTH = 320;
    private static final int HEIGHT = 180;
    // Canceled WebView requests can be finishing inside the platform decoder.
    private static final Semaphore DECODER = new Semaphore(1, true);

    private EpisodeFrames() {}

    static byte[] capture(URL url, String times) {
        if (times == null || times.length() > 80) return null;
        try {
            if (!DECODER.tryAcquire(2500, TimeUnit.MILLISECONDS)) return null;
        } catch (InterruptedException ignored) {
            Thread.currentThread().interrupt();
            return null;
        }
        MediaMetadataRetriever retriever = null;
        try {
            retriever = new MediaMetadataRetriever();
            retriever.setDataSource(url.toExternalForm(), Collections.emptyMap());
            String metadata = retriever.extractMetadata(MediaMetadataRetriever.METADATA_KEY_DURATION);
            long duration = metadata == null ? 0 : Long.parseLong(metadata);
            boolean tried = false;
            for (String value : times.split(",")) {
                double seconds = Double.parseDouble(value);
                if (!Double.isFinite(seconds) || seconds < 0 || seconds > 600) continue;
                long millis = Math.round(seconds * 1000);
                if (duration > 0 && millis >= duration - 200) continue;
                tried = true;
                byte[] image = frameAt(retriever, millis);
                if (image != null) return image;
            }
            return !tried && duration > 0 ? frameAt(retriever, duration / 2) : null;
        } catch (RuntimeException ignored) {
            return null;
        } finally {
            try {
                if (retriever != null) retriever.release();
            } catch (IOException | RuntimeException ignored) {
                // MediaMetadataRetriever.release() is available on older TV versions.
            } finally {
                DECODER.release();
            }
        }
    }

    private static byte[] frameAt(MediaMetadataRetriever retriever, long millis) {
        Bitmap frame = Build.VERSION.SDK_INT >= 27
                ? retriever.getScaledFrameAtTime(millis * 1000, MediaMetadataRetriever.OPTION_CLOSEST, WIDTH, HEIGHT)
                : retriever.getFrameAtTime(millis * 1000, MediaMetadataRetriever.OPTION_CLOSEST);
        if (frame == null) return null;
        Bitmap image = Bitmap.createBitmap(WIDTH, HEIGHT, Bitmap.Config.ARGB_8888);
        try {
            Canvas canvas = new Canvas(image);
            canvas.drawColor(Color.BLACK);
            float scale = Math.min((float) WIDTH / frame.getWidth(), (float) HEIGHT / frame.getHeight());
            float width = frame.getWidth() * scale;
            float height = frame.getHeight() * scale;
            RectF box = new RectF((WIDTH - width) / 2, (HEIGHT - height) / 2,
                    (WIDTH + width) / 2, (HEIGHT + height) / 2);
            canvas.drawBitmap(frame, null, box, new Paint(Paint.FILTER_BITMAP_FLAG));
            if (!hasVisibleImage(image)) return null;
            ByteArrayOutputStream bytes = new ByteArrayOutputStream();
            if (!image.compress(Bitmap.CompressFormat.JPEG, 75, bytes)) return null;
            String data = "data:image/jpeg;base64," + Base64.encodeToString(bytes.toByteArray(), Base64.NO_WRAP);
            return data.getBytes(StandardCharsets.US_ASCII);
        } finally {
            frame.recycle();
            image.recycle();
        }
    }

    /** A logo or an age rating on a black screen is no picture of the episode. */
    private static boolean hasVisibleImage(Bitmap image) {
        int lit = 0;
        int samples = 0;
        for (int y = 0; y < HEIGHT; y += 7) {
            for (int x = 0; x < WIDTH; x += 7) {
                int color = image.getPixel(x, y);
                samples++;
                if (Color.red(color) > 28 || Color.green(color) > 28 || Color.blue(color) > 28) lit++;
            }
        }
        return lit * 10 >= samples;
    }
}
