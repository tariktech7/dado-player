//! Microsoft Store updates for the packaged Windows build.
use crate::types::AppLanguage;
use anyhow::{bail, Context, Result};
use std::cell::RefCell;
use std::time::{Duration, Instant};
use windows::{
    core::ComInterface,
    Foundation::{
        AsyncStatus,
        Collections::{IIterable, IVectorView},
        IAsyncOperation, IAsyncOperationWithProgress,
    },
    Services::Store::{
        StoreContext, StorePackageUpdate, StorePackageUpdateResult, StorePackageUpdateState,
        StorePackageUpdateStatus,
    },
    Win32::{
        Foundation::HWND,
        System::WinRT::{RoInitialize, RoUninitialize, RO_INIT_SINGLETHREADED},
        UI::Shell::IInitializeWithWindow,
    },
};

type Packages = IVectorView<StorePackageUpdate>;
type InstallOperation =
    IAsyncOperationWithProgress<StorePackageUpdateResult, StorePackageUpdateStatus>;

thread_local! {
    static STATE: RefCell<State> = RefCell::new(State::default());
}

#[derive(Default)]
enum Phase {
    #[default]
    Idle,
    Checking {
        store: StoreContext,
        operation: IAsyncOperation<Packages>,
        manual: bool,
        started: Instant,
    },
    Available {
        store: StoreContext,
        packages: Packages,
    },
    Installing(InstallOperation),
}

#[derive(Default)]
enum Notice {
    #[default]
    None,
    UpToDate,
    Available,
    Installed,
}

struct Apartment;

impl Drop for Apartment {
    fn drop(&mut self) {
        unsafe { RoUninitialize() };
    }
}

#[derive(Default)]
struct State {
    phase: Phase,
    notice: Notice,
    startup_checked: bool,
    // Drop the outstanding WinRT interfaces before leaving their apartment.
    apartment: Option<Apartment>,
}

impl State {
    fn begin_check(&mut self, window: isize, manual: bool) -> Result<()> {
        if self.apartment.is_none() {
            unsafe { RoInitialize(RO_INIT_SINGLETHREADED) }.context("initializing WinRT")?;
            self.apartment = Some(Apartment);
        }
        let store = StoreContext::GetDefault().context("getting the Store context")?;
        // The API can display Store UI, including during discovery. Associate
        // the context with the top-level HWND on its owning UI thread.
        unsafe {
            store
                .cast::<IInitializeWithWindow>()?
                .Initialize(HWND(window))?
        };
        self.phase = Phase::Checking {
            operation: store.GetAppAndOptionalStorePackageUpdatesAsync()?,
            store,
            manual,
            started: Instant::now(),
        };
        self.notice = Notice::None;
        Ok(())
    }

    fn begin_install(
        &mut self,
        store: &StoreContext,
        packages: &Packages,
        manual: bool,
    ) -> Result<()> {
        let packages = packages.cast::<IIterable<StorePackageUpdate>>()?;
        let operation = if manual {
            store.RequestDownloadAndInstallStorePackageUpdatesAsync(&packages)?
        } else {
            store.TrySilentDownloadAndInstallStorePackageUpdatesAsync(&packages)?
        };
        self.phase = Phase::Installing(operation);
        Ok(())
    }

    fn poll(&mut self, idle: bool, automatic: bool) -> Result<()> {
        match std::mem::take(&mut self.phase) {
            Phase::Checking {
                store,
                operation,
                manual,
                started,
            } => {
                if operation.Status()? == AsyncStatus::Started {
                    if started.elapsed() >= Duration::from_secs(30) {
                        operation.Cancel()?;
                        bail!("update discovery timed out");
                    }
                    self.phase = Phase::Checking {
                        store,
                        operation,
                        manual,
                        started,
                    };
                } else {
                    let packages = operation.GetResults()?;
                    if packages.Size()? == 0 {
                        if manual {
                            self.notice = Notice::UpToDate;
                        }
                    } else {
                        self.notice = Notice::Available;
                        if manual {
                            self.begin_install(&store, &packages, true)?;
                        } else {
                            self.phase = Phase::Available { store, packages };
                        }
                    }
                }
            }
            Phase::Available { store, packages } => {
                if automatic && idle {
                    if store.CanSilentlyDownloadStorePackageUpdates()? {
                        self.begin_install(&store, &packages, false)?;
                    }
                    // The button can still request installation from the Store
                    // when its global policy or the connection disallows silent updates.
                } else {
                    self.phase = Phase::Available { store, packages };
                }
            }
            Phase::Installing(operation) => {
                if operation.Status()? == AsyncStatus::Started {
                    self.phase = Phase::Installing(operation);
                } else {
                    let status = operation.GetResults()?.OverallState()?;
                    match status {
                        StorePackageUpdateState::Completed => self.notice = Notice::Installed,
                        StorePackageUpdateState::Canceled => self.notice = Notice::Available,
                        _ => bail!("installation returned {status:?}"),
                    }
                }
            }
            Phase::Idle => {}
        }
        Ok(())
    }

    fn busy(&self) -> bool {
        matches!(self.phase, Phase::Checking { .. } | Phase::Installing(_))
    }
}

pub(crate) fn at_startup(ctx: &egui::Context, window: isize, idle: bool, automatic: bool) {
    STATE.with_borrow_mut(|state| {
        if !state.startup_checked {
            state.startup_checked = true;
            if let Err(error) = state.begin_check(window, false) {
                log::warn!("Microsoft Store update: {error:#}");
            }
        }
        // Store operations are asynchronous. Only inspect their status and read
        // results after completion, so the render thread never waits for the Store.
        if let Err(error) = state.poll(idle, automatic) {
            log::warn!("Microsoft Store update: {error:#}");
        }
        if state.busy() || matches!(state.phase, Phase::Available { .. }) && automatic && idle {
            ctx.request_repaint_after(Duration::from_millis(250));
        }
    });
}

pub(crate) fn show(ui: &mut egui::Ui, window: isize, language: AppLanguage) {
    ui.label(language.text(
        "Updates aus dem Microsoft Store",
        "Updates from Microsoft Store",
    ));
    STATE.with_borrow_mut(|state| {
        if crate::ui::settings::update_actions(ui, !state.busy() && window != 0, false, language)
            .is_some()
        {
            state.startup_checked = true;
            if let Err(error) = state.begin_check(window, true) {
                log::warn!("Microsoft Store update: {error:#}");
            }
            ui.ctx().request_repaint();
        }
        if state.busy() {
            ui.spinner();
        }
        let notice = match state.notice {
            Notice::None => return,
            Notice::UpToDate => language.text("Die App ist aktuell.", "The app is up to date."),
            Notice::Available => {
                language.text("Ein Update ist verfügbar.", "An update is available.")
            }
            Notice::Installed => {
                language.text("Das Update wurde installiert.", "The update was installed.")
            }
        };
        ui.label(notice);
    });
}
