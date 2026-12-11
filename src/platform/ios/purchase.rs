use egui::{Context, Ui};
use std::ffi::{c_char, CStr};
use std::sync::{Mutex, OnceLock};
use std::time::{SystemTime, UNIX_EPOCH};

unsafe extern "C" {
    fn dado_host_store_enabled() -> i32;
    fn dado_host_store_action(action: i32);
}

#[derive(Clone, Default)]
struct Access {
    status: i32,
    until: i64,
    price: String,
    message: i32,
}

static ACCESS: Mutex<Access> = Mutex::new(Access {
    status: 0,
    until: 0,
    price: String::new(),
    message: 0,
});
static CONTEXT: OnceLock<Context> = OnceLock::new();
static ENABLED: OnceLock<bool> = OnceLock::new();

pub fn enabled() -> bool {
    *ENABLED.get_or_init(|| unsafe { dado_host_store_enabled() != 0 })
}
fn now() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs() as i64
}
pub fn allowed() -> bool {
    if !enabled() {
        return true;
    }
    let access = ACCESS.lock().unwrap();
    access.status == 3 || (access.status == 2 && access.until > now())
}
pub fn tick(ctx: &Context) {
    if enabled() && CONTEXT.set(ctx.clone()).is_ok() {
        unsafe { dado_host_store_action(0) };
    }
}

/// # Safety
/// Swift passes a valid NUL-terminated price that lives through this call.
#[no_mangle]
pub unsafe extern "C" fn dado_app_store_state(
    status: i32,
    until: i64,
    price: *const c_char,
    message: i32,
) {
    if price.is_null() {
        return;
    }
    let price = unsafe { CStr::from_ptr(price) }
        .to_string_lossy()
        .into_owned();
    *ACCESS.lock().unwrap() = Access {
        status,
        until,
        price,
        message,
    };
    if let Some(ctx) = CONTEXT.get() {
        ctx.request_repaint();
    }
}

pub fn controls(ui: &mut Ui) {
    let access = ACCESS.lock().unwrap().clone();
    let remaining = (access.until - now()).max(0);
    ui.label(match access.status {
        3 => "Im App Store freigeschaltet".to_owned(),
        2 if remaining > 0 => format!("Testzeit · noch {} Tage", (remaining + 86_399) / 86_400),
        2 => "Deine Testzeit ist abgelaufen".to_owned(),
        4 => "App-Store-Lizenz momentan nicht verfügbar".to_owned(),
        5 => "Testzeit noch nicht gestartet".to_owned(),
        _ => "App-Store-Lizenz wird geprüft …".to_owned(),
    });
    if access.status == 5 {
        ui.label(format!(
            "Sieben Tage kostenlos. Danach endet die Wiedergabe ohne Freischaltung (einmalig {}).",
            access.price
        ));
        if ui.button("7 Tage kostenlos testen").clicked() {
            unsafe { dado_host_store_action(3) };
        }
    }
    if access.status != 3 {
        let title = if access.price.is_empty() {
            "Im App Store freischalten".to_owned()
        } else {
            format!("Einmalig freischalten · {}", access.price)
        };
        if ui.button(title).clicked() {
            unsafe { dado_host_store_action(1) };
        }
    }
    if ui.button("Käufe wiederherstellen").clicked() {
        unsafe { dado_host_store_action(2) };
    }
    match access.message {
        2 => {
            ui.label("Die Freigabe wartet auf die Bestätigung von Apple.");
        }
        4 => {
            ui.label("Der App Store konnte den Vorgang nicht abschließen. Versuche es erneut.");
        }
        _ => {}
    }
}

pub fn blocked(ctx: &Context) {
    egui::CentralPanel::default().show(ctx, |ui| {
        ui.add_space((ui.available_height() * 0.2).max(0.0));
        ui.vertical_centered(|ui| {
            crate::ui::brand_mark(ui, 48.0);
            ui.heading("Dado Player freischalten");
            ui.add_space(12.0);
            controls(ui);
        });
    });
}
