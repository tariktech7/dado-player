use std::path::PathBuf;
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, Instant};

use egui::{Context, Ui};
use jni::objects::{JClass, JString, JValue};
use jni::{JNIEnv, JavaVM};

use super::jni_bridge::{activity_class, android_id, java_vm, wake_ui};
use crate::licensing::{play_store_identity, play_store_url, verify_play_store_lease};

#[derive(Default)]
struct Purchase {
    enabled: bool,
    ready: bool,
    price: String,
    message: i32,
    token: Option<String>,
    checked: Option<Instant>,
    revalidate: Option<Instant>,
    serial: u64,
    busy: bool,
    expires: i64,
    loaded: bool,
}

fn purchase() -> &'static Mutex<Purchase> {
    static STATE: OnceLock<Mutex<Purchase>> = OnceLock::new();
    STATE.get_or_init(|| Mutex::new(Purchase::default()))
}

pub fn enabled() -> bool {
    purchase().lock().unwrap().enabled
}

fn cache() -> PathBuf {
    crate::store::license_path().with_file_name("play-store-license")
}

pub fn entitled(now: i64) -> bool {
    let mut store = purchase().lock().unwrap();
    if !store.enabled {
        return false;
    }
    if !store.loaded {
        if let Some(id) = android_id() {
            store.loaded = true;
            if let Ok(license) = std::fs::read_to_string(cache()) {
                store.expires =
                    verify_play_store_lease(&license, &play_store_identity(id)).unwrap_or(0);
            }
        }
    }
    store.expires > now
}

fn call_host(action: i32) {
    let (Some(vm), Some(class)) = (java_vm(), activity_class()) else {
        return;
    };
    let Ok(vm) = (unsafe { JavaVM::from_raw(vm.cast()) }) else {
        return;
    };
    let Ok(mut env) = vm.attach_current_thread() else {
        return;
    };
    if env
        .call_static_method(class, "storeAction", "(I)V", &[JValue::Int(action)])
        .is_err()
    {
        let _ = env.exception_clear();
    }
}

fn verify(token: String, serial: u64) {
    let Some(id) = android_id() else {
        return;
    };
    let subject = play_store_identity(id);
    std::thread::spawn(move || {
        let result = (|| -> anyhow::Result<Option<(String, i64)>> {
            let rt = tokio::runtime::Builder::new_current_thread()
                .enable_all()
                .build()?;
            rt.block_on(async {
                let client = reqwest::Client::builder()
                    .timeout(Duration::from_secs(22))
                    .build()?;
                let response = client
                    .post(play_store_url("verify"))
                    .json(&serde_json::json!({"subject": subject, "token": token}))
                    .send()
                    .await?;
                if response.status() == reqwest::StatusCode::FORBIDDEN {
                    return Ok(None);
                }
                let value: serde_json::Value = response.error_for_status()?.json().await?;
                let license = value["license"]
                    .as_str()
                    .ok_or_else(|| anyhow::anyhow!("Missing store license"))?;
                let expiry = verify_play_store_lease(license, &subject)
                    .ok_or_else(|| anyhow::anyhow!("Invalid store license"))?;
                Ok(Some((license.to_owned(), expiry)))
            })
        })();
        let mut store = purchase().lock().unwrap();
        if store.serial != serial {
            return;
        }
        store.busy = false;
        match result {
            Ok(Some((license, expiry))) => {
                let path = cache();
                let temp = path.with_extension("tmp");
                let persisted =
                    std::fs::write(&temp, license).and_then(|()| std::fs::rename(temp, path));
                store.loaded = true;
                store.expires = expiry;
                store.message = if persisted.is_ok() { 0 } else { 6 };
            }
            Ok(None) => clear_license(&mut store),
            Err(_) => {
                store.message = 6;
                // Retry a transient verification failure before a cached lease expires.
                store.revalidate = Some(Instant::now() + Duration::from_secs(20));
            }
        }
        wake_ui();
    });
}

fn clear_license(store: &mut Purchase) {
    store.serial = store.serial.wrapping_add(1);
    store.busy = false;
    store.token = None;
    store.message = 0;
    store.loaded = true;
    store.expires = 0;
    let _ = std::fs::remove_file(cache());
}

#[no_mangle]
pub extern "system" fn Java_com_tarik_dadoplayer_GameActivity_nativeStoreState(
    mut env: JNIEnv,
    _class: JClass,
    state: i32,
    price: JString,
    token: JString,
) {
    let mut store = purchase().lock().unwrap();
    match state {
        1 => store.enabled = true,
        2 => {
            if let Ok(value) = env.get_string(&price) {
                store.price = value.into();
            }
            if store.message == 6 {
                store.message = 0;
            }
        }
        3 => {
            if let Ok(value) = env.get_string(&token) {
                let value: String = value.into();
                if !value.is_empty() && store.token.as_deref() != Some(&value) {
                    store.serial = store.serial.wrapping_add(1);
                    store.token = Some(value.clone());
                    store.busy = true;
                    store.revalidate = Some(Instant::now() + Duration::from_secs(1800));
                    verify(value, store.serial);
                }
            }
        }
        4 => store.message = 4,
        5 => clear_license(&mut store),
        6 => store.message = 6,
        _ => {}
    }
    let _ = env.exception_clear();
    wake_ui();
}

pub fn tick(ctx: &Context) {
    let mut store = purchase().lock().unwrap();
    if !store.enabled {
        return;
    }
    if store
        .checked
        .is_none_or(|at| at.elapsed() >= Duration::from_secs(600))
    {
        store.checked = Some(Instant::now());
        std::thread::spawn(|| {
            let ready = tokio::runtime::Builder::new_current_thread()
                .enable_all()
                .build()
                .ok()
                .is_some_and(|rt| {
                    rt.block_on(async {
                        let Ok(client) = reqwest::Client::builder()
                            .timeout(Duration::from_secs(8))
                            .build()
                        else {
                            return false;
                        };
                        client
                            .get(play_store_url("ready"))
                            .send()
                            .await
                            .is_ok_and(|response| response.status().is_success())
                    })
                });
            purchase().lock().unwrap().ready = ready;
            wake_ui();
        });
    }
    if !store.busy && store.revalidate.is_none_or(|at| Instant::now() >= at) {
        if let Some(token) = store.token.clone() {
            store.busy = true;
            store.revalidate = Some(Instant::now() + Duration::from_secs(1800));
            verify(token, store.serial);
        }
    }
    ctx.request_repaint_after(Duration::from_secs(if store.busy { 2 } else { 60 }));
}

pub fn controls(ui: &mut Ui, language: crate::types::AppLanguage) {
    if !enabled() {
        return;
    }
    let (ready, price, message, busy) = {
        let store = purchase().lock().unwrap();
        (store.ready, store.price.clone(), store.message, store.busy)
    };
    ui.add_space(10.0);
    if ui
        .add_enabled(
            ready && !price.is_empty() && !busy,
            egui::Button::new(if price.is_empty() {
                language
                    .text("Im Play Store freischalten", "Unlock on the Play Store")
                    .into()
            } else {
                language
                    .text(
                        "Einmalig freischalten · {price}",
                        "Unlock with one payment · {price}",
                    )
                    .replace("{price}", &price)
            }),
        )
        .clicked()
    {
        call_host(1);
    }
    if ui
        .add_enabled(
            !busy,
            egui::Button::new(language.text(
                "Play-Store-Käufe wiederherstellen",
                "Restore Play Store purchases",
            )),
        )
        .clicked()
    {
        let mut store = purchase().lock().unwrap();
        store.checked = None;
        store.revalidate = None;
        drop(store);
        call_host(2);
    }
    if busy {
        ui.label(language.text(
            "Google-Play-Kauf wird geprüft …",
            "Checking Google Play purchase…",
        ));
    } else if message == 4 {
        ui.label(language.text(
            "Die Zahlung wartet auf die Bestätigung von Google Play.",
            "Your payment is waiting for Google Play’s confirmation.",
        ));
    } else if message == 6 || !ready {
        ui.label(language.text(
            "Google-Play-Freischaltung derzeit nicht verfügbar.",
            "Google Play activation is currently unavailable.",
        ));
    }
}
