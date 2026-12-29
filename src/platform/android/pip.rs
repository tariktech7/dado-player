use std::ffi::{c_char, c_int, c_void};
use std::sync::atomic::{AtomicBool, AtomicI8, Ordering};
use std::sync::Mutex;

use jni::objects::{JClass, JValue};
use jni::sys::jboolean;
use jni::JNIEnv;

use super::jni_bridge::wake_ui;

type MpvProperty = unsafe extern "C" fn(*mut c_void, *const c_char, c_int, *mut c_void) -> c_int;
type VlcPause = unsafe extern "C" fn(*mut c_void, c_int);
type VlcRate = unsafe extern "C" fn(*mut c_void, f32) -> c_int;

enum Backend {
    Mpv(MpvProperty),
    Vlc { pause: VlcPause, rate: VlcRate },
}

// Only the C API handle is shared. Clear it under the same lock before the
// owner destroys the decoder, because Android can stop the window before the
// Rust UI thread has another frame in which to pause it.
struct Control {
    handle: usize,
    backend: Backend,
    speed: f32,
}

static CONTROL: Mutex<Option<Control>> = Mutex::new(None);
static ACTIVE: AtomicBool = AtomicBool::new(false);
static PAUSE: AtomicI8 = AtomicI8::new(-1);
static LAST_PARAMS: Mutex<Option<(bool, bool, i32, i32)>> = Mutex::new(None);

pub(crate) fn register_mpv(handle: *mut c_void, property: MpvProperty) {
    register(handle, Backend::Mpv(property));
}

pub(crate) fn register_vlc(handle: *mut c_void, pause: VlcPause, rate: VlcRate) {
    register(handle, Backend::Vlc { pause, rate });
}

fn register(handle: *mut c_void, backend: Backend) {
    *CONTROL.lock().unwrap() = Some(Control {
        handle: handle as usize,
        backend,
        speed: 1.0,
    });
}

pub(crate) fn unregister(handle: *mut c_void) {
    let mut control = CONTROL.lock().unwrap();
    if control
        .as_ref()
        .is_some_and(|c| c.handle == handle as usize)
    {
        *control = None;
    }
}

impl Control {
    fn set_rate(&mut self, speed: f32) {
        if self.speed == speed {
            return;
        }
        let player = self.handle as *mut c_void;
        let result = unsafe {
            match self.backend {
                Backend::Mpv(property) => {
                    let mut rate = f64::from(speed);
                    property(player, c"speed".as_ptr(), 5, (&mut rate as *mut f64).cast())
                }
                Backend::Vlc { rate, .. } => rate(player, speed),
            }
        };
        if result == 0 {
            self.speed = speed;
        }
    }

    fn pause(&self) {
        let player = self.handle as *mut c_void;
        unsafe {
            match self.backend {
                Backend::Mpv(property) => {
                    let mut flag: c_int = 1;
                    property(
                        player,
                        c"pause".as_ptr(),
                        3,
                        (&mut flag as *mut c_int).cast(),
                    );
                }
                Backend::Vlc { pause, .. } => pause(player, 1),
            }
        }
    }
}

pub(crate) fn set_rate(handle: *mut c_void, speed: f32) {
    if let Some(control) = CONTROL
        .lock()
        .unwrap()
        .as_mut()
        .filter(|c| c.handle == handle as usize)
    {
        control.set_rate(speed);
    }
}

pub(crate) fn active() -> bool {
    ACTIVE.load(Ordering::Acquire)
}

pub(crate) fn take_pause() -> Option<bool> {
    match PAUSE.swap(-1, Ordering::AcqRel) {
        0 => Some(false),
        1 => Some(true),
        _ => None,
    }
}

pub(crate) fn update_params(available: bool, paused: bool, w: i32, h: i32) {
    let params = (available, paused, w, h);
    let mut last = LAST_PARAMS.lock().unwrap();
    if *last == Some(params) {
        return;
    }
    let Some(app) = super::entry::app_handle() else {
        return;
    };
    let Some(class) = super::jni_bridge::activity_class() else {
        return;
    };
    let Ok(vm) = (unsafe { jni::JavaVM::from_raw(app.vm_as_ptr() as *mut jni::sys::JavaVM) })
    else {
        return;
    };
    let Ok(mut env) = vm.get_env() else { return };
    let result = env.call_static_method(
        class,
        "updatePipPlayback",
        "(ZZII)V",
        &[
            JValue::Bool(available.into()),
            JValue::Bool(paused.into()),
            JValue::Int(w),
            JValue::Int(h),
        ],
    );
    if result.is_ok() {
        *last = Some(params);
    } else {
        let _ = env.exception_clear();
    }
}

#[no_mangle]
pub extern "system" fn Java_com_tarik_dadoplayer_GameActivity_nativeOnPipChanged(
    _env: JNIEnv,
    _class: JClass,
    active: jboolean,
) {
    ACTIVE.store(active != 0, Ordering::Release);
    wake_ui();
}

#[no_mangle]
pub extern "system" fn Java_com_tarik_dadoplayer_GameActivity_nativeOnPipTransport(
    _env: JNIEnv,
    _class: JClass,
    paused: jboolean,
) {
    PAUSE.store((paused != 0) as i8, Ordering::Release);
    wake_ui();
}

#[no_mangle]
pub extern "system" fn Java_com_tarik_dadoplayer_GameActivity_nativeOnPlayerBackground(
    _env: JNIEnv,
    _class: JClass,
    stopped: jboolean,
) {
    crate::store::flush_progress_async();
    if let Some(control) = CONTROL.lock().unwrap().as_mut() {
        control.set_rate(1.0);
        if stopped != 0 {
            control.pause();
            PAUSE.store(1, Ordering::Release);
        }
    }
}

#[no_mangle]
pub extern "system" fn Java_com_tarik_dadoplayer_GameActivity_nativeFlushProgress(
    _env: JNIEnv,
    _class: JClass,
) {
    crate::store::flush_progress();
}
