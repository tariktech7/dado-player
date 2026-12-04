use crate::release_update::{runtime, GitHub, Update};
#[cfg(target_os = "android")]
use anyhow::Context;
use anyhow::Result;
use std::{
    path::PathBuf,
    sync::{Mutex, OnceLock},
};

#[cfg(target_os = "android")]
const PACKAGE: (&str, &str, u32, &str) = (
    "Dado-Player-arm64-debug.apk",
    "android-build-",
    crate::release_info::ANDROID_BUILD,
    "Dado-Player.apk",
);
#[cfg(target_os = "ios")]
const PACKAGE: (&str, &str, u32, &str) = (
    "Dado-Player-unsigned.ipa",
    "ios-build-",
    crate::release_info::IOS_BUILD,
    "Dado-Player.ipa",
);

#[derive(Default)]
struct State {
    busy: bool,
    startup_checked: bool,
    ready: Option<bool>,
    message: String,
    #[cfg(target_os = "android")]
    attempted_install: bool,
    #[cfg(target_os = "android")]
    automatic_install_pending: bool,
}

fn state() -> &'static Mutex<State> {
    static STATE: OnceLock<Mutex<State>> = OnceLock::new();
    STATE.get_or_init(Default::default)
}

fn directory() -> Result<PathBuf> {
    #[cfg(target_os = "android")]
    return Ok(PathBuf::from(
        crate::platform::android::jni_bridge::storage_dir().context("App-Speicher fehlt")?,
    )
    .join("updates"));
    #[cfg(target_os = "ios")]
    return Ok(std::env::temp_dir());
}

fn native(previous: bool, automatic: bool) -> Result<()> {
    #[cfg(target_os = "ios")]
    {
        let _ = (previous, automatic);
        extern "C" {
            fn dado_host_mobile_update(install: i32);
        }
        unsafe {
            dado_host_mobile_update(1);
        }
        Ok(())
    }
    #[cfg(target_os = "android")]
    crate::platform::android::jni_bridge::mobile_update(if previous {
        2
    } else if automatic {
        3
    } else {
        1
    })
}

async fn stage(github: GitHub, update: Update, previous: bool) -> Result<()> {
    let dir = directory()?;
    std::fs::create_dir_all(&dir)?;
    let temp = dir.join("update.part");
    let file = if cfg!(target_os = "android") && previous {
        "Dado-Player-vorherige-Version.apk"
    } else {
        PACKAGE.3
    };
    let result = async {
        github.download(&update, &temp).await?;
        std::fs::rename(&temp, dir.join(file))?;
        Ok(())
    }
    .await;
    if result.is_err() {
        let _ = std::fs::remove_file(temp);
    }
    result
}

fn hand_off(state: &mut State, previous: bool, automatic: bool) {
    #[cfg(target_os = "android")]
    {
        state.attempted_install = true;
    }
    state.message = match native(previous, automatic) {
        Err(error) => error.to_string(),
        #[cfg(target_os = "android")]
        Ok(()) if previous => "Android sperrt Downgrades. Du kannst die geprüfte ältere APK speichern.".into(),
        #[cfg(target_os = "android")]
        Ok(()) => "Update geprüft. Installation wird an Android übergeben …".into(),
        #[cfg(target_os = "ios")]
        Ok(()) => "IPA geprüft. Installiere sie als Update mit AltStore Classic und demselben Apple-Konto.".into(),
    };
}

pub(crate) fn at_startup(ctx: &egui::Context, _idle: bool, enabled: bool) {
    let mut state = state().lock().unwrap();
    if enabled && !state.startup_checked {
        state.startup_checked = true;
        if !state.busy && state.ready.is_none() {
            state.busy = true;
            check(ctx.clone(), false, true, None);
        }
    }
    #[cfg(target_os = "android")]
    if enabled && _idle && std::mem::take(&mut state.automatic_install_pending) {
        hand_off(&mut state, false, true);
    }
}

fn check(ctx: egui::Context, previous: bool, automatic: bool, selected: Option<Update>) {
    std::thread::spawn(move || {
        let result = runtime().and_then(|rt| {
            rt.block_on(async {
                let github = GitHub::new()?;
                let update = match selected {
                    Some(update) => Some(update),
                    None => {
                        github
                            .check(PACKAGE.0, PACKAGE.1, PACKAGE.2, previous)
                            .await?
                    }
                };
                if let Some(update) = update {
                    self::state().lock().unwrap().message = format!(
                        "Version {} · Build {} wird geladen …",
                        update.version, update.build
                    );
                    ctx.request_repaint();
                    stage(github, update, previous).await?;
                    return Ok(true);
                }
                Ok(false)
            })
        });
        let mut state = self::state().lock().unwrap();
        state.busy = false;
        if matches!(result, Ok(true)) {
            state.ready = Some(previous);
            if automatic {
                #[cfg(target_os = "android")]
                {
                    state.automatic_install_pending = true;
                }
                #[cfg(target_os = "ios")]
                {
                    state.message =
                        "Update geprüft. Installiere es über AltStore oder öffne die IPA hier."
                            .into();
                }
            } else {
                hand_off(&mut state, previous, false);
            }
        } else {
            state.message = if automatic {
                String::new()
            } else {
                crate::release_update::status(result, previous)
            };
        }
        ctx.request_repaint();
    });
}

pub fn show(ui: &mut egui::Ui) {
    let mut state = state().lock().unwrap();
    if let Some(previous) = crate::ui::settings::update_actions(ui, !state.busy) {
        if state.ready == Some(previous) {
            #[cfg(target_os = "android")]
            {
                state.automatic_install_pending = false;
            }
            hand_off(&mut state, previous, false);
        } else {
            state.busy = true;
            state.ready = None;
            state.message = "Version wird gesucht, geladen und geprüft …".into();
            #[cfg(target_os = "android")]
            {
                state.attempted_install = false;
            }
            check(ui.ctx().clone(), previous, false, None);
        }
    }
    if let Some(update) =
        crate::release_update::version_picker(ui, !state.busy, PACKAGE.0, PACKAGE.1, PACKAGE.2)
    {
        state.busy = true;
        state.ready = None;
        state.message = "Ausgewählte Version wird geladen und geprüft …".into();
        #[cfg(target_os = "android")]
        {
            state.automatic_install_pending = false;
            state.attempted_install = false;
        }
        check(
            ui.ctx().clone(),
            update.build < PACKAGE.2,
            false,
            Some(update),
        );
    }
    if state.busy {
        ui.spinner();
    }
    #[cfg(target_os = "android")]
    if state.attempted_install && !state.busy {
        if let Ok(status) = crate::platform::android::jni_bridge::mobile_update_status() {
            if !status.is_empty() {
                state.message = status;
            }
        }
        ui.ctx()
            .request_repaint_after(std::time::Duration::from_millis(500));
    }
    if !state.message.is_empty() {
        ui.label(&state.message);
    }
}
