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

pub fn controls(ui: &mut Ui, language: crate::types::AppLanguage) {
    let access = ACCESS.lock().unwrap().clone();
    let remaining = (access.until - now()).max(0);
    ui.label(match access.status {
        3 => language
            .text("Im App Store freigeschaltet", "Unlocked on the App Store")
            .to_owned(),
        2 if remaining > 0 => language
            .text("Testzeit: noch {days} Tage", "Trial: {days} days left")
            .replace("{days}", &((remaining + 86_399) / 86_400).to_string()),
        2 => language
            .text("Deine Testzeit ist abgelaufen", "Your trial has expired")
            .to_owned(),
        4 => language
            .text(
                "App-Store-Lizenz momentan nicht verfügbar",
                "App Store license currently unavailable",
            )
            .to_owned(),
        5 => language
            .text("Testzeit noch nicht gestartet", "Trial not started")
            .to_owned(),
        _ => language
            .text(
                "App-Store-Lizenz wird geprüft …",
                "Checking App Store license…",
            )
            .to_owned(),
    });
    if access.status == 5 {
        ui.label(language.text("Sieben Tage kostenlos. Danach endet die Wiedergabe ohne Freischaltung (einmalig {price}).", "Seven days free. To keep watching afterwards, unlock with a one-time payment of {price}.").replace("{price}", &access.price));
        if ui
            .button(language.text("7 Tage kostenlos testen", "Start 7-day free trial"))
            .clicked()
        {
            unsafe { dado_host_store_action(3) };
        }
    }
    if access.status != 3 {
        let title = if access.price.is_empty() {
            language
                .text("Im App Store freischalten", "Unlock on the App Store")
                .to_owned()
        } else {
            language
                .text(
                    "Einmalig freischalten · {price}",
                    "Unlock with one payment · {price}",
                )
                .replace("{price}", &access.price)
        };
        if ui.button(title).clicked() {
            unsafe { dado_host_store_action(1) };
        }
    }
    if ui
        .button(language.text("Käufe wiederherstellen", "Restore purchases"))
        .clicked()
    {
        unsafe { dado_host_store_action(2) };
    }
    match access.message {
        2 => {
            ui.label(language.text(
                "Die Freigabe wartet auf die Bestätigung von Apple.",
                "Your purchase is waiting for Apple’s confirmation.",
            ));
        }
        4 => {
            ui.label(language.text(
                "Der App Store konnte den Vorgang nicht abschließen. Versuche es erneut.",
                "The App Store couldn’t complete the action. Try again.",
            ));
        }
        _ => {}
    }
}

pub fn blocked(ctx: &Context, language: crate::types::AppLanguage) {
    egui::CentralPanel::default().show(ctx, |ui| {
        ui.add_space((ui.available_height() * 0.2).max(0.0));
        ui.vertical_centered(|ui| {
            crate::ui::brand_mark(ui, 48.0);
            ui.heading(language.text("Dado Player freischalten", "Unlock Dado Player"));
            ui.add_space(12.0);
            controls(ui, language);
        });
    });
}
