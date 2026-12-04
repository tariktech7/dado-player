use crate::release_update::{runtime, GitHub, Update};
use anyhow::{ensure, Result};
use std::path::Path;
use std::sync::{Mutex, OnceLock};

const BUILD: u32 = crate::release_info::WINDOWS_BUILD;

#[derive(Default)]
struct State {
    busy: bool,
    startup_checked: bool,
    restart_ready: bool,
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

pub(crate) fn at_startup(ctx: &egui::Context, idle: bool, enabled: bool) {
    let Some(dir) = std::env::var_os("DADO_UPDATE_DIR").map(std::path::PathBuf::from) else {
        return;
    };
    let mut state = state().lock().unwrap();
    if enabled && !state.startup_checked {
        state.startup_checked = true;
        if !state.busy {
            state.busy = true;
            check(ctx.clone(), dir.clone(), false, true, None);
        }
    }
    if enabled && idle && std::mem::take(&mut state.restart_ready) {
        match std::fs::rename(dir.join("verified.auto.exe"), dir.join("verified.exe")) {
            Ok(()) => ctx.send_viewport_cmd(egui::ViewportCommand::Close),
            Err(error) => {
                state.busy = false;
                state.message = error.to_string();
            }
        }
    } else if !enabled && std::mem::take(&mut state.restart_ready) {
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
                            .check("Dado-Player.exe", "windows-build-", BUILD, previous)
                            .await?
                    }
                };
                if let Some(update) = update {
                    if automatic && update.build <= crate::store::auto_update_hold() {
                        return Ok(false);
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
                    return Ok(true);
                }
                Ok(false)
            })
        });
        let mut state = self::state().lock().unwrap();
        if matches!(result, Ok(true)) {
            state.restart_ready = automatic;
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
                crate::release_update::status(result, previous)
            };
        }
        ctx.request_repaint();
    });
}

pub fn show(ui: &mut egui::Ui) {
    let Some(dir) = std::env::var_os("DADO_UPDATE_DIR").map(std::path::PathBuf::from) else {
        ui.label("Updates sind in der portablen Dado-Player.exe verfügbar.");
        return;
    };
    let mut state = state().lock().unwrap();
    if let Some(previous) = crate::ui::settings::update_actions(ui, !state.busy) {
        state.busy = true;
        state.message = "Version wird gesucht, geladen und geprüft …".into();
        check(ui.ctx().clone(), dir.clone(), previous, false, None);
    }
    if let Some(update) = crate::release_update::version_picker(
        ui,
        !state.busy,
        "Dado-Player.exe",
        "windows-build-",
        BUILD,
    ) {
        state.busy = true;
        state.message = "Ausgewählte Version wird geladen und geprüft …".into();
        check(
            ui.ctx().clone(),
            dir,
            update.build < BUILD,
            false,
            Some(update),
        );
    }
    if state.busy {
        ui.spinner();
    }
    if !state.message.is_empty() {
        ui.label(&state.message);
    }
}

#[path = "../../../packaging/package_footer.rs"]
mod package_footer;
