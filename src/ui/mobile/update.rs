use crate::release_update::{runtime, GitHub, StartupCheck, Update};
#[cfg(target_os = "android")]
use anyhow::Context;
use anyhow::Result;
use std::{
    path::PathBuf,
    sync::{Mutex, OnceLock},
    time::Instant,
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
    startup: StartupCheck,
    ready: Option<(bool, bool)>,
    beta_excluded: bool,
    message: String,
    #[cfg(target_os = "android")]
    attempted_install: bool,
    #[cfg(target_os = "android")]
    automatic_install_pending: bool,
    #[cfg(target_os = "ios")]
    startup_notice: bool,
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

pub(crate) fn at_startup(
    ctx: &egui::Context,
    idle: bool,
    enabled: bool,
    beta_updates: bool,
    language: crate::types::AppLanguage,
) {
    let mut state = state().lock().unwrap();
    state.beta_excluded = !beta_updates;
    if enabled && !state.busy && state.ready.is_none() && state.startup.due(Instant::now()) {
        state.busy = true;
        check(ctx.clone(), false, true, beta_updates, None);
    }
    #[cfg(target_os = "android")]
    if enabled
        && idle
        && std::mem::take(&mut state.automatic_install_pending)
        && state.ready.is_some_and(|(_, beta)| beta_updates || !beta)
    {
        hand_off(&mut state, false, true);
    }
    #[cfg(target_os = "ios")]
    if enabled
        && idle
        && state.startup_notice
        && state.ready.is_some_and(|(_, beta)| beta_updates || !beta)
    {
        egui::TopBottomPanel::bottom("available-ios-update").show(ctx, |ui| {
            ui.horizontal_wrapped(|ui| {
                ui.label(language.text(
                    "Ein Update ist bereit. Installiere es mit AltStore.",
                    "An update is ready. Install it with AltStore.",
                ));
                if ui.button(language.text("IPA öffnen", "Open IPA")).clicked() {
                    state.startup_notice = false;
                    hand_off(&mut state, false, false);
                }
                if ui.button(language.text("Später", "Later")).clicked() {
                    state.startup_notice = false;
                }
            });
        });
    }
}

fn check(
    ctx: egui::Context,
    previous: bool,
    automatic: bool,
    beta_updates: bool,
    selected: Option<Update>,
) {
    std::thread::spawn(move || {
        let result = runtime().and_then(|rt| {
            rt.block_on(async {
                let github = GitHub::new()?;
                let update = match selected {
                    Some(update) => Some(update),
                    None => {
                        github
                            .check(PACKAGE.0, PACKAGE.1, PACKAGE.2, previous, beta_updates)
                            .await?
                    }
                };
                if let Some(update) = update {
                    self::state().lock().unwrap().message = format!(
                        "Version {} · Build {} wird geladen …",
                        update.version, update.build
                    );
                    ctx.request_repaint();
                    let beta = update.beta;
                    stage(github, update, previous).await?;
                    return Ok(Some(beta));
                }
                Ok(None)
            })
        });
        let mut state = self::state().lock().unwrap();
        state.busy = false;
        if automatic && result.is_err() {
            if let Some(delay) = state.startup.retry(Instant::now()) {
                ctx.request_repaint_after(delay);
            }
        }
        let result = result.and_then(|candidate| {
            if candidate == Some(true) && state.beta_excluded {
                anyhow::bail!("Beta-Updates sind deaktiviert.");
            }
            Ok(candidate)
        });
        if let Ok(Some(beta)) = result {
            state.ready = Some((previous, beta));
            if automatic {
                #[cfg(target_os = "android")]
                {
                    state.automatic_install_pending = true;
                }
                #[cfg(target_os = "ios")]
                {
                    state.startup_notice = true;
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
                crate::release_update::status(result.map(|candidate| candidate.is_some()), previous)
            };
        }
        ctx.request_repaint();
    });
}

pub fn show(ui: &mut egui::Ui, beta_updates: bool, language: crate::types::AppLanguage) {
    let mut state = state().lock().unwrap();
    state.beta_excluded = !beta_updates;
    if let Some(previous) = crate::ui::settings::update_actions(ui, !state.busy, true, language) {
        if state.ready.is_some_and(|(ready_previous, beta)| {
            ready_previous == previous && (beta_updates || !beta)
        }) {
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
            check(ui.ctx().clone(), previous, false, beta_updates, None);
        }
    }
    if let Some(update) = crate::release_update::version_picker(
        ui,
        !state.busy,
        PACKAGE.0,
        PACKAGE.1,
        PACKAGE.2,
        beta_updates,
        language,
    ) {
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
            beta_updates,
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
        ui.label(crate::translations::update_message(
            language,
            &state.message,
        ));
    }
}
