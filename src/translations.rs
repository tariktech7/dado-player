use std::{collections::HashMap, sync::OnceLock};

type Dictionary = HashMap<String, HashMap<String, String>>;

#[cfg(any(
    all(windows, not(feature = "windows-store")),
    target_os = "android",
    target_os = "ios"
))]
pub(crate) fn update_message(
    language: crate::types::AppLanguage,
    message: &str,
) -> std::borrow::Cow<'_, str> {
    if let Some((version, build)) = message
        .strip_prefix("Version ")
        .and_then(|message| message.strip_suffix(" wird geladen …"))
        .and_then(|message| message.split_once(" · Build "))
    {
        return language
            .text(
                "Version {version} · Build {build} wird geladen …",
                "Downloading version {version} · build {build}…",
            )
            .replace("{version}", version)
            .replace("{build}", build)
            .into();
    }
    let translated = match message {
        "Version wird gesucht, geladen und geprüft …" => language.text("Version wird gesucht, geladen und geprüft …", "Searching for, downloading and verifying the version…"),
        "Ausgewählte Version wird geladen und geprüft …" => language.text("Ausgewählte Version wird geladen und geprüft …", "Downloading and verifying the selected version…"),
        "Update geprüft. Die App startet neu, sobald keine Wiedergabe läuft." => language.text("Update geprüft. Die App startet neu, sobald keine Wiedergabe läuft.", "Update verified. The app will restart when playback stops."),
        "Android sperrt Downgrades. Du kannst die geprüfte ältere APK speichern." => language.text("Android sperrt Downgrades. Du kannst die geprüfte ältere APK speichern.", "Android blocks downgrades. You can save the verified older APK."),
        "Update geprüft. Installation wird an Android übergeben …" => language.text("Update geprüft. Installation wird an Android übergeben …", "Update verified. Handing off installation to Android…"),
        "IPA geprüft. Installiere sie als Update mit AltStore Classic und demselben Apple-Konto." => language.text("IPA geprüft. Installiere sie als Update mit AltStore Classic und demselben Apple-Konto.", "IPA verified. Install the update with AltStore Classic and the same Apple Account."),
        "Update geprüft. Installiere es über AltStore oder öffne die IPA hier." => language.text("Update geprüft. Installiere es über AltStore oder öffne die IPA hier.", "Update verified. Install it with AltStore or open the IPA here."),
        "Android sperrt Downgrades. Wähle einen Speicherort für die geprüfte ältere APK." => language.text("Android sperrt Downgrades. Wähle einen Speicherort für die geprüfte ältere APK.", "Android blocks downgrades. Choose where to save the verified older APK."),
        "Auf diesem Gerät ist keine Dateiauswahl zum Speichern der älteren APK verfügbar." => language.text("Auf diesem Gerät ist keine Dateiauswahl zum Speichern der älteren APK verfügbar.", "This device has no file picker for saving the older APK."),
        "Ältere APK gespeichert. Die installierte App ist weiterhin verfügbar." => language.text("Ältere APK gespeichert. Die installierte App ist weiterhin verfügbar.", "Older APK saved. The installed app is still available."),
        "Die ältere APK konnte nicht gespeichert werden." => language.text("Die ältere APK konnte nicht gespeichert werden.", "Could not save the older APK."),
        "Erlaube Dado Player die Installation in Android. Tippe danach erneut auf Installieren." => language.text("Erlaube Dado Player die Installation in Android. Tippe danach erneut auf Installieren.", "Allow Dado Player to install apps in Android. Then tap Install again."),
        "Android installiert das Update …" => language.text("Android installiert das Update …", "Android is installing the update…"),
        "Aktiviere in Android den Zugriff „Unbekannte Apps installieren“ für Dado Player." => language.text("Aktiviere in Android den Zugriff „Unbekannte Apps installieren“ für Dado Player.", "Enable ‘Install unknown apps’ for Dado Player in Android settings."),
        "Das APK gehört nicht zu Dado Player oder ist nicht neuer." => language.text("Das APK gehört nicht zu Dado Player oder ist nicht neuer.", "The APK is for a different app or is not newer."),
        "Android konnte die Installation nicht starten. Prüfe den freien Speicher und versuche es erneut." => language.text("Android konnte die Installation nicht starten. Prüfe den freien Speicher und versuche es erneut.", "Android could not start installation. Check your free storage and try again."),
        "Bestätige die Installation im Android-Dialog." => language.text("Bestätige die Installation im Android-Dialog.", "Confirm installation in the Android dialog."),
        "Der Android-Dialog ließ sich nicht öffnen. Versuche es erneut." => language.text("Der Android-Dialog ließ sich nicht öffnen. Versuche es erneut.", "Could not open the Android dialog. Try again."),
        "Update installiert." => language.text("Update installiert.", "Update installed."),
        "Installation abgebrochen." => language.text("Installation abgebrochen.", "Installation cancelled."),
        "Android hat das Update abgelehnt. Prüfe App-Signatur, Speicher und Installationsberechtigung." => language.text("Android hat das Update abgelehnt. Prüfe App-Signatur, Speicher und Installationsberechtigung.", "Android rejected the update. Check the app signature, storage and installation permission."),
        "Keine frühere Version verfügbar." => language.text("Keine frühere Version verfügbar.", "No previous version is available."),
        "Du verwendest die aktuelle Version." => language.text("Du verwendest die aktuelle Version.", "You’re using the latest version."),
        "Paket geprüft." => language.text("Paket geprüft.", "Package verified."),
        "Beta-Updates sind deaktiviert." => language.text("Beta-Updates sind deaktiviert.", "Beta updates are off."),
        _ => message,
    };
    translated.into()
}

pub(crate) fn get(english: &str, language: &str) -> Option<&'static str> {
    let slot = match language {
        "tr" => 0,
        "fr" => 1,
        "it" => 2,
        _ => return None,
    };
    static DICTIONARY: OnceLock<HashMap<String, [Option<Box<str>>; 3]>> = OnceLock::new();
    let table = DICTIONARY.get_or_init(|| {
        let mut merged: HashMap<String, [Option<Box<str>>; 3]> = HashMap::new();
        for source in [
            include_str!("../shared/translations.json"),
            include_str!("../shared/translations-app.json"),
        ] {
            let parsed: Dictionary =
                serde_json::from_str(source).expect("bundled app translations");
            for (key, values) in parsed {
                let entry = merged.entry(key).or_default();
                for (index, code) in ["tr", "fr", "it"].into_iter().enumerate() {
                    if entry[index].is_none() {
                        if let Some(value) = values.get(code).filter(|s| !s.trim().is_empty()) {
                            entry[index] = Some(value.clone().into_boxed_str());
                        }
                    }
                }
            }
        }
        merged
    });
    table.get(english)?.get(slot)?.as_deref()
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::{collections::BTreeSet, path::Path};

    fn strings(source: &str) -> impl Iterator<Item = (&str, &str)> {
        [".text(", "t(", "localized(", "tr("]
            .into_iter()
            .flat_map(move |call| {
                source.match_indices(call).filter_map(move |(start, _)| {
                    if !call.starts_with('.')
                        && source[..start]
                            .chars()
                            .next_back()
                            .is_some_and(|c| c.is_alphanumeric() || c == '_')
                    {
                        return None;
                    }
                    let (german, after_german) =
                        literal(source[start + call.len()..].trim_start())?;
                    literal(after_german.trim_start().strip_prefix(',')?.trim_start())
                        .map(|(key, _)| (german, key))
                })
            })
    }

    fn literal(source: &str) -> Option<(&str, &str)> {
        let body = source.strip_prefix('"')?;
        let mut escape = false;
        for (index, ch) in body.char_indices() {
            if ch == '"' && !escape {
                return Some((&source[..index + 2], &body[index + 1..]));
            }
            escape = ch == '\\' && !escape;
        }
        None
    }

    fn placeholders(mut message: &str) -> Vec<&str> {
        let mut names = Vec::new();
        while let Some((_, tail)) = message.split_once('{') {
            if let Some(tail) = tail.strip_prefix('{') {
                message = tail;
                continue;
            }
            let Some((name, tail)) = tail.split_once('}') else {
                break;
            };
            if name
                .chars()
                .all(|c| c.is_ascii_alphanumeric() || c == '_' || c == ':')
            {
                names.push(name);
            }
            message = tail;
        }
        names.sort_unstable();
        names
    }

    fn decode_literal(literal: &str) -> String {
        let mut joined = literal.replace("\r\n", "\n");
        while let Some(index) = joined.find("\\\n") {
            let after = &joined[index + 2..];
            let end = index + 2 + after.len() - after.trim_start().len();
            joined.replace_range(index..end, "");
        }
        serde_json::from_str(&joined.replace('\n', "\\n").replace('\t', "\\t")).unwrap_or_else(
            |error| panic!("Could not parse Rust translation literal {joined:?}: {error}"),
        )
    }

    fn read_sources(path: &Path, keys: &mut BTreeSet<(String, String)>) {
        for entry in path.read_dir().unwrap() {
            let file = entry.unwrap().path();
            if file.is_dir() {
                read_sources(&file, keys);
            } else if file.extension().is_some_and(|ext| ext == "rs") {
                let source = std::fs::read_to_string(file).unwrap();
                for (german, key) in strings(&source) {
                    let key = decode_literal(key);
                    if !key.is_empty() {
                        keys.insert((decode_literal(german), key));
                    }
                }
            }
        }
    }

    #[test]
    fn rust_labels_have_translations_with_the_same_placeholders() {
        let mut keys = BTreeSet::new();
        read_sources(
            &Path::new(env!("CARGO_MANIFEST_DIR")).join("src"),
            &mut keys,
        );
        for file in [
            include_str!("../shared/settings-sections.json"),
            include_str!("../shared/playback-languages.json"),
        ] {
            let labels: Vec<serde_json::Value> = serde_json::from_str(file).unwrap();
            keys.extend(labels.iter().map(|label| {
                (
                    label["de"].as_str().unwrap().to_owned(),
                    label["en"].as_str().unwrap().to_owned(),
                )
            }));
        }
        let mut errors = Vec::new();
        for (german, key) in keys {
            if placeholders(&german) != placeholders(&key) {
                errors.push(format!("de: placeholders differ for {key:?}: {german:?}"));
            }
            for language in ["tr", "fr", "it"] {
                match get(&key, language) {
                    None => errors.push(format!("{language}: missing {key:?}")),
                    Some(value) if placeholders(value) != placeholders(&key) => {
                        errors.push(format!(
                            "{language}: placeholders differ for {key:?}: {value:?}"
                        ));
                    }
                    Some(_) => {}
                }
            }
        }
        assert!(errors.is_empty(), "{}", errors.join("\n"));
    }
}
