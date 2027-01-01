package com.tarik.dadoplayer;

import android.app.UiModeManager;
import android.app.PictureInPictureParams;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.res.Configuration;
import android.graphics.Rect;
import android.media.session.MediaSession;
import android.media.session.PlaybackState;
import android.os.Build;
import android.os.Bundle;
import android.text.InputType;
import android.util.Log;
import android.util.Rational;
import android.view.KeyEvent;
import android.view.InputDevice;
import android.view.MotionEvent;
import android.view.ViewConfiguration;
import android.view.View;
import android.view.WindowInsets;
import android.view.inputmethod.EditorInfo;
import android.view.inputmethod.InputMethodManager;

import androidx.activity.OnBackPressedCallback;

import androidx.core.graphics.Insets;
import androidx.core.view.WindowInsetsCompat;

import com.google.androidgamesdk.gametextinput.State;

/**
 * Dado-Player entry activity.
 *
 * <p>Subclasses the Games Activity shipped by {@code androidx.games:games-activity}
 * (package {@code com.google.androidgamesdk}). Its native glue loads the Rust
 * library named by the {@code android.app.lib_name} manifest meta-data
 * ({@code dadoplayer} -&gt; {@code libdadoplayer.so}) and calls {@code android_main}.
 *
 * <p>The superclass is referenced by its fully-qualified name on purpose: a
 * single-type {@code import} of {@code GameActivity} would collide with this
 * class's own simple name (JLS 7.5.1), and would otherwise read as a cyclic
 * inheritance.
 *
 * <p>Three things winit cannot give us are implemented here and pushed into
 * Rust through JNI (see {@code src/platform/android/jni_bridge.rs}):
 * <ul>
 *   <li>soft-keyboard text — {@code stateChanged()} of the GameTextInput
 *       listener that GameActivity already implements;</li>
 *   <li>window insets — GameActivity 2.x forces edge-to-edge, so the window
 *       never shrinks for the keyboard or the gesture bar;</li>
 *   <li>back navigation — AppCompatActivity owns the back dispatcher, so it has
 *       to ask the Rust UI whether it can pop a screen first.</li>
 * </ul>
 */
public class GameActivity extends com.google.androidgamesdk.GameActivity {

    /** Load VideoLAN's JNI entry points through the app class loader. */
    public static boolean prepareEmbeddedVlc() {
        System.loadLibrary("vlcjni");
        return org.videolan.libvlc.LibVLC.version() != null;
    }

    /**
     * Keyboard type for the field Rust currently has focused.
     *
     * <p>{@code GameActivity} builds its {@code gametextinput.Settings} once, in
     * the {@code InputEnabledSurfaceView} constructor, by calling
     * {@link #getImeEditorInfo()}. It keeps a <em>reference</em> to that
     * {@code EditorInfo}, so mutating it later through
     * {@code setImeEditorInfoFields()} is picked up by the next
     * {@code onCreateInputConnection()}. That is the only hook available: the
     * surface view's own {@code onCreateInputConnection()} is package-private
     * in {@code com.google.androidgamesdk}.
     *
     * <p>The default must not be 0. The surface view derives
     * {@code Settings.forwardKeyEvents} from {@code inputType != 0}: with 0 it
     * forwards raw key events to winit <em>in addition to</em> the
     * {@code stateChanged()} text stream, which double-types every character.
     */
    // Plain text, no auto-capitalisation: before Rust pushes the focused
    // field's type this is the EditorInfo the IME sees, and a stray
    // CAP_SENTENCES here would uppercase the first letter of a username.
    private static int sImeType = InputType.TYPE_CLASS_TEXT;

    /** IME_ACTION_DONE | IME_FLAG_NO_EXTRACT_UI | IME_FLAG_NO_FULLSCREEN. */
    private static final int IME_OPTIONS =
            EditorInfo.IME_ACTION_DONE
                    | EditorInfo.IME_FLAG_NO_EXTRACT_UI
                    | EditorInfo.IME_FLAG_NO_FULLSCREEN;

    private static volatile GameActivity sSelf;
    private StoreBilling storeBilling;
    private static native void nativeStoreState(int state, String price, String token);
    private static native void nativeSyncQr(String result);
    private static native void nativeTrailerFailed();
    private static native void nativeOnHasTouchscreen(boolean hasTouch);
    private static final int SYNC_QR_REQUEST = 17488;
    private static final int TRAILER_REQUEST = 7317;

    public static boolean scanSyncQr() {
        GameActivity activity = sSelf;
        if (activity == null || !activity.getPackageManager().hasSystemFeature(
                android.content.pm.PackageManager.FEATURE_CAMERA_ANY)) return false;
        activity.runOnUiThread(() -> {
            com.journeyapps.barcodescanner.ScanOptions options = new com.journeyapps.barcodescanner.ScanOptions();
            options.setDesiredBarcodeFormats(com.journeyapps.barcodescanner.ScanOptions.QR_CODE);
            options.setPrompt("Dado-Kopplungscode scannen");
            options.setBeepEnabled(false);
            options.setOrientationLocked(false);
            options.setCaptureActivity(SyncQrActivity.class);
            try {
                activity.startActivityForResult(options.createScanIntent(activity), SYNC_QR_REQUEST);
            } catch (RuntimeException error) {
                nativeSyncQr("");
            }
        });
        return true;
    }

    void storeState(int state, String price, String token) {
        nativeStoreState(state, price, token);
    }

    public static void storeAction(int action) {
        GameActivity activity = sSelf;
        if (activity != null) activity.runOnUiThread(() -> {
            StoreBilling billing = activity.storeBilling;
            if (billing == null) return;
            if (action == 1) billing.buy();
            else billing.recover();
        });
    }
    private volatile float playerBrightness = -1;

    public static float playerBrightness(float requested) {
        GameActivity activity = sSelf;
        if (activity == null) return 0.5f;
        if (requested < 0) {
            if (activity.playerBrightness >= 0) return activity.playerBrightness;
            return android.provider.Settings.System.getInt(activity.getContentResolver(),
                    android.provider.Settings.System.SCREEN_BRIGHTNESS, 128) / 255f;
        }
        float level = Math.max(0, Math.min(1, requested));
        activity.playerBrightness = level;
        activity.runOnUiThread(() -> {
            android.view.Window window = activity.getWindow();
            android.view.WindowManager.LayoutParams attributes = window.getAttributes();
            attributes.screenBrightness = level;
            window.setAttributes(attributes);
        });
        return level;
    }

    public static boolean openUrl(String url) {
        GameActivity activity = sSelf;
        if (activity == null || url == null) return false;
        if (!(url.startsWith("https://") || url.startsWith("http://"))) return false;
        Intent intent = new Intent(Intent.ACTION_VIEW, android.net.Uri.parse(url));
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        activity.runOnUiThread(() -> {
            try {
                activity.startActivity(intent);
            } catch (RuntimeException error) {
                Log.w(TAG, "openUrl failed", error);
            }
        });
        return true;
    }

    /** Plays a trailer inside the app. The answer comes through onActivityResult. */
    public static boolean openTrailer(String id) {
        GameActivity activity = sSelf;
        if (activity == null || !TrailerActivity.valid(id)) return false;
        activity.runOnUiThread(() -> {
            try {
                activity.startActivityForResult(new Intent(activity, TrailerActivity.class)
                        .putExtra(TrailerActivity.ID, id), TRAILER_REQUEST);
            } catch (RuntimeException error) {
                nativeTrailerFailed();
            }
        });
        return true;
    }

    public static boolean copyDeviceAddress(String address) {
        GameActivity activity = sSelf;
        if (activity == null) return false;
        android.content.ClipboardManager clipboard =
                activity.getSystemService(android.content.ClipboardManager.class);
        if (clipboard == null) return false;
        activity.runOnUiThread(() -> clipboard.setPrimaryClip(
                android.content.ClipData.newPlainText("Dado Player", address)));
        return true;
    }

    public static int mobileUpdate(int action) {
        GameActivity activity = sSelf;
        if (activity == null) return 0;
        activity.runOnUiThread(() -> {
            if (action == 2) PlayerUpdate.chooseExportLocation(activity);
            else PlayerUpdate.install(activity, action != 3);
        });
        return 1;
    }

    @Override protected void onActivityResult(int request, int result, Intent data) {
        super.onActivityResult(request, result, data);
        if (request == SYNC_QR_REQUEST) {
            if (result == RESULT_OK && data != null) {
                String code = data.getStringExtra("SCAN_RESULT");
                if (code != null) nativeSyncQr(code);
            }
            return;
        }
        if (request == TRAILER_REQUEST) {
            if (result == TrailerActivity.FAILED) nativeTrailerFailed();
            return;
        }
        if (request == PlayerUpdate.PERMISSION_REQUEST) {
            PlayerUpdate.installPermissionReturned(this);
        }
        if (request == PlayerUpdate.EXPORT_REQUEST && result == RESULT_OK && data != null
                && data.getData() != null) {
            PlayerUpdate.exportPrevious(this, data.getData());
        }
    }

    public static String mobileUpdateStatus() {
        return PlayerUpdate.status;
    }

    /**
     * Diagnostic tag for the back key. Back is dead on this app on the emulator
     * and this log is how the cause gets decided: whether the key reaches
     * {@link #dispatchKeyEvent} at all, or only the {@code OnBackInvoked}
     * dispatcher. Remove the logs once the path is settled.
     */
    private static final String TAG = "DadoBack";

    // ---- natives implemented in libdadoplayer.so ----
    private static native void nativeOnImeText(
            String text, int selStart, int selEnd, int compStart, int compEnd, boolean dismissed);

    private static native void nativeOnInsets(
            int sysTop, int sysBottom, int sysLeft, int sysRight,
            int cutTop, int cutBottom, int cutLeft, int cutRight,
            int gestTop, int gestBottom, int gestLeft, int gestRight,
            int imeBottom);

    private static native boolean nativeCanGoBack();

    private static native void nativeRequestBack();

    /** Forward a TV remote / D-pad key (and its action) to the Rust key queue. */
    private static native void nativeOnKey(int keyCode, int action);
    private static native boolean nativeWantsDigits();
    private static native void nativePointer(float x, float y, int buttons, float wheelX, float wheelY);
    private boolean heldOk;

    // GameActivity/winit converts mouse presses to touches and drops hover and scroll.
    // Intercept only mouse sources, once, before the SurfaceView does that conversion.
    private boolean mouse(MotionEvent e) {
        if (!e.isFromSource(InputDevice.SOURCE_MOUSE)) return false;
        int action = e.getActionMasked();
        int buttons = e.getButtonState();
        if (action == MotionEvent.ACTION_DOWN && buttons == 0) buttons = MotionEvent.BUTTON_PRIMARY;
        if (action == MotionEvent.ACTION_UP) buttons = 0;
        if (action == MotionEvent.ACTION_CANCEL || action == MotionEvent.ACTION_HOVER_EXIT) buttons = -1;
        boolean wheel = action == MotionEvent.ACTION_SCROLL;
        float y = wheel ? e.getAxisValue(MotionEvent.AXIS_VSCROLL) : 0;
        float x = wheel ? e.getAxisValue(MotionEvent.AXIS_HSCROLL) : 0;
        boolean shift = (e.getMetaState() & KeyEvent.META_SHIFT_ON) != 0;
        nativePointer(e.getX(), e.getY(), buttons, shift ? x + y : x, shift ? 0 : y);
        return true;
    }

    @Override public boolean dispatchTouchEvent(MotionEvent event) {
        return mouse(event) || super.dispatchTouchEvent(event);
    }

    @Override public boolean dispatchGenericMotionEvent(MotionEvent event) {
        return mouse(event) || super.dispatchGenericMotionEvent(event);
    }

    /**
     * The one thing Rust cannot discover for itself: where it is allowed to
     * write. {@code directories} cannot resolve a config dir on Android
     * ({@code dirs-sys} hard-codes a {@code None} home-directory fallback
     * there), so the app used to fall back to {@code "."} - and an app
     * process's working directory is {@code "/"}, which is not writable. Every
     * save then failed and every failure was swallowed.
     */
    private static native void nativeOnStorage(String filesDir, String androidId);

    /**
     * Whether the device reports {@code UI_MODE_TYPE_TELEVISION}. Rust has no
     * Context and therefore cannot ask UiModeManager itself. The result only
     * feeds {@code Settings.tv_mode = Auto}; the user can still force either
     * layout from the settings screen (also useful on TV boxes that forget to
     * declare {@code android.software.leanback}).
     */
    private static native void nativeOnTvDevice(boolean isTv, boolean isPlayStore);
    private static native void nativeOnPipChanged(boolean active);
    private static native void nativeOnPipTransport(boolean paused);
    private static native void nativeOnPlayerBackground(boolean stopped);
    private static native void nativeFlushProgress();

    private volatile boolean pipSupported;
    private boolean pipPlaying;
    private PictureInPictureParams pipParams;
    private MediaSession pipSession;

    public static void updatePipPlayback(boolean available, boolean paused, int width, int height) {
        GameActivity activity = sSelf;
        if (activity != null && activity.pipSupported) {
            activity.runOnUiThread(() -> activity.applyPipPlayback(available, paused, width, height));
        }
    }

    @android.annotation.TargetApi(26)
    private void applyPipPlayback(boolean available, boolean paused, int width, int height) {
        if (isFinishing() || isDestroyed()) return;
        pipPlaying = available && !paused;
        PictureInPictureParams.Builder params = new PictureInPictureParams.Builder();
        if (available) {
            float ratio = height > 0 && width > 0 ? (float) width / height : 16f / 9f;
            params.setAspectRatio(new Rational(Math.round(Math.max(0.45f, Math.min(2.35f, ratio)) * 1000), 1000));
            Rect videoRect = new Rect();
            if (mSurfaceView != null && mSurfaceView.getGlobalVisibleRect(videoRect)) {
                params.setSourceRectHint(videoRect);
            }
        }
        if (Build.VERSION.SDK_INT >= 31) {
            params.setAutoEnterEnabled(pipPlaying);
        }
        pipParams = params.build();
        setPictureInPictureParams(pipParams);

        if (!available) {
            if (pipSession != null) {
                pipSession.release();
                pipSession = null;
            }
            return;
        }
        if (pipSession == null) {
            pipSession = new MediaSession(this, "Dado Player");
            pipSession.setCallback(new MediaSession.Callback() {
                @Override public void onPlay() { nativeOnPipTransport(false); }
                @Override public void onPause() { nativeOnPipTransport(true); }
                @Override public void onStop() { nativeOnPipTransport(true); }
            });
        }
        pipSession.setPlaybackState(new PlaybackState.Builder()
                .setActions(PlaybackState.ACTION_PLAY | PlaybackState.ACTION_PAUSE | PlaybackState.ACTION_PLAY_PAUSE)
                .setState(paused ? PlaybackState.STATE_PAUSED : PlaybackState.STATE_PLAYING,
                        PlaybackState.PLAYBACK_POSITION_UNKNOWN, paused ? 0f : 1f)
                .build());
        pipSession.setActive(true);
    }

    @Override protected void onUserLeaveHint() {
        super.onUserLeaveHint();
        if (Build.VERSION.SDK_INT >= 26 && Build.VERSION.SDK_INT < 31
                && pipPlaying && pipParams != null && !isInPictureInPictureMode()) {
            enterPictureInPictureMode(pipParams);
        }
    }

    @Override public void onPictureInPictureModeChanged(boolean active, Configuration configuration) {
        super.onPictureInPictureModeChanged(active, configuration);
        nativeOnPipChanged(active);
    }

    /**
     * Called from Rust ({@code jni_bridge::set_input_type}) when a text field
     * gains focus. Static so Rust never has to hold a reference to the activity.
     */
    public static void setImeFields(int inputType) {
        sImeType = inputType;
        GameActivity self = sSelf;
        if (self != null) {
            self.setImeEditorInfoFields(inputType, 0, IME_OPTIONS);
        }
    }

    /**
     * Give the focused field a fresh IME session.
     *
     * <p>Called from Rust ({@code jni_bridge::seed}) whenever a TextEdit gains
     * focus. This is NOT cosmetic. GameTextInput keeps one
     * {@code InputConnection} with one {@code Editable} for the whole activity,
     * while egui has a separate String per field. Switching fields without
     * telling the IME leaves Gboard holding the PREVIOUS field's text: the next
     * keystroke appends to that stale buffer and {@code stateChanged} reports
     * e.g. {@code "probeprobe"} for a password the user typed as
     * {@code "probe"}. Worse, the suggestion strip keeps the old word, so a
     * "fix" that only re-bases Rust's diff would still show the wrong text.
     *
     * <p>{@code setTextInputState} clears and refills the connection's
     * {@code Editable}; {@code InputMethodManager.restartInput} then forces the
     * keyboard to drop its own composing buffer and re-query the connection.
     * It also makes the CURRENT {@code EditorInfo.inputType} take effect, which
     * otherwise is only read when a connection is first created — so the
     * password/URL keyboard now actually matches the focused field.
     *
     * <p>Everything runs on the UI thread: the JNI call arrives on
     * {@code android_main}, and GameTextInput's C++ glue uses a JNIEnv bound to
     * the UI thread. The whole sequence runs in ONE runnable so the state is
     * guaranteed to be in place before the restart.
     */
    public static void seedIme(String text) {
        final GameActivity self = sSelf;
        if (self == null) {
            return;
        }
        final String value = text == null ? "" : text;
        self.runOnUiThread(new Runnable() {
            @Override
            public void run() {
                self.restartTextInput(value);
            }
        });
    }

    private void restartTextInput(String text) {
        if (isFinishing() || isDestroyed()) {
            return;
        }
        // Stamp the keyboard type first: restartInput is what makes the new
        // EditorInfo visible to the IME.
        setImeEditorInfoFields(sImeType, 0, IME_OPTIONS);
        // codePointCount matches Rust's `chars().count()`, not UTF-16 units.
        int len = text.codePointCount(0, text.length());
        setTextInputState(new State(text, len, len, -1, -1));
        View target = mSurfaceView;
        if (target != null) {
            InputMethodManager imm =
                    (InputMethodManager) getSystemService(Context.INPUT_METHOD_SERVICE);
            if (imm != null) {
                imm.restartInput(target);
            }
        }
    }

    private android.hardware.display.DisplayManager refreshManager;
    private final android.hardware.display.DisplayManager.DisplayListener refreshListener =
            new android.hardware.display.DisplayManager.DisplayListener() {
        public void onDisplayAdded(int id) { requestNativeRefreshRate(); }
        public void onDisplayRemoved(int id) { requestNativeRefreshRate(); }
        public void onDisplayChanged(int id) { requestNativeRefreshRate(); }
    };

    private void requestNativeRefreshRate() {
        android.view.Display display = getWindowManager().getDefaultDisplay();
        if (display == null) return;
        android.view.Display.Mode current = display.getMode();
        float rate = current.getRefreshRate();
        for (android.view.Display.Mode mode : display.getSupportedModes()) {
            if (mode.getPhysicalWidth() == current.getPhysicalWidth()
                    && mode.getPhysicalHeight() == current.getPhysicalHeight()) {
                rate = Math.max(rate, mode.getRefreshRate());
            }
        }
        android.view.WindowManager.LayoutParams params = getWindow().getAttributes();
        // Hint only: preserve resolution, HDR, and the OS's thermal/power policy.
        if (Math.abs(params.preferredRefreshRate - rate) > 0.5f) {
            params.preferredRefreshRate = rate;
            getWindow().setAttributes(params);
        }
    }
    @Override protected void onResume() {
        super.onResume();
        refreshManager = (android.hardware.display.DisplayManager)getSystemService(Context.DISPLAY_SERVICE);
        if (refreshManager != null) refreshManager.registerDisplayListener(refreshListener, new android.os.Handler(android.os.Looper.getMainLooper()));
        requestNativeRefreshRate();
        if (storeBilling != null) storeBilling.refresh();
    }
    @Override protected void onPause() {
        nativeOnPlayerBackground(false);
        if (refreshManager != null) refreshManager.unregisterDisplayListener(refreshListener);
        super.onPause();
    }

    @Override protected void onStop() {
        nativeOnPlayerBackground(true);
        super.onStop();
    }

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        sSelf = this;
        super.onCreate(savedInstanceState);
        // Pushed before any Rust code can run: `android_main` starts from this
        // activity, and nothing in Rust touches `store` until it does.
        nativeOnStorage(getFilesDir().getAbsolutePath(),
                android.provider.Settings.Secure.getString(getContentResolver(),
                        android.provider.Settings.Secure.ANDROID_ID));
        UiModeManager ui = (UiModeManager) getSystemService(Context.UI_MODE_SERVICE);
        boolean isTv = ui != null && ui.getCurrentModeType() == Configuration.UI_MODE_TYPE_TELEVISION;
        boolean hasTouch = getPackageManager().hasSystemFeature(PackageManager.FEATURE_TOUCHSCREEN);
        nativeOnTvDevice(isTv, BuildConfig.PLAY_STORE);
        nativeOnHasTouchscreen(hasTouch);
        // Google Play requires its own billing on televisions and projectors as well.
        storeBilling = new StoreBilling(this);
        pipSupported = !isTv && hasTouch && Build.VERSION.SDK_INT >= 26
                && getPackageManager().hasSystemFeature(PackageManager.FEATURE_PICTURE_IN_PICTURE);
        installBackCallback();
    }

    public String[] screenshotDemoArguments() {
        if (!BuildConfig.DEBUG) return null;
        Intent launch = getIntent();
        String screen = launch.getStringExtra("screenshotDemo");
        if (screen == null || !screen.matches("[a-z-]+")) return null;
        return new String[] {
                screen, launch.getStringExtra("screenshotSettings"),
                launch.getStringExtra("screenshotDropdown")
        };
    }

    /**
     * Registers the back handler with the androidx dispatcher, which is the path
     * that does not depend on key dispatch at all.
     *
     * <p>With {@code android:enableOnBackInvokedCallback="true"} in the manifest,
     * the system delivers back — button or gesture — to the window's
     * {@code OnBackInvokedDispatcher}, and androidx.activity bridges that to this
     * dispatcher on API 33+. That matters here because a
     * {@code GameActivity.InputEnabledSurfaceView} owns its own input channel:
     * if it consumes the key, no amount of {@code dispatchKeyEvent} work in the
     * activity can see it, but the system back callback still arrives.
     *
     * <p>The callback stays enabled. When the UI has nothing to pop, back means
     * "leave the app". Keep the native root activity in its background task:
     * winit's process-wide event loop cannot be recreated after finish().
     */
    private void installBackCallback() {
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                Log.i(TAG, "handleOnBackPressed canGoBack=" + nativeCanGoBack());
                if (nativeCanGoBack()) {
                    nativeRequestBack();
                } else {
                    moveTaskToBack(true);
                }
            }
        });
    }

    @Override
    public boolean onKeyDown(int keyCode, KeyEvent event) {
        if (keyCode == KeyEvent.KEYCODE_BACK) {
            Log.i(TAG, "onKeyDown BACK");
        }
        return super.onKeyDown(keyCode, event);
    }

    @Override
    protected void onDestroy() {
        if (storeBilling != null) storeBilling.close();
        if (pipSession != null) {
            pipSession.release();
            pipSession = null;
        }
        if (sSelf == this) {
            sSelf = null;
        }
        // winit neither ends its event loop on destroy nor builds a second one, so super
        // would wait forever and the next start would hang in this process. Start fresh.
        // onPause/onStop already requested an asynchronous save. Give the
        // last in-flight write a bounded grace period before killing Rust.
        Thread flush = new Thread(GameActivity::nativeFlushProgress, "dado-progress");
        try {
            flush.start();
            flush.join(300);
        } catch (InterruptedException interrupted) {
            Thread.currentThread().interrupt();
        } finally {
            android.os.Process.killProcess(android.os.Process.myPid());
        }
        super.onDestroy();
    }

    /**
     * Stamps the current keyboard type before {@code super} hands the object to
     * the input connection. Without this the very first {@code EditorInfo} would
     * carry {@code inputType == 0} and enable raw key forwarding.
     */
    @Override
    public EditorInfo getImeEditorInfo() {
        EditorInfo info = super.getImeEditorInfo();
        if (info != null) {
            info.inputType = sImeType;
            info.imeOptions = IME_OPTIONS;
        }
        return info;
    }

    /** Called by the GameTextInput glue on every IME change (including composing text). */
    @Override
    public void stateChanged(State state, boolean dismissed) {
        super.stateChanged(state, dismissed);
        if (state == null) {
            nativeOnImeText("", 0, 0, -1, -1, true);
            return;
        }
        nativeOnImeText(
                state.text == null ? "" : state.text,
                state.selectionStart,
                state.selectionEnd,
                state.composingRegionStart,
                state.composingRegionEnd,
                dismissed);
    }

    /** Push status-bar / cutout / gesture / keyboard insets to Rust. */
    @Override
    public WindowInsetsCompat onApplyWindowInsets(View view, WindowInsetsCompat insets) {
        // Read the *incoming* insets, not the return value of super: the
        // GameActivity implementation applies/consumes them, so the returned
        // object reports zeros for the bars it already handled and the UI would
        // pad itself by nothing.
        WindowInsetsCompat out = super.onApplyWindowInsets(view, insets);
        WindowInsetsCompat src = insets != null ? insets : out;
        if (src != null) {
            Insets sys = src.getInsets(WindowInsetsCompat.Type.systemBars());
            Insets nav = src.getInsets(WindowInsetsCompat.Type.navigationBars());
            Insets cut = src.getInsets(WindowInsetsCompat.Type.displayCutout());
            Insets gest = src.getInsets(WindowInsetsCompat.Type.systemGestures());
            Insets ime = src.getInsets(WindowInsetsCompat.Type.ime());
            android.util.Log.d("DadoInsets", "sys=" + sys.top + "," + sys.bottom
                    + " nav=" + nav.top + "," + nav.bottom
                    + " gest=" + gest.top + "," + gest.bottom
                    + " cut=" + cut.top + "," + cut.bottom
                    + " ime=" + ime.bottom);
            // Left/right on a separate line: the side inset is what decides the
            // page margin, and a single line got unreadable past ~4 types.
            android.util.Log.d("DadoInsets", "L/R sys=" + sys.left + "," + sys.right
                    + " cut=" + cut.left + "," + cut.right
                    + " gest=" + gest.left + "," + gest.right
                    + " nav=" + nav.left + "," + nav.right);
            nativeOnInsets(
                    Math.max(sys.top, cut.top),
                    Math.max(Math.max(sys.bottom, nav.bottom), Math.max(gest.bottom, cut.bottom)),
                    Math.max(sys.left, cut.left),
                    Math.max(sys.right, cut.right),
                    cut.top, cut.bottom, cut.left, cut.right,
                    gest.top, gest.bottom, gest.left, gest.right,
                    ime.bottom);
        }
        return out;
    }

    /**
     * BACK is dispatched here, because it never reaches {@link #onBackPressed()}.
     *
     * `GameActivity` overrides `onKeyDown`/`onKeyUp` to ask its native key
     * handler first and to skip `super` when that reports the key as consumed.
     * The key reaches `onBackPressed()` through `Activity.onKeyUp`, so when the
     * native handler takes it, `onBackPressed()` is never called at all and back
     * silently does nothing — on every screen, including the profile-delete
     * confirm, where back has to cancel the dialog instead of closing the
     * activity underneath it.
     *
     * Evidence: `javap -c` on `com.google.androidgamesdk.GameActivity` from
     * games-activity 2.0.2 shows `onKeyDownNative(handle, event)` followed by
     * `ifne 14` — return true — before `super.onKeyDown`, and the identical
     * shape in `onKeyUp`.
     *
     * STATUS: this override is in place but **did not fix it**. On the emulator,
     * back still changed nothing (three byte-identical captures) and the
     * override is verified present in the shipped dex, so the key does not reach
     * the Activity at all — most likely because
     * {@code GameActivity.InputEnabledSurfaceView} owns its own input channel.
     * The fix under test is {@link #installBackCallback}, which does not go
     * through key dispatch. The {@code DadoBack} log line here is what decides
     * whether this method ever runs.
     *
     * ACTION_DOWN is consumed without doing anything so it cannot leak into the
     * native handler; the action runs on ACTION_UP, which is what a press means.
     * The IME gets BACK first while it is up (it is a separate window), so this
     * does not steal the "close the keyboard" behaviour.
     */
    /**
     * Is the soft keyboard currently owning the screen?
     *
     * <p>Queried at dispatch time rather than cached from
     * {@link #onApplyWindowInsets}: a cached flag goes stale when the IME is
     * hidden without an inset pass, and then every remote key would be
     * swallowed forever.
     */
    private boolean imeVisible() {
        View decor = getWindow().getDecorView();
        WindowInsets wi = decor.getRootWindowInsets();
        return wi != null
                && WindowInsetsCompat.toWindowInsetsCompat(wi, decor)
                        .isVisible(WindowInsetsCompat.Type.ime());
    }

    @Override
    public boolean dispatchKeyEvent(KeyEvent event) {
        if (event.getKeyCode() == KeyEvent.KEYCODE_BACK && event.isFromSource(InputDevice.SOURCE_MOUSE))
            return true;
        /**
         * While the IME is up, EVERY key belongs to the keyboard: D-pad moves
         * between its keys, ENTER/DPAD_CENTER commits or fires IME_ACTION_DONE,
         * BACK dismisses it. Consuming them here (and forwarding them to the
         * Rust focus engine) used to mean two things on the login screen:
         * <ul>
         *   <li>a TV remote could not type a URL or password at all;</li>
         *   <li>ENTER activated the first registered control, which with the
         *       keyboard up is "Anmelden", so a half-filled form was submitted
         *       on every Done press.</li>
         * </ul>
         * Rust has a second, independent guard (platform::text_focus()) for
         * hardware keyboards that produce keys without showing an IME window.
         */
        if (imeVisible()) {
            return super.dispatchKeyEvent(event);
        }
        int code = event.getKeyCode();
        if (((code >= KeyEvent.KEYCODE_0 && code <= KeyEvent.KEYCODE_9) ||
             (code >= KeyEvent.KEYCODE_NUMPAD_0 && code <= KeyEvent.KEYCODE_NUMPAD_9))
                && nativeWantsDigits()) {
            if (event.getRepeatCount() == 0) nativeOnKey(code, event.getAction());
            return true;
        }
        /**
         * TV remote / D-pad / media keys are consumed here and forwarded to the
         * Rust focus engine through JNI. BOTH ACTION_DOWN and ACTION_UP are
         * consumed (return true) so GameActivity's own onKeyDownNative handler
         * and the InputEnabledSurfaceView cannot double-process them and move
         * the focus twice per press. BACK is deliberately excluded (handled
         * below via the back dispatcher) and every other key — especially
         * printable text — falls through to super so the IME keeps working.
         *
         * Every keycode listed here MUST have a matching arm in
         * Java_com_tarik_dadoplayer_GameActivity_nativeOnKey in jni_bridge.rs.
         */
        switch (event.getKeyCode()) {
            case KeyEvent.KEYCODE_PROG_RED:
            case KeyEvent.KEYCODE_PROG_GREEN:
            case KeyEvent.KEYCODE_PROG_YELLOW:
            case KeyEvent.KEYCODE_PROG_BLUE:
            case KeyEvent.KEYCODE_MENU:
            case KeyEvent.KEYCODE_MEDIA_STOP:
            case KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE:
            case KeyEvent.KEYCODE_MEDIA_PLAY:
            case KeyEvent.KEYCODE_MEDIA_PAUSE:
                if (event.getRepeatCount() == 0) {
                    nativeOnKey(event.getKeyCode(), event.getAction());
                }
                return true;
            case KeyEvent.KEYCODE_DPAD_CENTER:
            case KeyEvent.KEYCODE_ENTER:
            case KeyEvent.KEYCODE_NUMPAD_ENTER:
                if (event.getAction() == KeyEvent.ACTION_DOWN && event.getRepeatCount() == 0)
                    heldOk = false;
                if (!event.isCanceled() && !heldOk) {
                    if (event.getEventTime() - event.getDownTime() >= ViewConfiguration.getLongPressTimeout()) {
                        heldOk = true;
                        nativeOnKey(KeyEvent.KEYCODE_MENU, KeyEvent.ACTION_DOWN);
                    } else if (event.getAction() == KeyEvent.ACTION_UP) {
                        nativeOnKey(event.getKeyCode(), KeyEvent.ACTION_DOWN);
                    }
                }
                return true;
            case KeyEvent.KEYCODE_DPAD_UP:
            case KeyEvent.KEYCODE_DPAD_DOWN:
            case KeyEvent.KEYCODE_DPAD_LEFT:
            case KeyEvent.KEYCODE_DPAD_RIGHT:
            case KeyEvent.KEYCODE_CHANNEL_UP:
            case KeyEvent.KEYCODE_CHANNEL_DOWN:
            case KeyEvent.KEYCODE_MEDIA_NEXT:
            case KeyEvent.KEYCODE_MEDIA_PREVIOUS:
            case KeyEvent.KEYCODE_MEDIA_REWIND:
            case KeyEvent.KEYCODE_MEDIA_FAST_FORWARD:
                nativeOnKey(event.getKeyCode(), event.getAction());
                return true;
            default:
                break;
        }
        if (event.getKeyCode() == KeyEvent.KEYCODE_BACK) {
            Log.i(TAG, "dispatchKeyEvent BACK action=" + event.getAction());
            if (event.getAction() == KeyEvent.ACTION_UP && !event.isCanceled()) {
                onBackPressed();
            }
            return true;
        }
        return super.dispatchKeyEvent(event);
    }

    @Override
    public void onBackPressed() {
        Log.i(TAG, "onBackPressed canGoBack=" + nativeCanGoBack());
        if (nativeCanGoBack()) {
            nativeRequestBack();
        } else {
            moveTaskToBack(true);
        }
    }
}
