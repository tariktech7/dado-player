use crate::release_update::{runtime, GitHub, StartupCheck, Update};
use anyhow::{ensure, Result};
use std::path::Path;
use std::sync::{Mutex, OnceLock};
use std::time::Instant;

const BUILD: u32 = crate::release_info::WINDOWS_BUILD;

#[derive(Default)]
struct State {
    busy: bool,
    startup: StartupCheck,
    restart_ready: Option<bool>,
    beta_excluded: bool,
    message: String,
}

fn state() -> &'static Mutex<State> {
    static STATE: OnceLock<Mutex<State>> = OnceLock::new();
    STATE.get_or_init(Default::default)
}

async fn stage(github: &GitHub, dir: &Path, update: &Update, automatic: bool) -> Result<()> {
    let partial = dir.join("download.partial");
    let result = async {
        github.download(update, &partial).await?;
        let package = std::fs::read(&partial)?;
        ensure!(package.get(..2) == Some(b"MZ"), "Ungültige Windows-EXE.");
        package_footer::footer_offset(&package).map_err(anyhow::Error::msg)?;
        std::fs::rename(
            &partial,
            dir.join(if automatic {
                "verified.auto.exe"
            } else {
                "verified.exe"
            }),
        )?;
        Ok(())
    }
    .await;
    if result.is_err() {
        let _ = std::fs::remove_file(partial);
    }
    result
}

pub(crate) fn at_startup(ctx: &egui::Context, idle: bool, enabled: bool, beta_updates: bool) {
    let Some(dir) = std::env::var_os("DADO_UPDATE_DIR").map(std::path::PathBuf::from) else {
        return;
    };
    let mut state = state().lock().unwrap();
    state.beta_excluded = !beta_updates;
    if enabled && !state.busy && state.startup.due(Instant::now()) {
        state.busy = true;
        check(ctx.clone(), dir.clone(), false, true, beta_updates, None);
    }
    let permitted = enabled
        && state
            .restart_ready
            .is_some_and(|beta| beta_updates || !beta);
    if permitted && idle && state.restart_ready.take().is_some() {
        match std::fs::rename(dir.join("verified.auto.exe"), dir.join("verified.exe")) {
            Ok(()) => ctx.send_viewport_cmd(egui::ViewportCommand::Close),
            Err(error) => {
                state.busy = false;
                state.message = error.to_string();
            }
        }
    } else if !permitted && state.restart_ready.take().is_some() {
        state.busy = false;
        state.message.clear();
        let _ = std::fs::remove_file(dir.join("verified.auto.exe"));
    }
}

fn check(
    ctx: egui::Context,
    dir: std::path::PathBuf,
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
                            .check(
                                "Dado-Player.exe",
                                "windows-build-",
                                BUILD,
                                previous,
                                beta_updates,
                            )
                            .await?
                    }
                };
                if let Some(update) = update {
                    if automatic && update.build <= crate::store::auto_update_hold() {
                        return Ok(None);
                    }
                    self::state().lock().unwrap().message = format!(
                        "Version {} · Build {} wird geladen …",
                        update.version, update.build
                    );
                    ctx.request_repaint();
                    if previous {
                        crate::store::hold_auto_updates_through(BUILD)?;
                    }
                    stage(&github, &dir, &update, automatic).await?;
                    return Ok(Some(update.beta));
                }
                Ok(None)
            })
        });
        let mut state = self::state().lock().unwrap();
        if automatic && result.is_err() {
            if let Some(delay) = state.startup.retry(Instant::now()) {
                ctx.request_repaint_after(delay);
            }
        }
        let result = result.and_then(|candidate| {
            if candidate == Some(true) && state.beta_excluded {
                let staged = if automatic {
                    "verified.auto.exe"
                } else {
                    "verified.exe"
                };
                std::fs::remove_file(dir.join(staged))?;
                anyhow::bail!("Beta-Updates sind deaktiviert.");
            }
            Ok(candidate)
        });
        if let Ok(Some(beta)) = result {
            state.restart_ready = automatic.then_some(beta);
            state.message =
                "Update geprüft. Die App startet neu, sobald keine Wiedergabe läuft.".into();
            if !automatic {
                ctx.send_viewport_cmd(egui::ViewportCommand::Close);
            }
        } else {
            state.busy = false;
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
    let Some(dir) = std::env::var_os("DADO_UPDATE_DIR").map(std::path::PathBuf::from) else {
        ui.label(language.text(
            "Updates sind in der portablen Dado-Player.exe verfügbar.",
            "Updates are available in the portable Dado-Player.exe.",
        ));
        return;
    };
    let mut state = state().lock().unwrap();
    state.beta_excluded = !beta_updates;
    if let Some(previous) = crate::ui::settings::update_actions(ui, !state.busy, true, language) {
        state.busy = true;
        state.message = "Version wird gesucht, geladen und geprüft …".into();
        check(
            ui.ctx().clone(),
            dir.clone(),
            previous,
            false,
            beta_updates,
            None,
        );
    }
    if let Some(update) = crate::release_update::version_picker(
        ui,
        !state.busy,
        "Dado-Player.exe",
        "windows-build-",
        BUILD,
        beta_updates,
        language,
    ) {
        state.busy = true;
        state.message = "Ausgewählte Version wird geladen und geprüft …".into();
        check(
            ui.ctx().clone(),
            dir,
            update.build < BUILD,
            false,
            beta_updates,
            Some(update),
        );
    }
    if state.busy {
        ui.spinner();
    }
    if !state.message.is_empty() {
        ui.label(crate::translations::update_message(
            language,
            &state.message,
        ));
    }
}

#[path = "../../../packaging/package_footer.rs"]
mod package_footer;
