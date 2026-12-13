package com.tarik.dadoplayer;

import android.content.res.ColorStateList;
import android.graphics.Color;
import android.graphics.drawable.GradientDrawable;
import android.view.Gravity;
import android.view.View;
import android.widget.FrameLayout;
import android.widget.SeekBar;

import com.journeyapps.barcodescanner.CameraPreview;
import com.journeyapps.barcodescanner.CaptureActivity;
import com.journeyapps.barcodescanner.DecoratedBarcodeView;

/** Keeps ZXing's permission, decoding and result handling, adding camera zoom. */
public final class SyncQrActivity extends CaptureActivity {
    @Override
    protected DecoratedBarcodeView initializeContent() {
        DecoratedBarcodeView scanner = super.initializeContent();
        SeekBar zoom = new SeekBar(this);
        zoom.setVisibility(View.GONE);
        zoom.setContentDescription(getString(R.string.sync_camera_zoom));
        zoom.setThumbTintList(ColorStateList.valueOf(Color.WHITE));
        zoom.setProgressTintList(ColorStateList.valueOf(Color.WHITE));
        zoom.setProgressBackgroundTintList(ColorStateList.valueOf(0x99FFFFFF));
        GradientDrawable background = new GradientDrawable();
        background.setColor(0xCC111820);
        background.setCornerRadius(dp(20));
        zoom.setBackground(background);
        zoom.setPadding(dp(18), 0, dp(18), 0);
        int width = Math.min(dp(280), getResources().getDisplayMetrics().widthPixels - dp(32));
        FrameLayout.LayoutParams placement = new FrameLayout.LayoutParams(
                width, dp(48), Gravity.TOP | Gravity.CENTER_HORIZONTAL);
        placement.topMargin = dp(12);
        addContentView(zoom, placement);

        CameraPreview preview = scanner.getBarcodeView();
        preview.addStateListener(new CameraPreview.StateListener() {
            @Override public void previewStarted() {
                scanner.changeCameraParameters(parameters -> {
                    int maximum = parameters.isZoomSupported() ? parameters.getMaxZoom() : 0;
                    int current = maximum > 0 ? parameters.getZoom() : 0;
                    runOnUiThread(() -> {
                        if (isFinishing() || !preview.isPreviewActive()) return;
                        zoom.setMax(maximum);
                        zoom.setProgress(current);
                        zoom.setVisibility(maximum > 0 ? View.VISIBLE : View.GONE);
                    });
                    return parameters;
                });
            }

            @Override public void previewStopped() { zoom.setVisibility(View.GONE); }
            @Override public void previewSized() {}
            @Override public void cameraError(Exception error) {}
            @Override public void cameraClosed() {}
        });

        zoom.setOnSeekBarChangeListener(new SeekBar.OnSeekBarChangeListener() {
            @Override public void onProgressChanged(SeekBar bar, int value, boolean fromUser) {
                if (!fromUser || !preview.isPreviewActive()) return;
                scanner.changeCameraParameters(parameters -> {
                    if (parameters.isZoomSupported()) {
                        parameters.setZoom(Math.min(value, parameters.getMaxZoom()));
                    }
                    return parameters;
                });
            }

            @Override public void onStartTrackingTouch(SeekBar bar) {}
            @Override public void onStopTrackingTouch(SeekBar bar) {}
        });
        return scanner;
    }

    private int dp(int value) {
        return Math.round(value * getResources().getDisplayMetrics().density);
    }
}
