use crate::types::*;
use anyhow::{anyhow, Result};
use base64::Engine;
use reqwest::Client;
use serde::{Deserialize, Deserializer};
use std::time::{Duration, Instant};

/// Same identity the players send. Without a User-Agent some panels and their
/// CDN/firewall answer the large catalogue calls with 403 or an HTML page.
const API_USER_AGENT: &str = "Mozilla/5.0 (Dado-Player)";

/// Mirrors `Settings::tls_verify` (default off, like the players): panels on
/// `https://` often use a self-signed certificate, which made the catalogue
/// fail although the same stream played.
static API_TLS_VERIFY: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);

pub fn set_tls_verify(verify: bool) {
    API_TLS_VERIFY.store(verify, std::sync::atomic::Ordering::Relaxed);
}

pub(crate) fn http_client(timeout_s: u64) -> Client {
    let t = Duration::from_secs(timeout_s.max(5));
    // The timeout setting means "provider does not answer", not "the whole
    // catalogue must arrive within 20 s". A total timeout cut off big movie and
    // series lists (tens of MB) on slower lines, so only those areas stayed
    // empty for some users. Connect and per-read stalls use the setting; the
    // whole transfer gets a generous upper bound.
    Client::builder()
        .connect_timeout(t)
        .read_timeout(t)
        .timeout(t.max(Duration::from_secs(30)) * 10)
        .user_agent(API_USER_AGENT)
        .danger_accept_invalid_certs(!API_TLS_VERIFY.load(std::sync::atomic::Ordering::Relaxed))
        .gzip(true)
        .pool_max_idle_per_host(8)
        .build()
        .unwrap_or_else(|_| Client::new())
}

/// Ensure host has a scheme and no trailing slash.
pub fn normalize_host(host: &str) -> Result<String> {
    let h = host.trim();
    if h.is_empty() {
        return Err(anyhow!("Host ist leer"));
    }
    let mut s = if h.contains("://") {
        h.to_string()
    } else {
        format!("http://{}", h)
    };
    while s.ends_with('/') {
        s.pop();
    }
    Ok(s)
}

// ---------- Xtream ----------

// Xtream panels are loosely typed: strings may be null, numbers may arrive as
// strings and vice versa. These helpers keep deserialization tolerant.
fn as_string<'de, D>(d: D) -> std::result::Result<String, D::Error>
where
    D: Deserializer<'de>,
{
    let v = serde_json::Value::deserialize(d)?;
    Ok(match v {
        serde_json::Value::String(s) => s,
        serde_json::Value::Number(n) => n.to_string(),
        serde_json::Value::Bool(b) => b.to_string(),
        _ => String::new(),
    })
}

fn as_u32<'de, D>(d: D) -> std::result::Result<u32, D::Error>
where
    D: Deserializer<'de>,
{
    let v = serde_json::Value::deserialize(d)?;
    Ok(match v {
        serde_json::Value::Number(n) => n.as_u64().and_then(|v| u32::try_from(v).ok()).unwrap_or(0),
        serde_json::Value::String(s) => s.parse().unwrap_or(0),
        _ => 0,
    })
}

fn as_i64<'de, D>(d: D) -> std::result::Result<i64, D::Error>
where
    D: Deserializer<'de>,
{
    let v = serde_json::Value::deserialize(d)?;
    Ok(match v {
        serde_json::Value::Number(n) => n.as_i64().unwrap_or(0),
        serde_json::Value::String(s) => s.parse().unwrap_or(0),
        _ => 0,
    })
}

fn as_i64_opt<'de, D>(d: D) -> std::result::Result<Option<i64>, D::Error>
where
    D: Deserializer<'de>,
{
    let v = serde_json::Value::deserialize(d)?;
    Ok(match v {
        serde_json::Value::Number(n) => n.as_i64(),
        serde_json::Value::String(s) => s.parse().ok(),
        _ => None,
    })
}

/// Convert transport failures into user-facing diagnostics without echoing the
/// request URL (which contains provider credentials in its query string).
fn network_error(error: &reqwest::Error) -> String {
    if error.is_timeout() {
        "Zeitüberschreitung. Bitte Verbindung und Timeout-Einstellung prüfen.".to_string()
    } else if error.is_connect() {
        "Server nicht erreichbar. Host, Port, DNS und Internetverbindung prüfen.".to_string()
    } else {
        "Netzwerkfehler beim Anbieter-Aufruf.".to_string()
    }
}

pub(crate) fn display_error(language: crate::types::AppLanguage, message: &str) -> String {
    if let Some((context, reason)) = message.split_once(": ") {
        return format!(
            "{}: {}",
            error_part(language, context),
            error_part(language, reason)
        );
    }
    error_part(language, message).to_owned()
}

fn error_part(language: crate::types::AppLanguage, message: &str) -> &str {
    match message {
        "Host ist leer" => language.text("Host ist leer", "Enter the server address."),
        "Zeitüberschreitung. Bitte Verbindung und Timeout-Einstellung prüfen." => language.text(
            "Zeitüberschreitung. Bitte Verbindung und Timeout-Einstellung prüfen.",
            "The request timed out. Check your connection and timeout setting.",
        ),
        "Server nicht erreichbar. Host, Port, DNS und Internetverbindung prüfen." => language
            .text(
                "Server nicht erreichbar. Host, Port, DNS und Internetverbindung prüfen.",
                "The server is unreachable. Check the host, port, DNS and internet connection.",
            ),
        "Netzwerkfehler beim Anbieter-Aufruf." => language.text(
            "Netzwerkfehler beim Anbieter-Aufruf.",
            "Network error while contacting your provider.",
        ),
        "Verbindung zum Anbieter fehlgeschlagen" => language.text(
            "Verbindung zum Anbieter fehlgeschlagen",
            "Could not connect to your provider",
        ),
        "Anbieter-Login abgelehnt" => {
            language.text("Anbieter-Login abgelehnt", "Provider rejected the sign-in")
        }
        "Anbieter antwortet nicht im erwarteten Xtream-Format." => language.text(
            "Anbieter antwortet nicht im erwarteten Xtream-Format.",
            "The provider did not respond in the expected Xtream format.",
        ),
        "Antwort des Anbieters hat ein unerwartetes Format." => language.text(
            "Antwort des Anbieters hat ein unerwartetes Format.",
            "The provider’s reply is in an unexpected format.",
        ),
        "EPG konnte nicht geladen werden" => language.text(
            "EPG konnte nicht geladen werden",
            "Could not load the TV guide",
        ),
        "EPG fehlgeschlagen" => language.text("EPG fehlgeschlagen", "TV guide request failed"),
        "M3U-Playlist nicht erreichbar" => language.text(
            "M3U-Playlist nicht erreichbar",
            "Could not reach the M3U playlist",
        ),
        "M3U-Antwort konnte nicht gelesen werden." => language.text(
            "M3U-Antwort konnte nicht gelesen werden.",
            "Could not read the M3U response.",
        ),
        "Playlist enthält keine Sender. Bitte Link oder Datei prüfen." => language.text(
            "Playlist enthält keine Sender. Bitte Link oder Datei prüfen.",
            "The playlist contains no channels. Check the link or file.",
        ),
        "Die Wiedergabeliste enthält keine spielbaren Einträge." => language.text(
            "Die Wiedergabeliste enthält keine spielbaren Einträge.",
            "The playlist contains no playable entries.",
        ),
        "Der Anbieter hat keine gültige Liste geschickt." => language.text(
            "Der Anbieter hat keine gültige Liste geschickt.",
            "The provider did not send a valid list.",
        ),
        "Die Liste enthält keine gültigen Einträge." => language.text(
            "Die Liste enthält keine gültigen Einträge.",
            "The list contains no valid entries.",
        ),
        "Der Anbieter hat eine leere Liste geschickt." => language.text(
            "Der Anbieter hat eine leere Liste geschickt.",
            "The provider sent an empty list.",
        ),
        "Der Abruf der Kategorien hat zu lange gedauert." => language.text(
            "Der Abruf der Kategorien hat zu lange gedauert.",
            "Loading the categories took too long.",
        ),
        _ => message,
    }
}

/// Measure one catalogue stage. The report contains no URL, user or password —
/// only a stage name, a row count and a duration — so `DADO_DEBUG=1` logs are
/// safe to attach to a bug report.
async fn timed<T>(future: impl std::future::Future<Output = Result<T>>) -> (Result<T>, u64) {
    let started = Instant::now();
    let result = future.await;
    (
        result,
        started.elapsed().as_millis().min(u128::from(u64::MAX)) as u64,
    )
}

/// Turn a failed catalogue endpoint into a partial result plus a diagnostic.
///
/// This is the fix for the "first login only shows Live-TV" class of bugs: a
/// single slow or malformed VOD/Series endpoint used to abort the whole login
/// via `?`, so the user saw an error (or a half-empty library) and had to log
/// out and back in until all six requests happened to succeed. Every area is
/// now independent; a failed one is reported instead of wiping the others.
fn collect_area<T: Default>(
    (result, elapsed_ms): (Result<T>, u64),
    area: CatalogArea,
    issues: &mut Vec<CatalogIssue>,
) -> T {
    match result {
        Ok(value) => {
            log::debug!(
                "catalog[{}] ok in {}ms",
                area.label(crate::types::AppLanguage::De),
                elapsed_ms
            );
            value
        }
        Err(e) => {
            let message = e.to_string();
            log::debug!(
                "catalog[{}] failed in {}ms: {}",
                area.label(crate::types::AppLanguage::De),
                elapsed_ms,
                message
            );
            issues.push(CatalogIssue {
                area,
                message,
                elapsed_ms,
            });
            T::default()
        }
    }
}

async fn api_json<T: for<'de> Deserialize<'de>>(
    client: &Client,
    url: &str,
    stage: &str,
) -> Result<T> {
    let response = client
        .get(url)
        .send()
        .await
        .map_err(|e| {
            anyhow!(
                "{} konnte nicht geladen werden: {}",
                stage,
                network_error(&e)
            )
        })?
        .error_for_status()
        .map_err(|e| {
            anyhow!(
                "{} fehlgeschlagen: HTTP {}",
                stage,
                e.status().map(|s| s.as_u16()).unwrap_or(0)
            )
        })?;
    let bytes = response.bytes().await.map_err(|e| {
        anyhow!(
            "{} konnte nicht geladen werden: {}",
            stage,
            network_error(&e)
        )
    })?;
    parse_api_json(&bytes).ok_or_else(|| {
        anyhow!(
            "{}: Antwort des Anbieters hat ein unerwartetes Format.",
            stage
        )
    })
}

// Accept the UTF-8 marker without accepting arbitrary prefixes at login.
async fn panel_json<T: for<'de> Deserialize<'de>>(response: reqwest::Response) -> Option<T> {
    let bytes = response.bytes().await.ok()?;
    serde_json::from_slice(bytes.strip_prefix(b"\xEF\xBB\xBF").unwrap_or(&bytes)).ok()
}

/// Parse a panel reply leniently: some panels prefix a UTF-8 BOM or a PHP
/// notice before the JSON, which a strict parser rejects as a whole.
fn parse_api_json<T: for<'de> Deserialize<'de>>(bytes: &[u8]) -> Option<T> {
    if let Ok(v) = serde_json::from_slice(bytes) {
        return Some(v);
    }
    let bytes = bytes.strip_prefix(b"\xEF\xBB\xBF").unwrap_or(bytes);
    let start = bytes.iter().position(|b| matches!(b, b'[' | b'{'))?;
    serde_json::from_slice(&bytes[start..]).ok()
}

/// A catalogue list as panels really send it: a JSON array, an object keyed by
/// index (`{"0":{…},"1":{…}}`), or `null`/`{}` when empty. One broken
/// record is skipped instead of discarding the whole movie or series list.
struct Lenient<T>(Vec<T>);

/// Some panels send `title`/`id` instead of `name`/`stream_id`, many send both.
/// A serde alias rejects a record carrying both as a duplicate field, which
/// would empty the whole list, so the alternatives only fill what is missing.
fn alternative_fields(
    mut record: serde_json::Map<String, serde_json::Value>,
) -> serde_json::Map<String, serde_json::Value> {
    let missing = |value: Option<&serde_json::Value>| match value {
        None | Some(serde_json::Value::Null) => true,
        Some(serde_json::Value::String(text)) => matches!(text.trim(), "" | "0"),
        Some(value) => value.as_u64() == Some(0),
    };
    if missing(record.get("name")) {
        if let Some(title) = record.get("title").cloned() {
            record.insert("name".into(), title);
        }
    }
    if missing(record.get("stream_id")) && missing(record.get("series_id")) {
        if let Some(id) = record.get("id").cloned() {
            record.insert("stream_id".into(), id.clone());
            record.insert("series_id".into(), id);
        }
    }
    record
}

impl<'de, T: for<'a> Deserialize<'a>> Deserialize<'de> for Lenient<T> {
    fn deserialize<D: Deserializer<'de>>(d: D) -> std::result::Result<Self, D::Error> {
        let items = match serde_json::Value::deserialize(d)? {
            serde_json::Value::Array(items) => items,
            serde_json::Value::Object(map) => {
                if ["user_info", "error", "message"]
                    .iter()
                    .any(|key| map.contains_key(*key))
                {
                    return Err(serde::de::Error::custom(
                        "provider returned a status object",
                    ));
                }
                map.into_values().collect()
            }
            serde_json::Value::Null => Vec::new(),
            _ => return Err(serde::de::Error::custom("provider did not return a list")),
        };
        let empty = items.is_empty();
        let entries: Vec<_> = items
            .into_iter()
            .filter_map(|v| match v {
                serde_json::Value::Object(record) => {
                    serde_json::from_value(alternative_fields(record).into()).ok()
                }
                _ => None,
            })
            .collect();
        if !empty && entries.is_empty() {
            return Err(serde::de::Error::custom("list has no valid records"));
        }
        Ok(Lenient(entries))
    }
}

async fn api_list<T: for<'de> Deserialize<'de>>(
    client: &Client,
    url: &str,
    stage: &str,
    valid: impl Fn(&T) -> bool,
) -> Result<Vec<T>> {
    let response: serde_json::Value = api_json(client, url, stage).await?;
    let mut list = serde_json::from_value::<Lenient<T>>(response)
        .map_err(|_| anyhow!("{stage}: Der Anbieter hat keine gültige Liste geschickt."))?
        .0;
    if !list.is_empty() {
        list.retain(valid);
        anyhow::ensure!(
            !list.is_empty(),
            "{stage}: Die Liste enthält keine gültigen Einträge."
        );
    }
    Ok(list)
}

async fn recover_list<T: for<'de> Deserialize<'de>>(
    initial: Result<Vec<T>>,
    endpoint: (&Client, &str, &str),
    categories: &[CatX],
    valid: impl Fn(&T) -> bool,
    id: impl Fn(&T) -> u32,
    assign_category: impl Fn(&mut T, &str),
) -> Result<Vec<T>> {
    let (c, url, stage) = endpoint;
    if matches!(&initial, Ok(items) if !items.is_empty() || categories.is_empty()) {
        return initial;
    }
    let items = api_list(c, url, stage, &valid).await?;
    if !items.is_empty() || categories.is_empty() {
        return Ok(items);
    }
    // At most two requests at a time, and a single budget for the entire sweep.
    let deadline = tokio::time::Instant::now() + Duration::from_secs(20);
    let mut seen = std::collections::HashSet::new();
    let mut recovered = Vec::new();
    let mut error = None;
    let category_ids: Vec<_> = categories
        .iter()
        .map(|cat| cat.category_id.as_str())
        .filter(|id| seen.insert(*id))
        .take(64)
        .collect();
    let mut stream_ids = std::collections::HashSet::new();
    let valid = &valid;
    let fetch = |category: &str| {
        let url = format!("{url}&category_id={}", urlencode(category));
        async move { api_list(c, &url, stage, valid).await }
    };
    for pair in category_ids.chunks(2) {
        let request = async {
            match pair {
                [first, second] => {
                    let (a, b) = tokio::join!(fetch(first), fetch(second));
                    vec![a, b]
                }
                [only] => vec![fetch(only).await],
                _ => unreachable!(),
            }
        };
        let Ok(results) = tokio::time::timeout_at(deadline, request).await else {
            error = Some(anyhow!(
                "{stage}: Der Abruf der Kategorien hat zu lange gedauert."
            ));
            break;
        };
        for (result, category) in results.into_iter().zip(pair) {
            match result {
                Ok(items) => {
                    for mut item in items {
                        if stream_ids.insert(id(&item)) {
                            assign_category(&mut item, category);
                            recovered.push(item);
                        }
                    }
                }
                Err(reason) => error = Some(reason),
            }
        }
    }
    if recovered.is_empty() {
        Err(error
            .unwrap_or_else(|| anyhow!("{stage}: Der Anbieter hat eine leere Liste geschickt.")))
    } else {
        Ok(recovered)
    }
}

/// Sanitise a container extension coming from a provider.
///
/// Panels send `"mp4"`, `".mkv"`, `"MKV"`, `null` or an empty string. Building
/// `/movie/u/p/42.` (or worse, `/series/.../42.m3u8` for an `.mkv` episode)
/// is the single most common reason a title is listed but cannot be played.
/// Anything that is not a short alphanumeric suffix falls back to `fallback`.
pub fn stream_ext(raw: &str, fallback: &str) -> String {
    let clean = raw.trim().trim_start_matches('.').to_ascii_lowercase();
    let ok =
        !clean.is_empty() && clean.len() <= 8 && clean.bytes().all(|b| b.is_ascii_alphanumeric());
    if ok {
        clean
    } else {
        fallback.trim().trim_start_matches('.').to_ascii_lowercase()
    }
}

/// Build one Xtream live URL. Shared by the library loader and the settings
/// page so changing "Live-Format" takes effect without a new login.
pub fn live_stream_url(stream_base: &str, user: &str, pass: &str, id: u32, ext: &str) -> String {
    format!(
        "{}/live/{}/{}/{}.{}",
        stream_base.trim_end_matches('/'),
        urlencode(user),
        urlencode(pass),
        id,
        stream_ext(ext, "ts")
    )
}

/// Xtream panels usually Base64-encode EPG titles/descriptions.
fn decode_epg(s: &str) -> String {
    let t = s.trim();
    let looks_b64 = !t.is_empty()
        && t.len().is_multiple_of(4)
        && t.bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'+' || b == b'/' || b == b'=');
    if looks_b64 {
        if let Ok(bytes) = base64::engine::general_purpose::STANDARD.decode(t) {
            if let Ok(txt) = String::from_utf8(bytes) {
                return txt;
            }
        }
    }
    s.to_string()
}

#[derive(Deserialize)]
struct AuthResp {
    #[serde(default)]
    user_info: Option<AuthUser>,
    #[serde(default)]
    server_info: Option<ServerInfo>,
}
#[derive(Deserialize)]
struct AuthUser {
    #[serde(default, deserialize_with = "as_i64")]
    auth: i64,
}
#[derive(Deserialize)]
struct ServerInfo {
    #[serde(default, deserialize_with = "as_string")]
    url: String,
    #[serde(default, deserialize_with = "as_string")]
    https_port: String,
}

/// Returns the preferred base URL for building stream URLs.
/// Prefers the provider's https_port (many panels reject live streams over HTTP).
pub async fn xtream_login(host: &str, user: &str, pass: &str, timeout_s: u64) -> Result<String> {
    let base = normalize_host(host)?;
    let url = format!(
        "{}/player_api.php?username={}&password={}",
        base,
        urlencode(user),
        urlencode(pass)
    );
    let c = http_client(timeout_s);
    let resp = c
        .get(&url)
        .send()
        .await
        .map_err(|e| {
            anyhow!(
                "Verbindung zum Anbieter fehlgeschlagen: {}",
                network_error(&e)
            )
        })?
        .error_for_status()
        .map_err(|e| {
            anyhow!(
                "Anbieter-Login abgelehnt: HTTP {}",
                e.status().map(|s| s.as_u16()).unwrap_or(0)
            )
        })?;
    let v: AuthResp = panel_json(resp)
        .await
        .ok_or_else(|| anyhow!("Anbieter antwortet nicht im erwarteten Xtream-Format."))?;
    let auth = v.user_info.map(|u| u.auth).unwrap_or(0);
    if auth != 1 {
        return Err(anyhow!("Anmeldung fehlgeschlagen (auth={})", auth));
    }
    let mut stream_base = base.clone();
    // iOS (AVPlayer) and the Store build (VLC only) stay on the API's own
    // http base. The TLS stream port of many panels has an expired,
    // self-signed certificate for another host name; mpv plays it with
    // `tls-verify=no`, VLC refuses the handshake, so no channel started in
    // the Store build while the same stream plays over http.
    let tls_stream_port = !cfg!(any(
        target_os = "ios",
        all(windows, feature = "windows-store")
    ));
    if let Some(si) = v.server_info.filter(|_| tls_stream_port) {
        // Panels usually serve the API on plain HTTP but streams on a second,
        // TLS-only port. `server_protocol` says "http" even then (it describes
        // the API), so it must NOT be used to reject `https_port`. The stream
        // port commonly has a self-signed certificate - libmpv handles that
        // via `tls-verify=no` (see Settings::tls_verify / mpv::apply_tls_policy).
        let host_part = si.url.trim().trim_end_matches('/');
        let host_part = host_part
            .strip_prefix("https://")
            .or_else(|| host_part.strip_prefix("http://"))
            .unwrap_or(host_part);
        let https_port = si.https_port.trim();
        if !host_part.is_empty() && https_port.parse::<u16>().is_ok() && https_port != "0" {
            stream_base = format!("https://{}:{}", host_part, https_port);
        }
    }
    Ok(stream_base)
}

#[derive(Deserialize)]
struct CatX {
    #[serde(default, deserialize_with = "as_string")]
    category_id: String,
    #[serde(default, deserialize_with = "as_string")]
    category_name: String,
}
#[derive(Deserialize)]
struct ChanX {
    #[serde(default, deserialize_with = "as_u32")]
    num: u32,
    #[serde(default, deserialize_with = "as_string")]
    name: String,
    #[serde(default, deserialize_with = "as_u32")]
    stream_id: u32,
    #[serde(default, deserialize_with = "as_string")]
    stream_icon: String,
    #[serde(default, deserialize_with = "as_string")]
    category_id: String,
    #[serde(default, deserialize_with = "as_string")]
    epg_channel_id: String,
    /// A few panels expose the live container here. Live streams normally have
    /// no such field, which is why the URL format is a user setting.
    #[serde(default, deserialize_with = "as_string")]
    container_extension: String,
    #[serde(default, deserialize_with = "as_i64_opt")]
    added: Option<i64>,
}
#[derive(Deserialize)]
struct MovieX {
    #[serde(default, deserialize_with = "as_string")]
    stream_type: String,
    #[serde(default, deserialize_with = "as_string")]
    name: String,
    #[serde(default, deserialize_with = "as_u32")]
    stream_id: u32,
    #[serde(default, deserialize_with = "as_string")]
    category_id: String,
    #[serde(default, deserialize_with = "as_string")]
    cover: String,
    #[serde(default, deserialize_with = "as_string")]
    stream_icon: String,
    #[serde(default, deserialize_with = "as_string")]
    rating: String,
    #[serde(default, deserialize_with = "as_string")]
    container_extension: String,
    #[serde(default, deserialize_with = "as_string")]
    plot: String,
    #[serde(default, deserialize_with = "as_i64_opt")]
    added: Option<i64>,
}
#[derive(Deserialize)]
struct SeriesX {
    #[serde(default, deserialize_with = "as_string")]
    stream_type: String,
    #[serde(default, deserialize_with = "as_string")]
    name: String,
    #[serde(default, deserialize_with = "as_u32")]
    series_id: u32,
    #[serde(default, deserialize_with = "as_string")]
    category_id: String,
    #[serde(default, deserialize_with = "as_string")]
    cover: String,
    #[serde(default, deserialize_with = "as_string")]
    plot: String,
    #[serde(default, deserialize_with = "as_i64_opt")]
    added: Option<i64>,
    #[serde(default, deserialize_with = "as_string")]
    stream_icon: String,
    #[serde(default, deserialize_with = "as_i64_opt")]
    last_modified: Option<i64>,
    #[serde(default, deserialize_with = "as_string")]
    rating: String,
}

// The six catalogue areas are assembled step by step so that each failed
// endpoint can be recorded independently; a single struct literal would force
// all-or-nothing construction again.
#[allow(clippy::field_reassign_with_default)]
pub async fn xtream_load_library(
    host: &str,
    stream_base: &str,
    user: &str,
    pass: &str,
    timeout_s: u64,
    live_ext: &str,
) -> Result<Library> {
    let base = normalize_host(host)?;
    let sb = if stream_base.trim().is_empty() {
        base.clone()
    } else {
        stream_base.trim().to_string()
    };
    let c = http_client(timeout_s);
    let api = |action: &str| {
        format!(
            "{}/player_api.php?username={}&password={}&action={}",
            base,
            urlencode(user),
            urlencode(pass),
            action
        )
    };

    // Two waves of three concurrent requests. Six fully parallel calls can
    // trip the connection limit of cheap Xtream panels; six strictly serial
    // calls can burn six timeouts on a slow provider and make the very first
    // login look like it "only loaded Live-TV". Three at a time keeps the
    // first login short without hammering the panel.
    // Bind the URLs: `api()` returns an owned String, and a temporary inside
    // `join!` would be dropped before the future is polled.
    let url_live_cat = api("get_live_categories");
    let url_vod_cat = api("get_vod_categories");
    let url_ser_cat = api("get_series_categories");
    let url_live_streams = api("get_live_streams");
    let url_vod_streams = api("get_vod_streams");
    let url_series = api("get_series");

    let mut issues = Vec::new();
    let valid_category = |x: &CatX| !x.category_id.is_empty() && !x.category_name.is_empty();
    let (live_cat_r, vod_cat_r, ser_cat_r) = tokio::join!(
        timed(api_list(
            &c,
            &url_live_cat,
            "Live-Kategorien",
            valid_category
        )),
        timed(api_list(
            &c,
            &url_vod_cat,
            "Film-Kategorien",
            valid_category
        )),
        timed(api_list(
            &c,
            &url_ser_cat,
            "Serien-Kategorien",
            valid_category
        )),
    );
    let live_cat = collect_area(live_cat_r, CatalogArea::LiveCategories, &mut issues);
    let vod_cat = collect_area(vod_cat_r, CatalogArea::MovieCategories, &mut issues);
    let ser_cat = collect_area(ser_cat_r, CatalogArea::SeriesCategories, &mut issues);
    let valid_channel = |x: &ChanX| x.stream_id != 0 && !x.name.trim().is_empty();
    let valid_movie = |x: &MovieX| {
        x.stream_id != 0
            && !x.name.trim().is_empty()
            && (!matches!(
                x.stream_type.trim().to_ascii_lowercase().as_str(),
                "series" | "live"
            ) || (!x.container_extension.is_empty()
                && vod_cat.iter().any(|c| c.category_id == x.category_id)))
    };
    let valid_series = |x: &SeriesX| {
        x.series_id != 0
            && !x.name.trim().is_empty()
            && (!matches!(
                x.stream_type.trim().to_ascii_lowercase().as_str(),
                "movie" | "vod" | "live"
            ) || ser_cat.iter().any(|c| c.category_id == x.category_id))
    };
    let (channels_r, movies_r, series_r) = tokio::join!(
        timed(api_list(
            &c,
            &url_live_streams,
            "Senderliste",
            valid_channel
        )),
        timed(api_list(&c, &url_vod_streams, "Filmliste", valid_movie)),
        timed(api_list(&c, &url_series, "Serienliste", valid_series)),
    );
    // Retry alone, including missing lists from panels that only answer a
    // category-specific request. Recovery is sequential across catalogue areas.
    macro_rules! recover {
        ($result:expr,$url:expr,$stage:literal,$categories:expr,$valid:expr,$type:ty,$id:ident,$area:expr) => {{
            let (initial, first_ms) = $result;
            let (result, retry_ms) = timed(recover_list(
                initial,
                (&c, $url, $stage),
                $categories,
                $valid,
                |x: &$type| x.$id,
                |x: &mut $type, category| {
                    if x.category_id.is_empty() {
                        x.category_id = category.to_owned();
                    }
                },
            ))
            .await;
            collect_area((result, first_ms + retry_ms), $area, &mut issues)
        }};
    }
    let channels_x = recover!(
        channels_r,
        &url_live_streams,
        "Senderliste",
        &live_cat,
        valid_channel,
        ChanX,
        stream_id,
        CatalogArea::LiveStreams
    );
    let movies_x = recover!(
        movies_r,
        &url_vod_streams,
        "Filmliste",
        &vod_cat,
        valid_movie,
        MovieX,
        stream_id,
        CatalogArea::Movies
    );
    let series_x = recover!(
        series_r,
        &url_series,
        "Serienliste",
        &ser_cat,
        valid_series,
        SeriesX,
        series_id,
        CatalogArea::Series
    );

    let mut lib = Library::default();
    lib.live_categories = live_cat
        .into_iter()
        .map(|c| Category {
            id: c.category_id,
            name: c.category_name,
        })
        .collect();
    lib.vod_categories = vod_cat
        .into_iter()
        .map(|c| Category {
            id: c.category_id,
            name: c.category_name,
        })
        .collect();
    lib.series_categories = ser_cat
        .into_iter()
        .map(|c| Category {
            id: c.category_id,
            name: c.category_name,
        })
        .collect();

    lib.channels = channels_x
        .into_iter()
        .map(|x| {
            // A panel that explicitly says "m3u8"/"ts" wins over the global
            // setting; otherwise use the configured live format. Both are real
            // Xtream endpoints, but only one of them is enabled on many panels.
            let ext = stream_ext(&x.container_extension, live_ext);
            Channel {
                id: x.stream_id,
                num: x.num,
                added: x.added,
                name: x.name,
                logo: x.stream_icon,
                category_id: x.category_id,
                epg_channel_id: x.epg_channel_id,
                stream_url: format!(
                    "{}/live/{}/{}/{}.{}",
                    sb,
                    urlencode(user),
                    urlencode(pass),
                    x.stream_id,
                    ext
                ),
                // Xtream's live list has no radio flag; M3U is the only source.
                radio: false,
            }
        })
        .collect();

    lib.movies = movies_x
        .into_iter()
        .map(|x| VodMovie {
            id: x.stream_id,
            name: x.name,
            cover: if !x.cover.is_empty() {
                x.cover
            } else {
                x.stream_icon
            },
            category_id: x.category_id,
            rating: x.rating,
            added: x.added,
            container_extension: stream_ext(&x.container_extension, "mp4"),
            stream_url: format!(
                "{}/movie/{}/{}/{}.{}",
                sb,
                urlencode(user),
                urlencode(pass),
                x.stream_id,
                stream_ext(&x.container_extension, "mp4")
            ),
            plot: x.plot,
        })
        .collect();

    lib.series = series_x
        .into_iter()
        .map(|x| Series {
            id: x.series_id,
            name: x.name,
            added: x.added.or(x.last_modified),
            cover: if x.cover.is_empty() {
                x.stream_icon
            } else {
                x.cover
            },
            category_id: x.category_id,
            plot: x.plot,
            rating: x.rating,
        })
        .collect();

    lib.stream_base = sb;
    lib.catalog_issues = issues;
    // Authentication already succeeded in `xtream_login` before this call. Even
    // if every endpoint failed, show the (empty) library with an explicit
    // error + refresh instead of trapping the user on the login screen.
    lib.loaded = true;
    log::debug!(
        "catalog ready: live={} movies={} series={} failed_areas={}",
        lib.channels.len(),
        lib.movies.len(),
        lib.series.len(),
        lib.catalog_issues.len()
    );
    Ok(lib)
}

#[derive(Deserialize)]
struct SeriesInfo {
    #[serde(default)]
    info: serde_json::Value,
    #[serde(default, deserialize_with = "season_map")]
    episodes: std::collections::HashMap<String, Vec<EpInfo>>,
}

/// `episodes` is normally `{"1":[…],"2":[…]}`, but PHP panels whose seasons
/// start at 0 send an array of arrays, and empty series send `[]` or `null`.
/// A strict map made the whole series show no episodes.
fn season_map<'de, D>(
    d: D,
) -> std::result::Result<std::collections::HashMap<String, Vec<EpInfo>>, D::Error>
where
    D: Deserializer<'de>,
{
    let seasons: Vec<(String, serde_json::Value)> = match serde_json::Value::deserialize(d)? {
        serde_json::Value::Object(map) => map.into_iter().collect(),
        serde_json::Value::Array(list) => list.into_iter().map(|v| (String::new(), v)).collect(),
        _ => Vec::new(),
    };
    let mut out = std::collections::HashMap::new();
    for (index, (key, value)) in seasons.into_iter().enumerate() {
        let episodes: Vec<EpInfo> = Lenient::<EpInfo>::deserialize(value)
            .map(|l| l.0)
            .unwrap_or_default();
        if episodes.is_empty() {
            continue;
        }
        // Array form has no season key; the episode's own `season` field is
        // used then (see `episodes_from_info`). Keep keys unique.
        let key = if key.is_empty() {
            format!("#{index}")
        } else {
            key
        };
        out.insert(key, episodes);
    }
    Ok(out)
}
#[derive(Deserialize)]
struct EpInfo {
    #[serde(default)]
    info: serde_json::Value,
    #[serde(default, deserialize_with = "as_u32")]
    id: u32,
    #[serde(default, deserialize_with = "as_string")]
    title: String,
    /// Some panels repeat the season here. The `episodes` map key is the
    /// authoritative value; this is only a fallback.
    #[serde(default, deserialize_with = "as_string")]
    season: String,
    /// Xtream calls the episode number `episode_num`, not `episode`. Reading
    /// only `episode` made every episode "Folge 0" and sorted them all into
    /// one bucket on real panels.
    #[serde(default, deserialize_with = "as_string")]
    episode_num: String,
    /// A few panels use the shorter name.
    #[serde(default, deserialize_with = "as_string")]
    episode: String,
    #[serde(default, deserialize_with = "as_string")]
    container_extension: String,
}

/// First integer anywhere in a string, used only as a last resort for the
/// episode number when a panel omits both numeric fields.
fn first_number(s: &str) -> u32 {
    let mut digits = String::new();
    for c in s.chars() {
        if c.is_ascii_digit() {
            digits.push(c);
        } else if !digits.is_empty() {
            break;
        }
    }
    digits.parse().unwrap_or(0)
}

pub async fn xtream_series_info(
    host: &str,
    stream_base: &str,
    user: &str,
    pass: &str,
    series_id: u32,
    timeout_s: u64,
) -> Result<(Vec<Episode>, TitleInfo)> {
    let base = normalize_host(host)?;
    let sb = if stream_base.trim().is_empty() {
        base.clone()
    } else {
        stream_base.trim().to_string()
    };
    let url = format!(
        "{}/player_api.php?username={}&password={}&action=get_series_info&series_id={}",
        base,
        urlencode(user),
        urlencode(pass),
        series_id
    );
    let c = http_client(timeout_s);
    // Same credential-safe error path as the library loader: a bare `?` here
    // used to bubble a reqwest error whose Display contains the full URL,
    // including username and password, into the UI.
    let info: SeriesInfo = api_json(&c, &url, "Serien-Episoden").await?;
    Ok((
        episodes_from_info(&info, series_id, &sb, user, pass),
        movie_info(&info.info),
    ))
}

/// Description, year and wide artwork of one film.
pub async fn xtream_movie_info(
    host: &str,
    user: &str,
    pass: &str,
    movie_id: u32,
    timeout_s: u64,
) -> Result<TitleInfo> {
    let url = format!(
        "{}/player_api.php?username={}&password={}&action=get_vod_info&vod_id={}",
        normalize_host(host)?,
        urlencode(user),
        urlencode(pass),
        movie_id
    );
    let answer: serde_json::Value =
        api_json(&http_client(timeout_s), &url, "Film-Informationen").await?;
    Ok(movie_info(&answer["info"]))
}

fn web_address(raw: &str) -> Option<reqwest::Url> {
    let raw = raw.trim();
    if raw
        .chars()
        .any(|c| c.is_whitespace() || c.is_control() || c == '\\')
        || !raw
            .split_once("://")
            .is_some_and(|(_, rest)| !rest.starts_with('/'))
    {
        return None;
    }
    reqwest::Url::parse(raw).ok().filter(|url| {
        matches!(url.scheme(), "http" | "https")
            && url.has_host()
            && url.username().is_empty()
            && url.password().is_none()
    })
}

fn cast_members(value: &serde_json::Value) -> Vec<CastMember> {
    let mut members = Vec::new();
    let mut seen = std::collections::HashSet::new();
    let mut add = |name: &str, item: &serde_json::Value| {
        let name = name.trim();
        if name.is_empty() || !seen.insert(name.to_lowercase()) {
            return false;
        }
        let role = ["character", "role"]
            .iter()
            .filter_map(|key| item[*key].as_str())
            .map(str::trim)
            .find(|s| !s.is_empty())
            .unwrap_or_default();
        let photo = ["profile_path", "image", "photo"]
            .iter()
            .filter_map(|key| item[*key].as_str())
            .find_map(web_address)
            .map(String::from);
        members.push(CastMember {
            name: name.to_owned(),
            role: role.to_owned(),
            photo,
            credit: None,
        });
        members.len() == 20
    };
    if let Some(text) = value.as_str() {
        for name in text.split(',') {
            if add(name, value) {
                break;
            }
        }
    } else if let Some(list) = value.as_array() {
        for item in list {
            if let Some(name) = item.as_str().or_else(|| item["name"].as_str()) {
                if add(name, item) {
                    break;
                }
            }
        }
    }
    members
}

fn movie_info(info: &serde_json::Value) -> TitleInfo {
    let mut cast = cast_members(&info["cast"]);
    if cast.is_empty() {
        cast = cast_members(&info["actors"]);
    }
    TitleInfo {
        cast: cast.into(),
        tmdb: ["tmdb_id", "tmdb"]
            .iter()
            .filter_map(|key| {
                let v = &info[*key];
                v.as_str()
                    .map(str::to_owned)
                    .or_else(|| v.as_u64().map(|n| n.to_string()))
            })
            .find(|s| {
                !s.is_empty()
                    && s.len() <= 9
                    && !s.starts_with('0')
                    && s.bytes().all(|b| b.is_ascii_digit())
            })
            .or_else(|| Some(String::new())),
        ..title_info(info)
    }
}

pub(crate) type People = std::collections::HashMap<String, Option<(String, String)>>;

/// Reads the response from `{connect-api}/people.json`.
pub(crate) fn read_people(data: &serde_json::Value, requested: &[String]) -> People {
    let mut out = std::collections::HashMap::with_capacity(requested.len());
    let people = data.get("people").and_then(|v| v.as_object());
    for name in requested {
        let found = people.and_then(|map| map.get(name)).and_then(|entry| {
            let photo = entry
                .get("photo")
                .and_then(|v| v.as_str())
                .and_then(web_address)?;
            let credit = entry
                .get("credit")
                .and_then(|v| v.as_str())
                .map(|s| s.trim().chars().take(100).collect::<String>())
                .unwrap_or_default();
            Some((photo.to_string(), credit))
        });
        out.insert(name.clone(), found);
    }
    out
}

/// Looks up free portraits for cast names on Dado Connect. Only names are sent.
pub(crate) async fn fetch_people(names: &[String]) -> Result<People, ()> {
    if names.is_empty() {
        return Ok(std::collections::HashMap::new());
    }
    let base = facts_base()?;
    let mut url = reqwest::Url::parse(&format!("{base}/people.json")).map_err(|_| ())?;
    {
        let mut query = url.query_pairs_mut();
        for name in names.iter().take(20) {
            query.append_pair("n", name);
        }
    }
    Ok(read_people(&fetch_facts(url).await?, names))
}

fn facts_base() -> Result<String, ()> {
    let v: serde_json::Value =
        serde_json::from_str(include_str!("../connect/public-config.json")).map_err(|_| ())?;
    Ok(v["apiUrl"]
        .as_str()
        .ok_or(())?
        .trim_end_matches('/')
        .to_owned())
}

async fn fetch_facts(url: reqwest::Url) -> Result<serde_json::Value, ()> {
    let client = reqwest::Client::builder()
        .https_only(true)
        .redirect(reqwest::redirect::Policy::none())
        .timeout(std::time::Duration::from_secs(12))
        .build()
        .map_err(|_| ())?;
    let mut response = client.get(url).send().await.map_err(|_| ())?;
    if !response.status().is_success() {
        return Err(());
    }
    let mut bytes = Vec::new();
    while let Some(chunk) = response.chunk().await.map_err(|_| ())? {
        if bytes.len() + chunk.len() > 256 * 1024 {
            return Err(());
        }
        bytes.extend_from_slice(&chunk);
    }
    serde_json::from_slice(&bytes).map_err(|_| ())
}

pub(crate) async fn online_facts(
    series: bool,
    tmdb: &str,
    (name, year): (&str, &str),
    info: &mut TitleInfo,
) -> Result<(), ()> {
    let mut url = reqwest::Url::parse(&format!("{}/title.json", facts_base()?)).map_err(|_| ())?;
    title_query(&mut url, series, tmdb, (name, year), info);
    merge_facts(info, &fetch_facts(url).await?);
    Ok(())
}

/// Most series come without a number. Year and cast tell titles of the same name apart.
fn title_query(
    url: &mut reqwest::Url,
    series: bool,
    tmdb: &str,
    (name, year): (&str, &str),
    info: &TitleInfo,
) {
    let mut query = url.query_pairs_mut();
    query.append_pair("k", if series { "series" } else { "vod" });
    if !tmdb.is_empty() {
        query.append_pair("t", tmdb);
        return;
    }
    query.append_pair("q", name);
    query.append_pair(
        "y",
        if info.year.is_empty() {
            year
        } else {
            &info.year
        },
    );
    for person in info.cast.iter().take(5) {
        query.append_pair("c", &person.name);
    }
}

/// One title of an IMDb list with its names in the languages of the app.
#[derive(Debug, Default)]
pub struct ChartTitle {
    pub year: i64,
    pub names: Vec<String>,
}

/// What IMDb rates best and what is popular there right now.
#[derive(Debug, Default)]
pub struct Charts {
    pub top: Vec<ChartTitle>,
    pub popular: Vec<ChartTitle>,
}

/// Films and series. The question says nothing about the viewer.
pub(crate) async fn charts() -> Result<[Charts; 2], ()> {
    let read = |list: &serde_json::Value| -> Vec<ChartTitle> {
        let entries = list.as_array().into_iter().flatten().take(250);
        entries
            .map(|entry| ChartTitle {
                year: entry["year"].as_i64().unwrap_or(0),
                names: entry["names"]
                    .as_array()
                    .into_iter()
                    .flatten()
                    .take(12)
                    .filter_map(|name| Some(name.as_str()?.to_owned()))
                    .collect(),
            })
            .collect()
    };
    let base = facts_base()?;
    let mut lists = Vec::new();
    for kind in ["vod", "series"] {
        let url = reqwest::Url::parse(&format!("{base}/charts.json?k={kind}")).map_err(|_| ())?;
        let data = fetch_facts(url).await?;
        lists.push(Charts {
            top: read(&data["top"]),
            popular: read(&data["popular"]),
        });
    }
    lists.try_into().map_err(|_| ())
}

pub(crate) type EpisodePictures = std::collections::HashMap<u32, String>;

/// Scenes of one season from IMDb, by episode number.
pub(crate) async fn episode_pictures(imdb: &str, season: u32) -> Result<EpisodePictures, ()> {
    let mut url =
        reqwest::Url::parse(&format!("{}/episodes.json", facts_base()?)).map_err(|_| ())?;
    url.query_pairs_mut()
        .append_pair("i", imdb)
        .append_pair("s", &season.to_string());
    Ok(read_episode_pictures(&fetch_facts(url).await?))
}

fn read_episode_pictures(data: &serde_json::Value) -> EpisodePictures {
    let pictures = data["pictures"].as_object();
    pictures
        .into_iter()
        .flatten()
        .filter_map(|(number, url)| {
            let url = web_address(url.as_str()?).filter(|url| url.scheme() == "https")?;
            Some((number.parse().ok()?, url.into()))
        })
        .collect()
}

/// Other servers of the providers send 4K scenes and stamp-sized previews, or nothing at all.
pub(crate) fn sharp_art(url: &str) -> bool {
    url.contains("//image.tmdb.org/")
}

fn merge_facts(info: &mut TitleInfo, data: &serde_json::Value) {
    let https = |v: &serde_json::Value| {
        v.as_str()
            .and_then(web_address)
            .filter(|url| url.scheme() == "https")
            .map(String::from)
    };
    info.trailer = https(&data["trailer"]);
    if !sharp_art(&info.backdrop) {
        if let Some(scene) = https(&data["backdrop"]) {
            info.backdrop = scene;
        }
    }
    if let Some(r) = data["rating"].as_f64().filter(|r| *r > 0.0 && *r <= 10.0) {
        info.rating = r.to_string();
    }
    if info.year.is_empty() {
        if let Some(year) = data["year"].as_u64().filter(|y| (1880..2100).contains(y)) {
            info.year = year.to_string();
        }
    }
    info.imdb = data["imdb"]
        .as_str()
        .filter(|id| {
            id.strip_prefix("tt")
                .is_some_and(|n| n.len() <= 12 && n.bytes().all(|b| b.is_ascii_digit()))
        })
        .unwrap_or_default()
        .to_owned();
    let mut cast = cast_members(&data["cast"]);
    for member in &mut cast {
        member.photo = member.photo.take().filter(|s| s.starts_with("https://"));
    }
    let photos = |list: &[CastMember]| list.iter().filter(|m| m.photo.is_some()).count();
    if info.cast.is_empty() || photos(&cast) > photos(&info.cast) {
        info.cast = cast.into();
    }
}

/// Panels name the same fact differently and mix texts, numbers and lists.
fn title_info(info: &serde_json::Value) -> TitleInfo {
    let text = |names: &[&str]| -> String {
        names
            .iter()
            .find_map(|name| match &info[*name] {
                serde_json::Value::String(value) if !value.trim().is_empty() => {
                    Some(value.trim().to_owned())
                }
                serde_json::Value::Number(value) => Some(value.to_string()),
                _ => None,
            })
            .unwrap_or_default()
    };
    let date = text(&["releasedate", "releaseDate", "release_date", "year"]);
    let year = date
        .split(|c: char| !c.is_ascii_digit())
        .find(|part| part.len() == 4 && (part.starts_with("19") || part.starts_with("20")))
        .unwrap_or_default()
        .to_owned();
    let genre = text(&["genre"])
        .split([',', '/', '|'])
        .map(str::trim)
        .filter(|part| !part.is_empty())
        .take(2)
        .collect::<Vec<_>>()
        .join(", ");
    let seconds = text(&["duration_secs"]).parse::<f64>().unwrap_or(0.0);
    let clock = text(&["duration"]);
    let mut clock = clock.split(':').map(|part| part.trim().parse::<u32>());
    let minutes = match (clock.next(), clock.next()) {
        _ if seconds >= 60.0 => (seconds / 60.0).round() as u32,
        (Some(Ok(hours)), Some(Ok(minutes))) => hours.saturating_mul(60).saturating_add(minutes),
        _ => text(&["episode_run_time"]).parse().unwrap_or(0),
    };
    let image = |value: &serde_json::Value| {
        value
            .as_str()
            .map(str::trim)
            .filter(|url| url.starts_with("http://") || url.starts_with("https://"))
            .map(str::to_owned)
    };
    let backdrop = match &info["backdrop_path"] {
        serde_json::Value::Array(list) => list.iter().find_map(image),
        value => image(value),
    };
    TitleInfo {
        year,
        genre,
        minutes: if minutes < 1000 { minutes } else { 0 },
        rating: text(&["rating"]),
        plot: text(&["plot", "description"]),
        backdrop: backdrop.unwrap_or_default(),
        ..Default::default()
    }
}

/// Pure conversion so the Xtream `get_series_info` shape can be tested without
/// a network call. Kept separate from the async loader for exactly that reason.
fn episodes_from_info(
    info: &SeriesInfo,
    series_id: u32,
    sb: &str,
    user: &str,
    pass: &str,
) -> Vec<Episode> {
    let mut out = Vec::new();
    for (season_key, eps) in &info.episodes {
        let key_season = season_key.trim().parse::<u32>().ok();
        for e in eps {
            if e.id == 0 {
                continue;
            }
            let season = key_season
                .or_else(|| e.season.trim().parse::<u32>().ok())
                .unwrap_or(0);
            let episode = e
                .episode_num
                .trim()
                .parse::<u32>()
                .ok()
                .or_else(|| e.episode.trim().parse::<u32>().ok())
                .unwrap_or_else(|| first_number(&e.title));
            // Episodes are files, not HLS playlists. Hardcoding `.m3u8` here
            // was the reason "Filme gehen, Serien nicht" — the same stream
            // base works, but the extension did not exist on the panel.
            let ext = stream_ext(&e.container_extension, "mp4");
            out.push(Episode {
                preview: e
                    .info
                    .get("movie_image")
                    .and_then(serde_json::Value::as_str)
                    .unwrap_or_default()
                    .to_string(),
                id: e.id,
                series_id,
                season,
                episode,
                title: e.title.clone(),
                container_extension: ext.clone(),
                stream_url: format!(
                    "{}/series/{}/{}/{}.{}",
                    sb.trim_end_matches('/'),
                    urlencode(user),
                    urlencode(pass),
                    e.id,
                    ext
                ),
            });
        }
    }
    out.sort_by_key(|a| (a.season, a.episode, a.id));
    out
}

#[derive(Deserialize)]
struct EpgResp {
    #[serde(default)]
    epg_listings: Vec<EpgRow>,
}
#[derive(Deserialize)]
#[serde(untagged)]
enum EpgRow {
    Programme(EpgX),
    Invalid(serde::de::IgnoredAny),
}
#[derive(Deserialize)]
struct EpgX {
    #[serde(default, deserialize_with = "as_string")]
    title: String,
    #[serde(default, deserialize_with = "as_string")]
    description: String,
    #[serde(default, deserialize_with = "as_string")]
    start_timestamp: String,
    #[serde(default, deserialize_with = "as_string")]
    stop_timestamp: String,
    #[serde(default, deserialize_with = "as_string")]
    start: String,
    #[serde(default, deserialize_with = "as_string")]
    end: String,
}
fn epg_time(stamp: &str, date: &str) -> Option<i64> {
    use chrono::TimeZone;
    stamp
        .parse::<i64>()
        .ok()
        .filter(|n| (1..10_000_000_000).contains(n))
        .or_else(|| {
            if let Ok(date) = chrono::DateTime::parse_from_rfc3339(date) {
                return Some(date.timestamp());
            }
            let local = chrono::NaiveDateTime::parse_from_str(date, "%Y-%m-%d %H:%M:%S").ok()?;
            chrono::Local
                .from_local_datetime(&local)
                .earliest()
                .map(|t| t.timestamp())
        })
}

async fn xtream_epg_action(
    host: &str,
    user: &str,
    pass: &str,
    action: &str,
    stream_id: u32,
    client: &Client,
    since: i64,
) -> Result<Vec<EpgEntry>> {
    let base = normalize_host(host)?;
    let url = format!(
        "{}/player_api.php?username={}&password={}&action={}&stream_id={}",
        base,
        urlencode(user),
        urlencode(pass),
        action,
        stream_id
    );
    // Never propagate `reqwest::Error` directly here: its Display includes the
    // full request URL, which carries `username=` and `password=` in the query.
    // The same rule as `api_json` applies — diagnose by kind, never echo the URL.
    let response = client
        .get(&url)
        .send()
        .await
        .map_err(|e| anyhow!("EPG konnte nicht geladen werden: {}", network_error(&e)))?
        .error_for_status()
        .map_err(|e| {
            anyhow!(
                "EPG fehlgeschlagen: HTTP {}",
                e.status().map(|s| s.as_u16()).unwrap_or(0)
            )
        })?;
    let resp: EpgResp = panel_json(response)
        .await
        .ok_or_else(|| anyhow!("EPG: Antwort des Anbieters hat ein unerwartetes Format."))?;
    Ok(resp
        .epg_listings
        .into_iter()
        .filter_map(|entry| {
            let EpgRow::Programme(e) = entry else {
                return None;
            };
            let start = epg_time(&e.start_timestamp, &e.start)?;
            let end = epg_time(&e.stop_timestamp, &e.end)?;
            (start > 0 && end > start && end >= since).then(|| EpgEntry {
                title: decode_epg(&e.title),
                description: decode_epg(&e.description),
                start,
                end,
            })
        })
        .collect())
}

pub(crate) async fn sport_epg(
    profile: &Profile,
    id: u32,
    client: &Client,
) -> Result<Vec<EpgEntry>> {
    let now = chrono::Utc::now().timestamp();
    let load = |action| {
        xtream_epg_action(
            &profile.host,
            &profile.username,
            &profile.password,
            action,
            id,
            client,
            now - 4 * 86400,
        )
    };
    let mut table = load("get_simple_data_table").await.unwrap_or_default();
    table.sort_by_key(|row| row.start);
    let until = table.last().map_or(0, |row| row.end);
    if until <= now + 86400 {
        match load("get_short_epg&limit=40").await {
            Ok(mut short) => {
                short.sort_by_key(|row| row.start);
                table.extend(short.into_iter().filter(|row| row.start >= until));
            }
            Err(error) if table.is_empty() => return Err(error),
            Err(_) => {}
        }
    }
    Ok(table)
}

/// Playlists share one guide. Only retain requested, unlocked channels and the
/// same 48-hour window as the TV client. Never resolve DTDs or external entities.
type XmlGuide = std::collections::HashMap<String, Vec<EpgEntry>>;
pub(crate) async fn sport_xmltv(
    url: &str,
    timeout: u64,
    ids: &std::collections::HashSet<&str>,
    now: i64,
) -> Result<XmlGuide, ()> {
    let mut response = http_client(timeout)
        .get(url)
        .timeout(Duration::from_secs(timeout.clamp(10, 60)))
        .send()
        .await
        .map_err(|_| ())?
        .error_for_status()
        .map_err(|_| ())?;
    let mut bytes = Vec::new();
    while let Some(chunk) = response.chunk().await.map_err(|_| ())? {
        if bytes.len() + chunk.len() > 30_000_000 {
            return Err(());
        }
        bytes.extend_from_slice(&chunk);
    }
    parse_xmltv(std::str::from_utf8(&bytes).map_err(|_| ())?, ids, now)
}
fn xmltv_time(value: &str) -> Option<i64> {
    let value = value.trim();
    let split = value
        .find(|c: char| !c.is_ascii_digit())
        .unwrap_or(value.len());
    let format = match split {
        12 => "%Y%m%d%H%M",
        14 => "%Y%m%d%H%M%S",
        _ => return None,
    };
    let date = chrono::NaiveDateTime::parse_from_str(&value[..split], format).ok()?;
    let zone = value[split..].trim();
    let offset = match zone.as_bytes() {
        b"" | b"Z" => 0,
        [sign @ (b'+' | b'-'), ..]
            if zone.len() == 5 && zone[1..].bytes().all(|c| c.is_ascii_digit()) =>
        {
            let h = zone[1..3].parse::<i64>().ok()?;
            let m = zone[3..].parse::<i64>().ok()?;
            if h > 23 || m >= 60 {
                return None;
            }
            (h * 3600 + m * 60) * if *sign == b'+' { 1 } else { -1 }
        }
        _ => return None,
    };
    Some(date.and_utc().timestamp() - offset)
}
fn xml_text(value: &str) -> String {
    let mut text = String::new();
    let mut rest = value;
    while let Some((before, next)) = rest.split_once('&') {
        text.push_str(before);
        let Some((entity, tail)) = next.split_once(';') else {
            text.push('&');
            text.push_str(next);
            return text;
        };
        let ch = match entity {
            "amp" => Some('&'),
            "lt" => Some('<'),
            "gt" => Some('>'),
            "apos" => Some('\''),
            "quot" => Some('"'),
            _ => entity
                .strip_prefix("#x")
                .and_then(|n| u32::from_str_radix(n, 16).ok())
                .or_else(|| entity.strip_prefix('#')?.parse().ok())
                .and_then(char::from_u32),
        };
        if let Some(c) = ch {
            text.push(c);
        } else {
            text.push('&');
            text.push_str(entity);
            text.push(';');
        }
        rest = tail;
    }
    text.push_str(rest);
    text
}
fn parse_xmltv(
    mut xml: &str,
    ids: &std::collections::HashSet<&str>,
    now: i64,
) -> Result<XmlGuide, ()> {
    let mut guide = XmlGuide::new();
    let mut in_tv = false;
    let mut current = None;
    let mut field = "";
    while let Some((body, tag)) = xml.split_once('<') {
        if let Some((_, ref mut entry)) = current {
            let entry: &mut EpgEntry = entry;
            match field {
                "title" => entry.title.push_str(&xml_text(body)),
                "desc" => entry.description.push_str(&xml_text(body)),
                _ => {}
            }
        }
        if let Some(comment) = tag.strip_prefix("!--") {
            xml = comment.split_once("-->").ok_or(())?.1;
            continue;
        }
        if let Some(data) = tag.strip_prefix("![CDATA[") {
            let (literal, tail) = data.split_once("]]>").ok_or(())?;
            if let Some((_, ref mut e)) = current {
                match field {
                    "title" => e.title.push_str(literal),
                    "desc" => e.description.push_str(literal),
                    _ => {}
                }
            }
            xml = tail;
            continue;
        }
        let (tag, tail) = tag.split_once('>').ok_or(())?;
        xml = tail;
        let (name, mut attrs) = tag.split_once(char::is_whitespace).unwrap_or((tag, ""));
        match name {
            "tv" => in_tv = true,
            "/tv" if in_tv && current.is_none() => {
                for list in guide.values_mut() {
                    list.sort_by_key(|r| r.start);
                }
                return Ok(guide);
            }
            "programme" if in_tv => {
                let (mut id, mut start, mut end) = (String::new(), None, None);
                while let Some((key, value)) = attrs.trim_start().split_once('=') {
                    let value = value.trim_start();
                    let quote = value
                        .chars()
                        .next()
                        .filter(|c| matches!(c, '\'' | '"'))
                        .ok_or(())?;
                    let (value, rest) = value[1..].split_once(quote).ok_or(())?;
                    attrs = rest;
                    match key.trim_end() {
                        "channel" => id = xml_text(value),
                        "start" => start = xmltv_time(value),
                        "stop" => end = xmltv_time(value),
                        _ => {}
                    }
                }
                field = "";
                current = None;
                if let (Some(start), Some(end)) = (start, end) {
                    if end > now
                        && end > start
                        && start <= now + 172800
                        && ids.contains(id.as_str())
                        && guide.get(&id).is_none_or(|rows| rows.len() < 100)
                    {
                        current = Some((
                            id,
                            EpgEntry {
                                start,
                                end,
                                title: String::new(),
                                description: String::new(),
                            },
                        ));
                    }
                }
            }
            "title" | "desc" if !tag.ends_with('/') => {
                if let Some((_, e)) = &current {
                    if (name == "title" && e.title.is_empty())
                        || (name == "desc" && e.description.is_empty())
                    {
                        field = name;
                    }
                }
            }
            "/title" | "/desc" => field = "",
            "/programme" => {
                if let Some((id, e)) = current.take() {
                    guide.entry(id).or_default().push(e);
                }
                field = "";
            }
            _ => {}
        }
    }
    Err(())
}

pub async fn xtream_short_epg(
    host: &str,
    user: &str,
    pass: &str,
    stream_id: u32,
    timeout_s: u64,
) -> Result<Vec<EpgEntry>> {
    xtream_epg_action(
        host,
        user,
        pass,
        "get_short_epg",
        stream_id,
        &http_client(timeout_s),
        0,
    )
    .await
}

/// Full schedule where the Xtream portal implements the commonly available
/// get_simple_data_table action. Portals without it fall back to short EPG.
pub async fn xtream_full_epg(
    host: &str,
    user: &str,
    pass: &str,
    stream_id: u32,
    timeout_s: u64,
) -> Result<Vec<EpgEntry>> {
    xtream_epg_action(
        host,
        user,
        pass,
        "get_simple_data_table",
        stream_id,
        &http_client(timeout_s),
        0,
    )
    .await
}

// ---------- M3U ----------

pub async fn m3u_load(url: &str, file: &str, timeout_s: u64) -> Result<Library> {
    let content = if !file.is_empty() {
        std::fs::read_to_string(file)?
    } else {
        // Users paste M3U links without a scheme ("provider.eu/get.php?…").
        // Without this, reqwest fails with "relative URL without a base" and
        // the login screen just shows an error — it looks like the link is
        // broken. Also surface HTTP 404/401 pages instead of quietly parsing
        // their HTML into an empty library.
        let url = normalize_host(url)?;
        let c = http_client(timeout_s);
        let response = c
            .get(&url)
            .send()
            .await
            .map_err(|e| anyhow!("M3U-Playlist nicht erreichbar: {}", network_error(&e)))?
            .error_for_status()
            .map_err(|e| {
                anyhow!(
                    "M3U-Server antwortet mit HTTP {}.",
                    e.status().map(|s| s.as_u16()).unwrap_or(0)
                )
            })?;
        response
            .text()
            .await
            .map_err(|_| anyhow!("M3U-Antwort konnte nicht gelesen werden."))?
    };
    let lib = parse_m3u(&content);
    if lib.channels.is_empty() && lib.movies.is_empty() && lib.series.is_empty() {
        return Err(anyhow!(
            "Die Wiedergabeliste enthält keine spielbaren Einträge."
        ));
    }
    Ok(lib)
}

pub fn parse_m3u(content: &str) -> Library {
    let mut lib = Library::default();
    let mut name: Option<String> = None;
    let mut logo: Option<String> = None;
    let mut group: Option<String> = None;
    let mut radio = false;
    let mut epg_id = String::new();
    let mut expecting_url = false;
    let mut id = 0u32;
    let mut shows = std::collections::HashMap::new();

    for raw in content.strip_prefix('\u{feff}').unwrap_or(content).lines() {
        let line = raw.trim();
        if line.starts_with("#EXTM3U") {
            lib.m3u_guide = parse_extinf(line).4.filter(|url| !url.is_empty());
        } else if line.starts_with("#EXTINF") {
            let (n, l, g, r, epg) = parse_extinf(line);
            epg_id = epg.unwrap_or_default();
            name = Some(n);
            logo = l;
            group = g;
            radio = r;
            expecting_url = true;
        } else if line.starts_with('#') {
            // comment / directive -> reset expectation if it was a different tag
            expecting_url = false;
        } else if !line.is_empty() {
            // Two legal M3U shapes: "#EXTINF …" followed by the stream URL, and
            // a bare list of stream URLs (a plain .m3u with no metadata at all).
            // The old parser silently dropped the second shape, so pasting such
            // a link looked like "nothing happens": the app logged in with an
            // empty library and no error. Only accept something URL-shaped when
            // there was no EXTINF, so an HTML error page is not turned into a
            // list of junk channels.
            if !expecting_url && !looks_like_stream_url(line) {
                continue;
            }
            id += 1;
            let display = name
                .take()
                .filter(|n| !n.is_empty())
                .unwrap_or_else(|| bare_channel_name(line));
            let epg_channel_id = std::mem::take(&mut epg_id);
            let group = group.take();
            let logo = logo.take().unwrap_or_default();
            let is_radio = std::mem::take(&mut radio);
            expecting_url = false;
            let path = line.split(['?', '#']).next().unwrap_or(line);
            let extension = path
                .rsplit('/')
                .next()
                .and_then(|part| part.rsplit_once('.'))
                .map(|(_, ext)| stream_ext(ext, ""))
                .unwrap_or_default();
            let url_path = path
                .split_once("://")
                .and_then(|(_, rest)| rest.split_once('/'))
                .map(|(_, path)| path)
                .unwrap_or(path);
            let explicit_live = url_path.rsplit('/').nth(3) == Some("live");
            let section = |name| url_path.split('/').any(|part| part == name);
            let numbered = episode_label(&display);
            if !is_radio && !explicit_live && (section("series") || numbered.is_some()) {
                let (title, season, episode) = numbered.unwrap_or((&display, 1, 1));
                let category = playlist_category(&mut lib.series_categories, group, "Series");
                let series_id = *shows
                    .entry((category.clone(), title.to_lowercase()))
                    .or_insert_with(|| {
                        lib.series.push(Series {
                            id,
                            name: title.to_owned(),
                            added: None,
                            cover: logo.clone(),
                            category_id: category,
                            plot: String::new(),
                            rating: String::new(),
                        });
                        id
                    });
                lib.m3u_episodes
                    .entry(series_id)
                    .or_default()
                    .push(Episode {
                        preview: logo,
                        id,
                        series_id,
                        season,
                        episode,
                        title: display,
                        container_extension: stream_ext(&extension, "mp4"),
                        stream_url: line.to_owned(),
                    });
                continue;
            }
            if !is_radio
                && !explicit_live
                && (section("movie")
                    || matches!(
                        extension.as_str(),
                        "mp4"
                            | "mkv"
                            | "avi"
                            | "mov"
                            | "m4v"
                            | "webm"
                            | "mpg"
                            | "mpeg"
                            | "wmv"
                            | "flv"
                            | "vob"
                            | "m2ts"
                            | "3gp"
                            | "ogv"
                    ))
            {
                let category = playlist_category(&mut lib.vod_categories, group, "Movies");
                lib.movies.push(VodMovie {
                    id,
                    name: display,
                    cover: logo,
                    category_id: category,
                    rating: String::new(),
                    added: None,
                    container_extension: stream_ext(&extension, "mp4"),
                    stream_url: line.to_owned(),
                    plot: String::new(),
                });
                continue;
            }
            let category = playlist_category(&mut lib.live_categories, group, "Channels");
            lib.channels.push(Channel {
                id,
                num: id,
                added: None,
                name: display,
                logo,
                category_id: category,
                epg_channel_id,
                stream_url: line.to_string(),
                radio: is_radio,
            });
        }
    }
    for episodes in lib.m3u_episodes.values_mut() {
        episodes.sort_by_key(|episode| (episode.season, episode.episode, episode.id));
    }
    lib.loaded = true;
    lib
}

fn playlist_category(
    categories: &mut Vec<Category>,
    group: Option<String>,
    fallback: &str,
) -> String {
    let group = group
        .filter(|group| !group.is_empty())
        .unwrap_or_else(|| fallback.to_owned());
    if !categories.iter().any(|category| category.id == group) {
        categories.push(Category {
            id: group.clone(),
            name: group.clone(),
        });
    }
    group
}

fn episode_label(label: &str) -> Option<(&str, u32, u32)> {
    let bytes = label.as_bytes();
    for (index, letter) in bytes.iter().enumerate() {
        if !matches!(letter, b'S' | b's') || index == 0 || bytes[index - 1].is_ascii_alphanumeric()
        {
            continue;
        }
        let digits = |start: usize| {
            bytes[start..]
                .iter()
                .take_while(|ch| ch.is_ascii_digit())
                .count()
        };
        let season_start = index + 1;
        let separator = season_start + digits(season_start);
        if !matches!(bytes.get(separator), Some(b'E' | b'e')) {
            continue;
        }
        let episode_start = separator + 1;
        let episode_end = episode_start + digits(episode_start);
        if bytes
            .get(episode_end)
            .is_some_and(u8::is_ascii_alphanumeric)
        {
            continue;
        }
        let title =
            label[..index].trim_end_matches(|ch: char| ch.is_whitespace() || "-._[(".contains(ch));
        if let (false, Ok(season), Ok(episode)) = (
            title.is_empty(),
            label[season_start..separator].parse(),
            label[episode_start..episode_end].parse(),
        ) {
            return Some((title, season, episode));
        }
    }
    None
}

/// A line without `#EXTINF` is only a channel if it actually names a source.
/// Covers http(s), rtmp, udp, mms, file and the like.
fn looks_like_stream_url(s: &str) -> bool {
    let Some((scheme, rest)) = s.split_once("://") else {
        return false;
    };
    !rest.is_empty()
        && scheme.starts_with(|c: char| c.is_ascii_alphabetic())
        && scheme
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'+' | b'-' | b'.'))
}

/// Fallback label for a bare URL: the last path segment, without its query.
fn bare_channel_name(url: &str) -> String {
    let path = url.split(['?', '#']).next().unwrap_or(url);
    path.rsplit('/').next().unwrap_or(url).to_string()
}

fn parse_extinf(line: &str) -> (String, Option<String>, Option<String>, bool, Option<String>) {
    let mut epg = None;
    let mut logo = None;
    let mut group = None;
    let mut radio = false;

    // Drop the "#EXTINF:<duration>" header first. The old scanner started at
    // byte 0, read that header as the first "key", hit the following space and
    // broke out immediately — so tvg-logo and group-title were never parsed.
    // A header with no attributes at all ("#EXTINF:0,Sender") has no space
    // before the comma, in which case there is nothing to scan.
    let body = line.split_once(' ').map(|(_, rest)| rest).unwrap_or("");
    let bytes = body.as_bytes();
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b' ' || bytes[i] == b'\t' {
            i += 1;
            continue;
        }
        let start = i;
        while i < bytes.len() && bytes[i] != b'=' && bytes[i] != b' ' && bytes[i] != b'\t' {
            i += 1;
        }
        if i >= bytes.len() || bytes[i] != b'=' {
            break;
        }
        let key = &body[start..i];
        i += 1; // '='
        if i >= bytes.len() {
            break;
        }
        // Quoted values may contain spaces, so split_whitespace is not usable.
        // The slice must start AFTER the opening quote — the old code started at
        // the quote itself and produced logos like `"http://l/a.png`.
        let (val, next) = if bytes[i] == b'"' || bytes[i] == b'\'' {
            let quote = bytes[i];
            let vs = i + 1;
            let mut j = vs;
            while j < bytes.len() && bytes[j] != quote {
                j += 1;
            }
            (&body[vs..j], if j < bytes.len() { j + 1 } else { j })
        } else {
            let vs = i;
            let mut j = vs;
            while j < bytes.len() && bytes[j] != b' ' && bytes[j] != b'\t' {
                j += 1;
            }
            (&body[vs..j], j)
        };
        i = next;
        match key {
            "tvg-logo" => logo = Some(val.to_string()),
            "tvg-id" if line.starts_with("#EXTINF") => epg = Some(val.trim().to_owned()),
            "x-tvg-url" | "url-tvg" if line.starts_with("#EXTM3U") => {
                epg = Some(val.trim().to_owned())
            }
            "group-title" => group = Some(val.to_string()),
            // IPTVnator parity: radio="true" marks audio-only stations.
            "radio" => radio = val.eq_ignore_ascii_case("true"),
            _ => {}
        }
    }
    // Channel name is everything after the LAST comma (attribute values may
    // legitimately contain commas, e.g. group-title="News, Sport").
    let name = line
        .rfind(',')
        .map(|p| line[p + 1..].trim().to_string())
        .unwrap_or_default();
    (name, logo, group, radio, epg)
}

/// Validate credentials / availability and load the full library for a profile.
pub async fn load_profile(p: &Profile, timeout_s: u64, live_ext: &str) -> Result<Library> {
    let derived = (p.kind == ProfileKind::M3u)
        .then(|| xtream_from_playlist(p))
        .flatten();
    if let Some(profile) = derived
        .as_ref()
        .or((p.kind == ProfileKind::Xtream).then_some(p))
    {
        let login = xtream_login(
            &profile.host,
            &profile.username,
            &profile.password,
            timeout_s,
        )
        .await;
        if derived.is_none() || login.is_ok() {
            let mut library = xtream_load_library(
                &profile.host,
                &login?,
                &profile.username,
                &profile.password,
                timeout_s,
                live_ext,
            )
            .await?;
            if let Some(profile) = derived {
                let playlist = m3u_load(&p.m3u_url, "", timeout_s).await.ok();
                library.m3u_upgrade = Some(Box::new(M3uUpgrade { profile, playlist }));
            }
            return Ok(library);
        }
    }
    m3u_load(&p.m3u_url, &p.m3u_file, timeout_s).await
}

#[derive(Debug, Clone)]
pub(crate) struct M3uUpgrade {
    pub(crate) profile: Profile,
    pub(crate) playlist: Option<Library>,
}

fn xtream_from_playlist(profile: &Profile) -> Option<Profile> {
    if !profile.m3u_file.is_empty() {
        return None;
    }
    let mut url = reqwest::Url::parse(&normalize_host(&profile.m3u_url).ok()?).ok()?;
    if !matches!(url.scheme(), "http" | "https")
        || !url.username().is_empty()
        || url.password().is_some()
    {
        return None;
    }
    if url.path_segments()?.next_back()? != "get.php" {
        return None;
    }
    let parameter = |key| {
        let mut values = url.query_pairs().filter(|(name, _)| name == key);
        let (_, value) = values.next()?;
        (values.next().is_none() && !value.is_empty()).then(|| value.into_owned())
    };
    let username = parameter("username")?;
    let password = parameter("password")?;
    url.set_query(None);
    url.set_fragment(None);
    url.path_segments_mut().ok()?.pop().pop_if_empty();
    let mut profile = profile.clone();
    profile.kind = ProfileKind::Xtream;
    profile.host = url.as_str().trim_end_matches('/').to_owned();
    profile.username = username;
    profile.password = password;
    profile.m3u_url.clear();
    profile.m3u_upgraded = true;
    Some(profile)
}

/// Only accept a URL using this account's Xtream path. A numeric filename on
/// an unrelated provider or an episode cannot be a movie/channel identifier.
pub(crate) fn migrated_stream_id(profile: &Profile, address: &str, movie: bool) -> Option<u32> {
    let host = reqwest::Url::parse(&profile.host).ok()?;
    let stream = reqwest::Url::parse(address).ok()?;
    if host.host_str() != stream.host_str() {
        return None;
    }
    let prefix = host.path().trim_end_matches('/');
    let parts: Vec<_> = stream
        .path()
        .strip_prefix(prefix)?
        .strip_prefix('/')?
        .split('/')
        .collect();
    let (user, password, filename) = match parts.as_slice() {
        [kind, user, password, file] if *kind == if movie { "movie" } else { "live" } => {
            (user, password, file)
        }
        [user, password, file] if !movie => (user, password, file),
        _ => return None,
    };
    if !path_segment_matches(user, &profile.username)
        || !path_segment_matches(password, &profile.password)
    {
        return None;
    }
    filename
        .split('.')
        .next()?
        .parse()
        .ok()
        .filter(|id| *id != 0)
}

// Decode exactly once. In a path, unlike in a form query, '+' is a literal plus.
fn path_segment_matches(segment: &str, expected: &str) -> bool {
    let mut bytes = segment.bytes();
    for byte in expected.bytes() {
        let value = match bytes.next() {
            Some(b'%') => {
                let mut digit = || char::from(bytes.next()?).to_digit(16);
                let (Some(high), Some(low)) = (digit(), digit()) else {
                    return false;
                };
                (high * 16 + low) as u8
            }
            Some(value) => value,
            None => return false,
        };
        if value != byte {
            return false;
        }
    }
    bytes.next().is_none()
}

pub(crate) fn urlencode(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    for b in s.bytes() {
        match b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => {
                out.push(b as char)
            }
            _ => out.push_str(&format!("%{:02X}", b)),
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::{
        bare_channel_name, episodes_from_info, first_number, live_stream_url, load_profile,
        migrated_stream_id, normalize_host, parse_api_json, parse_m3u, stream_ext,
        xtream_from_playlist, xtream_load_library, Lenient, MovieX, SeriesInfo, SeriesX,
    };
    use crate::types::{CatalogArea, Profile, ProfileKind};
    use std::io::{Read, Write};
    use std::net::TcpListener;
    use std::sync::{Arc, Mutex};
    use std::thread;

    /// Route by `action=` instead of by arrival order. The loader now issues
    /// three requests concurrently, so a sequential "first request gets the
    /// first canned body" mock would be non-deterministic.
    fn mock_xtream_server(
        routes: Vec<(&'static str, u16, &'static str)>,
        expected_requests: usize,
    ) -> (String, thread::JoinHandle<Vec<String>>) {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let address = listener.local_addr().unwrap();
        let handle = thread::spawn(move || {
            let requests = Arc::new(Mutex::new(Vec::new()));
            let mut workers = Vec::new();
            for _ in 0..expected_requests {
                let (mut stream, _) = listener.accept().unwrap();
                let routes = routes.clone();
                let requests = Arc::clone(&requests);
                workers.push(thread::spawn(move || {
                    let mut buf = [0u8; 4096];
                    let size = stream.read(&mut buf).unwrap();
                    let line = String::from_utf8_lossy(&buf[..size])
                        .lines()
                        .next()
                        .unwrap_or_default()
                        .to_string();
                    requests.lock().unwrap().push(line.clone());
                    let action = line
                        .split("action=")
                        .nth(1)
                        .and_then(|s| s.split(' ').next())
                        .unwrap_or_else(|| if line.contains("/get.php?") { "playlist" } else { "" });
                    let (status, body) = routes
                        .iter()
                        .find(|(a, _, _)| *a == action)
                        .or_else(|| routes.iter().find(|(a, _, _)| Some(*a) == action.split('&').next()))
                        .map(|(_, s, b)| (*s, *b))
                        .unwrap_or((404, "[]"));
                    let reason = match status {
                        200 => "OK",
                        404 => "Not Found",
                        _ => "Internal Server Error",
                    };
                    write!(stream, "HTTP/1.1 {} {}\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}", status, reason, body.len(), body).unwrap();
                }));
            }
            for worker in workers {
                worker.join().unwrap();
            }
            let guard = requests.lock().unwrap();
            guard.clone()
        });
        (format!("http://{}", address), handle)
    }

    const LIVE_CATS: (&str, u16, &str) = (
        "get_live_categories",
        200,
        r#"[{"category_id":"lc","category_name":"Live"}]"#,
    );
    const VOD_CATS: (&str, u16, &str) = (
        "get_vod_categories",
        200,
        r#"[{"category_id":"vc","category_name":"Movies"}]"#,
    );
    const SER_CATS: (&str, u16, &str) = (
        "get_series_categories",
        200,
        r#"[{"category_id":"sc","category_name":"Shows"}]"#,
    );
    const LIVE_STREAMS: (&str, u16, &str) = (
        "get_live_streams",
        200,
        r#"[{"stream_id":11,"num":1,"name":"News","category_id":"lc"}]"#,
    );
    const VOD_STREAMS: (&str, u16, &str) = (
        "get_vod_streams",
        200,
        r#"[{"stream_id":22,"name":"Film","category_id":"vc","container_extension":"mkv"}]"#,
    );
    const SER_STREAMS: (&str, u16, &str) = (
        "get_series",
        200,
        r#"[{"series_id":33,"name":"Series","category_id":"sc"}]"#,
    );

    fn all_ok_routes() -> Vec<(&'static str, u16, &'static str)> {
        vec![
            LIVE_CATS,
            VOD_CATS,
            SER_CATS,
            LIVE_STREAMS,
            VOD_STREAMS,
            SER_STREAMS,
        ]
    }

    #[tokio::test]
    async fn redirected_truncated_login_fails_without_exposing_the_request() {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let address = listener.local_addr().unwrap();
        let server = thread::spawn(move || {
            for response in [
                "HTTP/1.1 302 Found\r\nLocation: /panel\r\nContent-Length: 0\r\nConnection: close\r\n\r\n",
                "HTTP/1.1 200 OK\r\nContent-Length: 200\r\nConnection: close\r\n\r\n{\"user_info\":{\"auth\":1}}",
            ] {
                let (mut socket, _) = listener.accept().unwrap();
                let mut buf = [0; 4096];
                assert!(socket.read(&mut buf).unwrap() > 0);
                socket.write_all(response.as_bytes()).unwrap();
            }
        });
        let error = super::xtream_login(&format!("http://{address}"), "synthetic", "", 5)
            .await
            .unwrap_err()
            .to_string();
        server.join().unwrap();
        assert!(!error.contains("synthetic") && !error.contains("127.0.0.1"));
    }

    #[test]
    fn damaged_stored_timeout_cannot_overflow_the_login_deadline() {
        let settings = crate::types::Settings {
            network_timeout_s: u64::MAX,
            ..Default::default()
        };
        crate::store::save_settings(&settings).unwrap();
        let restored = crate::store::load_settings();
        let _client = super::http_client(restored.network_timeout_s);
        assert_eq!(restored.network_timeout_s, 120);
    }

    #[test]
    fn large_catalog_keeps_the_last_movie() {
        let entries = (1..=20_000)
            .map(|id| format!(r#"{{"stream_id":{id},"name":"Ö"}} "#))
            .collect::<Vec<_>>();
        let list: Lenient<MovieX> =
            parse_api_json(format!("[{}]", entries.join(",")).as_bytes()).unwrap();
        assert_eq!(list.0.len(), 20_000);
        assert_eq!(list.0.last().unwrap().stream_id, 20_000);
    }

    #[tokio::test]
    async fn xtream_login_and_epg_accept_utf8_bom_like_the_catalog() {
        let (host, server) = mock_xtream_server(
            vec![
                ("", 200, "\u{feff}{\"user_info\":{\"auth\":1}}"),
                (
                    "get_short_epg",
                    200,
                    "\u{feff}{\"epg_listings\":[{\"start_timestamp\":10,\"stop_timestamp\":12}]}",
                ),
            ],
            2,
        );
        let login = super::xtream_login(&host, "ü+", "a&b", 5).await;
        let guide = super::xtream_short_epg(&host, "ü+", "a&b", 5, 5).await;
        let requests = server.join().unwrap();
        assert!(requests
            .iter()
            .all(|line| line.contains("username=%C3%BC%2B&password=a%26b")));
        assert_eq!((login.is_ok(), guide.is_ok()), (true, true));
        assert_eq!(guide.unwrap().len(), 1);
    }

    #[tokio::test]
    async fn movie_and_series_endpoints_never_accept_each_others_records() {
        let mut routes = all_ok_routes();
        routes.retain(|r| !matches!(r.0, "get_vod_streams" | "get_series"));
        routes.push((
            "get_vod_streams",
            200,
            r#"[
            {"stream_id":22,"name":"Film","stream_type":"movie"},
            {"series_id":33,"name":"Wrong series"},
            {"stream_id":44,"name":"Wrong tagged series","stream_type":"series"}]
        "#,
        ));
        routes.push((
            "get_series",
            200,
            r#"[
            {"series_id":22,"name":"Show","stream_type":"series"},
            {"stream_id":33,"name":"Wrong film"},
            {"series_id":44,"name":"Wrong tagged film","stream_type":"movie"}]
        "#,
        ));
        let (host, server) = mock_xtream_server(routes, 6);
        let library = xtream_load_library(&host, "", "user", "pass", 5, "ts")
            .await
            .unwrap();
        server.join().unwrap();
        assert_eq!(
            library
                .movies
                .iter()
                .map(|v| v.name.as_str())
                .collect::<Vec<_>>(),
            ["Film"]
        );
        assert_eq!(
            library
                .series
                .iter()
                .map(|v| v.name.as_str())
                .collect::<Vec<_>>(),
            ["Show"]
        );
    }

    #[tokio::test]
    async fn xtream_library_loads_all_six_endpoint_groups() {
        let (host, server) = mock_xtream_server(all_ok_routes(), 6);

        let library = xtream_load_library(&host, "", "user", "pass", 5, "ts")
            .await
            .unwrap();
        let requests = server.join().unwrap();

        assert!(library.loaded);
        assert_eq!(library.stream_base, host);
        assert_eq!(library.live_categories.len(), 1);
        assert_eq!(library.vod_categories.len(), 1);
        assert_eq!(library.series_categories.len(), 1);
        assert_eq!(library.channels.len(), 1);
        assert_eq!(library.channels[0].name, "News");
        assert_eq!(library.movies.len(), 1);
        assert_eq!(
            library.movies[0].stream_url,
            format!("{}/movie/user/pass/22.mkv", host)
        );
        assert_eq!(library.series.len(), 1);
        assert_eq!(library.series[0].name, "Series");
        assert!(
            library.catalog_issues.is_empty(),
            "{:?}",
            library.catalog_issues
        );
        assert_eq!(requests.len(), 6);
        for action in [
            "get_live_categories",
            "get_vod_categories",
            "get_series_categories",
            "get_live_streams",
            "get_vod_streams",
            "get_series",
        ] {
            assert!(
                requests
                    .iter()
                    .any(|request| request.contains(&format!("action={}", action))),
                "missing request for {}",
                action
            );
        }
    }

    /// Regression for the reported "first login shows only Live-TV until you
    /// log in ten times" bug: a failing VOD/Series endpoint must NOT abort the
    /// entire login or discard the parts that did arrive.
    #[tokio::test]
    async fn xtream_single_endpoint_failure_keeps_remaining_library() {
        let routes = vec![
            LIVE_CATS,
            VOD_CATS,
            ("get_series_categories", 500, "{}"),
            LIVE_STREAMS,
            VOD_STREAMS,
            ("get_series", 200, "not-json"),
        ];
        let (host, server) = mock_xtream_server(routes, 7);

        let library = xtream_load_library(&host, "", "user", "pass", 5, "ts")
            .await
            .unwrap();
        let requests = server.join().unwrap();

        assert!(library.loaded, "login must succeed after authentication");
        assert_eq!(
            requests.len(),
            7,
            "all six areas plus one retry of the failed series list"
        );
        assert_eq!(library.channels.len(), 1, "live TV must still be usable");
        assert_eq!(library.movies.len(), 1, "films must still be usable");
        assert_eq!(library.series.len(), 0);
        assert_eq!(library.catalog_issues.len(), 2);
        assert!(library
            .catalog_issues
            .iter()
            .any(|i| i.area == CatalogArea::SeriesCategories));
        assert!(library
            .catalog_issues
            .iter()
            .any(|i| i.area == CatalogArea::Series));
        assert!(library
            .catalog_issue_summary(crate::types::AppLanguage::De)
            .contains("Serienliste"));
        // Diagnostics must never contain provider credentials.
        let dump = format!("{:?}", library.catalog_issues);
        assert!(!dump.contains("password="));
        assert!(!dump.contains("username="));
    }

    #[tokio::test]
    async fn legitimately_empty_vod_catalog_is_not_reported_as_an_error() {
        let routes = vec![
            LIVE_CATS,
            ("get_vod_categories", 200, "[]"),
            ("get_series_categories", 200, "[]"),
            LIVE_STREAMS,
            ("get_vod_streams", 200, "[]"),
            ("get_series", 200, "[]"),
        ];
        let (host, server) = mock_xtream_server(routes, 6);

        let library = xtream_load_library(&host, "", "user", "pass", 5, "ts")
            .await
            .unwrap();
        let _ = server.join().unwrap();

        assert!(library.loaded);
        assert!(library.movies.is_empty());
        assert!(library.series.is_empty());
        assert!(
            library.catalog_issues.is_empty(),
            "empty lists are valid data"
        );
        assert!(library
            .catalog_issue_summary(crate::types::AppLanguage::De)
            .is_empty());
    }

    #[tokio::test]
    async fn empty_catalog_is_retried_and_category_results_are_deduplicated() {
        let mut routes = all_ok_routes();
        routes.retain(|route| {
            !matches!(
                route.0,
                "get_vod_streams" | "get_vod_categories" | "get_series"
            )
        });
        let films = r#"[{"id":"22","title":"Film","category_id":"vc","stream_type":"live","container_extension":"mkv"}]"#;
        routes.extend([
            ("get_vod_categories", 200, r#"[{"category_id":"vc","category_name":"Movies"},{"category_id":"vc2","category_name":"Movies 2"}]"#),
            ("get_vod_streams", 200, "[]"),
            ("get_vod_streams&category_id=vc", 200, films),
            ("get_vod_streams&category_id=vc2", 200, films),
            ("get_series", 200, "[]"),
            ("get_series&category_id=sc", 200, "[]"),
        ]);
        let (host, server) = mock_xtream_server(routes, 11);
        let library = xtream_load_library(&host, "", "demo", "demo", 5, "ts")
            .await
            .unwrap();
        let requests = server.join().unwrap();
        assert_eq!(library.movies.len(), 1);
        assert_eq!(library.movies[0].name, "Film");
        assert!(library.series.is_empty());
        assert_eq!(library.catalog_issues.len(), 1);
        assert!(library.catalog_issues[0].message.contains("leere Liste"));
        assert_eq!(
            requests
                .iter()
                .filter(|request| request.contains("action=get_vod_streams "))
                .count(),
            2
        );
    }

    #[test]
    fn movie_info_takes_only_provider_cast_and_valid_photos() {
        let info = super::movie_info(&serde_json::json!({
            "cast":[null, 3, "", {"name":" Ji Lin ", "role":" Doctor ", "profile_path":"/local", "image":"https://art.invalid/1.jpg"},
                "ji LIN", "Ada", {"name":"Anne","character":"Pilot","role":"Other","photo":"file:///x"},
                {"name":"Ali","profile_path":"http://art.invalid/a"}],
            "actors":"Unused"
        }));
        assert_eq!(info.cast.len(), 4);
        assert_eq!(info.cast[0].name, "Ji Lin");
        assert_eq!(info.cast[0].role, "Doctor");
        assert_eq!(
            info.cast[0].photo.as_deref(),
            Some("https://art.invalid/1.jpg")
        );
        assert_eq!(info.cast[1].name, "Ada");
        assert_eq!(info.cast[2].role, "Pilot");
        assert_eq!(info.cast[2].photo, None);
        assert!(info.cast[3].photo.is_some());
        let names = (0..35)
            .map(|i| format!("Person {i}"))
            .collect::<Vec<_>>()
            .join(", ");
        let info = super::movie_info(&serde_json::json!({"cast":[" ",false],"actors":names}));
        assert_eq!(info.cast.len(), 20);
        assert_eq!(info.cast[19].name, "Person 19");
        assert!(super::movie_info(&serde_json::Value::Null).cast.is_empty());
    }

    #[test]
    fn sport_timestamps_fall_back_to_panel_dates() {
        assert_eq!(
            super::epg_time("0", "2027-01-01T10:00:00+01:00"),
            super::xmltv_time("202701010900 Z")
        );
        assert_eq!(super::epg_time("123", ""), Some(123));
        assert_eq!(super::epg_time("9223372036854775807", ""), None);
    }

    #[test]
    fn playlist_programmes_use_local_offsets_and_only_requested_channels() {
        let now = super::xmltv_time("202701011100 Z").unwrap();
        let ids = ["one"].into_iter().collect();
        let xml = r#"<tv>
            <programme channel="one" start="20270101120000 +0100" stop="20270101140000 +0100"><title lang="de">Fußball: A &amp; B</title><desc><![CDATA[Part 1]]></desc></programme>
            <programme channel='one' start='202701010800' stop='202701010900'></programme>
            <programme channel='one' start='202701101200' stop='202701101400'></programme>
            <programme channel='two' start='202701011100' stop='202701011300'></programme>
            </tv>"#;
        let guide = super::parse_xmltv(xml, &ids, now).unwrap();
        assert_eq!(guide.len(), 1);
        assert_eq!(guide["one"].len(), 1);
        let row = &guide["one"][0];
        assert_eq!((row.start, row.end), (now, now + 7200));
        assert_eq!(row.title, "Fußball: A & B");
        assert_eq!(row.description, "Part 1");
        assert!(super::parse_xmltv("<html/>", &ids, now).is_err());
    }

    #[tokio::test]
    async fn sport_table_keeps_history_and_only_extends_short_tables() {
        let now = chrono::Utc::now().timestamp();
        let data =
            |pairs: &[(i64, i64)]| -> &'static str {
                let rows: Vec<_> = pairs.iter().map(|(start,end)| serde_json::json!({
                "start_timestamp":now + start, "stop_timestamp":now + end, "title":"Sport"
            })).collect();
                Box::leak(
                    serde_json::json!({"epg_listings": rows})
                        .to_string()
                        .into_boxed_str(),
                )
            };
        let mut profile = Profile::new("Fixture", ProfileKind::Xtream);
        for (end, requests) in [(90000, 1), (3600, 2)] {
            let (host, server) = mock_xtream_server(
                vec![
                    (
                        "get_simple_data_table",
                        200,
                        data(&[(-60, end), (-400000, -399000), (-300000, -299000)]),
                    ),
                    ("get_short_epg", 200, data(&[(1800, 3900), (3600, 6000)])),
                ],
                requests,
            );
            profile.host = host;
            let rows = super::sport_epg(&profile, 1, &super::http_client(3))
                .await
                .unwrap();
            let log = server.join().unwrap();
            assert!(log[0].contains("get_simple_data_table"));
            assert_eq!(rows.len(), requests + 1);
            assert_eq!(rows[0].start, now - 300000);
            if requests == 2 {
                assert!(log[1].contains("get_short_epg&limit=40"));
                assert_eq!(rows[2].start, now + 3600);
            }
        }
        let (host, server) =
            mock_xtream_server(vec![("get_simple_data_table", 200, data(&[(0, 100)]))], 2);
        profile.host = host;
        assert_eq!(
            super::sport_epg(&profile, 1, &super::http_client(3))
                .await
                .unwrap()
                .len(),
            1
        );
        server.join().unwrap();
    }

    #[test]
    fn people_response_validates_urls_and_clamps_credit() {
        let long_credit = "A".repeat(140);
        let data = serde_json::json!({
            "people": {
                "Alice Smith": {
                    "photo": "https://upload.wikimedia.org/alice.jpg",
                    "credit": long_credit
                },
                "Bob Bad": {
                    "photo": "javascript:alert(1)",
                    "credit": "Evil"
                },
                "Cara Local": {
                    "photo": "/local.jpg",
                    "credit": "Local"
                }
            }
        });
        let req = vec![
            "Alice Smith".to_owned(),
            "Bob Bad".to_owned(),
            "Cara Local".to_owned(),
            "Missing Person".to_owned(),
        ];
        let parsed = super::read_people(&data, &req);
        let alice = parsed["Alice Smith"].as_ref().unwrap();
        assert_eq!(alice.0, "https://upload.wikimedia.org/alice.jpg");
        assert_eq!(alice.1.chars().count(), 100);
        assert_eq!(parsed["Bob Bad"], None);
        assert_eq!(parsed["Cara Local"], None);
        assert_eq!(parsed["Missing Person"], None);
        assert_eq!(
            super::read_people(&serde_json::Value::Null, &req)["Alice Smith"],
            None
        );
    }

    #[test]
    fn online_title_facts_respect_provider_and_validate_links() {
        use serde_json::json;
        let mut info = super::movie_info(
            &json!({"tmdb_id":123,"plot":"Text","cast":"Joe","trailer":"ignored"}),
        );
        assert_eq!(info.tmdb.as_deref(), Some("123"));
        assert_eq!(
            super::movie_info(&json!({"tmdb":"34"})).tmdb.as_deref(),
            Some("34")
        );
        assert_eq!(
            super::movie_info(&json!({"tmdb":"2&k=1"})).tmdb.as_deref(),
            Some("")
        );
        assert!(info.trailer.is_none());
        super::merge_facts(&mut info, &json!({}));
        super::merge_facts(
            &mut info,
            &json!({"trailer":"http://example.org/a","backdrop":"file:///x","cast":[{"name":"Sam","photo":"http://example.org/a"}]}),
        );
        assert!(info.trailer.is_none() && info.backdrop.is_empty());
        assert_eq!(info.cast[0].name, "Joe");
        let facts = json!({"trailer":"https://example.org/a.mp4","backdrop":"https://example.org/b","rating":7.5,"plot":"foreign","cast":[{"name":"Sam","role":"Lee","photo":"https://example.org/p"}]});
        super::merge_facts(&mut info, &facts);
        assert_eq!(info.trailer.as_deref(), Some("https://example.org/a.mp4"));
        assert_eq!(
            (&*info.backdrop, &*info.rating, &*info.plot),
            ("https://example.org/b", "7.5", "Text")
        );
        assert_eq!(info.cast[0].role, "Lee");
        info.rating = "8".into();
        info.backdrop = "https://image.tmdb.org/t/p/original/own.jpg".into();
        super::merge_facts(
            &mut info,
            &json!({"rating":5,"imdb":"tt12","year":2020,"backdrop":"https://example.org/x","cast":[{"name":"Max","photo":"https://example.org/2"}]}),
        );
        assert_eq!(
            (&*info.backdrop, &*info.rating, &*info.cast[0].name),
            ("https://image.tmdb.org/t/p/original/own.jpg", "5", "Sam")
        );
        assert_eq!((&*info.imdb, &*info.year), ("tt12", "2020"));
        info.backdrop = "http://provider.invalid/4k.jpg".into();
        super::merge_facts(&mut info, &json!({"imdb":"x","backdrop":""}));
        assert_eq!(
            (&*info.imdb, &*info.backdrop),
            ("", "http://provider.invalid/4k.jpg")
        );
        super::merge_facts(&mut info, &facts);
        assert_eq!(info.backdrop, "https://example.org/b");
    }

    #[test]
    fn titles_without_a_number_are_asked_by_name_year_and_cast() {
        use serde_json::json;
        let query = |tmdb: &str, info: &crate::types::TitleInfo| {
            let mut url = reqwest::Url::parse("https://a.invalid/title.json").unwrap();
            super::title_query(&mut url, true, tmdb, ("Reihe & Co", "2019"), info);
            url.query().unwrap().to_owned()
        };
        let info = super::movie_info(&json!({"cast":"Ada Roe, Bo"}));
        assert_eq!(query("7", &info), "k=series&t=7");
        assert_eq!(
            query("", &info),
            "k=series&q=Reihe+%26+Co&y=2019&c=Ada+Roe&c=Bo"
        );
        let pictures = super::read_episode_pictures(
            &json!({"pictures":{"1":"https://a.invalid/1","2":"http://a.invalid/2","x":"https://a.invalid/3"}}),
        );
        assert_eq!(pictures.len(), 1);
        assert_eq!(pictures[&1], "https://a.invalid/1");
    }

    #[test]
    fn title_info_reads_the_spellings_of_different_panels() {
        let info = super::title_info(&serde_json::json!({
            "releasedate": "2024-05-01", "genre": "Drama / Krimi, Thriller", "duration_secs": 6120,
            "rating": 7.8, "plot": " Text ", "backdrop_path": ["", "https://art.invalid/a.jpg"]
        }));
        assert_eq!(
            info,
            crate::types::TitleInfo {
                year: "2024".into(),
                genre: "Drama, Krimi".into(),
                minutes: 102,
                rating: "7.8".into(),
                plot: "Text".into(),
                backdrop: "https://art.invalid/a.jpg".into(),
                ..Default::default()
            }
        );
        let info = super::title_info(&serde_json::json!({
            "releaseDate": "01.02.1998", "duration": "01:42:00", "description": "B",
            "backdrop_path": "file:///etc/passwd", "rating": null
        }));
        assert_eq!((info.year.as_str(), info.minutes), ("1998", 102));
        assert_eq!((info.plot.as_str(), info.backdrop.as_str()), ("B", ""));
        // Panels answer unknown titles with an empty list.
        assert_eq!(
            super::title_info(&serde_json::json!([])),
            crate::types::TitleInfo::default()
        );
        assert_eq!(
            super::title_info(&serde_json::Value::Null),
            crate::types::TitleInfo::default()
        );
    }

    #[test]
    fn migration_matches_equivalent_escaped_path_segments_without_mixing_accounts() {
        let mut fixture = Profile::new("fixture", ProfileKind::Xtream);
        fixture.host = "https://localhost/panel".into();
        fixture.username = "ü@example.invalid".into();
        fixture.password = "a+b%".into();
        let id = |tail: &str| {
            migrated_stream_id(
                &fixture,
                &format!("https://localhost/panel/live/{tail}/77.ts"),
                false,
            )
        };
        assert_eq!(id("ü@example.invalid/a+b%25"), Some(77));
        assert_eq!(id("%c3%bc%40example.invalid/a%2bb%25"), Some(77));
        assert_eq!(id("ü@example.invalid/a%20b%25"), None);
        assert_eq!(id("ü@example.invalid/a%252Bb%25"), None);
        assert_eq!(id("ü@example.invalid/a+b%2"), None);
    }

    #[test]
    fn out_of_range_provider_ids_never_alias_an_existing_movie_or_episode() {
        let movies: Lenient<MovieX> =
            parse_api_json(br#"[{"name":"A","stream_id":1},{"name":"B","stream_id":4294967297}]"#)
                .unwrap();
        assert_eq!(movies.0.iter().filter(|m| m.stream_id == 1).count(), 1);
        let info: SeriesInfo =
            parse_api_json(br#"{"episodes":{"1":[{"id":1},{"id":4294967297},{"id":"bad"},{}]}}"#)
                .unwrap();
        let episodes = episodes_from_info(&info, 8, "https://localhost", "", "");
        assert_eq!(episodes.len(), 1);
        assert_eq!(episodes[0].id, 1);
    }

    #[test]
    fn html_links_are_not_streams_and_playlist_bom_does_not_hide_the_first_title() {
        let errors = parse_m3u("<html><a href=\"https://localhost/login\">Sign in</a></html>\n<img src='https://localhost/poster.png'>");
        assert!(errors.channels.is_empty() && errors.movies.is_empty());
        let list = parse_m3u("\u{feff}#EXTINF:-1,Überblick\nhttps://localhost/5.ts\n");
        assert_eq!(list.channels[0].name, "Überblick");
    }

    #[test]
    fn xtream_playlist_preserves_prefix_and_accepts_reordered_encoded_query() {
        let mut source = Profile::new("Fixture", ProfileKind::M3u);
        source.m3u_url =
            "https://localhost:9000/panel/get.php?type=m3u&password=te%2Bst&username=demo".into();
        let profile = xtream_from_playlist(&source).unwrap();
        assert_eq!(profile.id, source.id);
        assert_eq!(profile.name, source.name);
        assert_eq!(profile.host, "https://localhost:9000/panel");
        assert!(profile.password == "te+st");
        assert_eq!(
            migrated_stream_id(
                &profile,
                "https://localhost:9000/panel/movie/demo/te%2Bst/456.mkv",
                true
            ),
            Some(456)
        );
        assert_eq!(
            migrated_stream_id(
                &profile,
                "https://localhost:9000/panel/demo/te%2Bst/123",
                false
            ),
            Some(123)
        );
        assert_eq!(
            migrated_stream_id(
                &profile,
                "https://localhost:9000/another/demo/te%2Bst/123",
                false
            ),
            None
        );
    }

    #[tokio::test]
    async fn m3u_login_probes_local_xtream_and_falls_back_to_movie_only_playlist() {
        let playlist = "#EXTM3U\n#EXTINF:-1,Film\nhttp://localhost/movie/demo/demo/22.mkv";
        for allowed in [true, false] {
            let mut routes = all_ok_routes();
            routes.push(("playlist", 200, playlist));
            routes.push((
                "",
                200,
                if allowed {
                    r#"{"user_info":{"auth":"1"}}"#
                } else {
                    r#"{"user_info":{"auth":0}}"#
                },
            ));
            let (host, server) = mock_xtream_server(routes, if allowed { 8 } else { 2 });
            let mut profile = Profile::new("Fixture", ProfileKind::M3u);
            profile.m3u_url = format!("{host}/test/get.php?password=demo&username=demo");
            let library = load_profile(&profile, 5, "ts").await.unwrap();
            let requests = server.join().unwrap();
            assert!(requests[0].contains("/test/player_api.php?"));
            assert_eq!(library.movies.len(), 1);
            assert_eq!(library.m3u_upgrade.is_some(), allowed);
            if !allowed {
                assert!(library.channels.is_empty());
            }
        }
    }

    #[test]
    fn malformed_catalog_envelopes_are_not_empty_lists() {
        for data in [
            r#"{"user_info":{"auth":0}}"#,
            r#"{"error":"unavailable"}"#,
            r#"{"message":"retry"}"#,
            r#"{"1":23}"#,
            "false",
        ] {
            assert!(serde_json::from_str::<Lenient<MovieX>>(data).is_err());
        }
        for data in ["[]", "{}", "null"] {
            assert!(serde_json::from_str::<Lenient<MovieX>>(data)
                .unwrap()
                .0
                .is_empty());
        }
    }

    #[test]
    fn mixed_playlist_preserves_original_live_numbers() {
        let playlist = "#EXTM3U\n#EXTINF:-1,First\nhttp://localhost/live/demo/demo/23.ts\n#EXTINF:-1 group-title=\"Cinema\",Film\nhttp://localhost/media/demo.mkv?fixture=1\n#EXTINF:-1 group-title=\"Shows\",Show S02E03\nhttp://localhost/series/demo/demo/81.mkv\n#EXTINF:-1,Last\nhttp://localhost/live/demo/demo/24.ts";
        let library = parse_m3u(playlist);
        assert_eq!(
            library
                .channels
                .iter()
                .map(|channel| channel.id)
                .collect::<Vec<_>>(),
            [1, 4]
        );
        assert_eq!(library.movies.len(), 1);
        assert_eq!(library.movies[0].category_id, "Cinema");
        assert_eq!(library.series.len(), 1);
        assert_eq!(library.series[0].name, "Show");
    }

    #[test]
    fn records_with_both_name_and_title_or_id_are_kept() {
        let movies: Lenient<MovieX> = parse_api_json(
            br#"[{"stream_id":7,"id":99,"name":"Film","title":"Other","stream_type":"movie"},
                 {"id":8,"title":"Only title"},
                 {"stream_id":0,"id":"9","name":"","title":"Empty name"}]"#,
        )
        .unwrap();
        let rows: Vec<_> = movies
            .0
            .iter()
            .map(|m| (m.stream_id, m.name.as_str()))
            .collect();
        assert_eq!(rows, [(7, "Film"), (8, "Only title"), (9, "Empty name")]);
        let series: Lenient<SeriesX> =
            parse_api_json(br#"[{"series_id":5,"id":1,"name":"Show","title":"Show (2024)"}]"#)
                .unwrap();
        assert_eq!(
            (series.0[0].series_id, series.0[0].name.as_str()),
            (5, "Show")
        );
    }

    #[test]
    fn catalogue_lists_accept_panel_variants() {
        // Object keyed by index, a broken record, BOM and PHP notice prefix.
        let body = "\u{feff}Notice: x\n{\"0\":{\"stream_id\":\"7\",\"name\":\"A\"},\"1\":\"kaputt\",\"2\":{\"stream_id\":8,\"name\":null}}";
        let list: Lenient<MovieX> = parse_api_json(body.as_bytes()).unwrap();
        let mut ids: Vec<u32> = list.0.iter().map(|m| m.stream_id).collect();
        ids.sort();
        assert_eq!(ids, vec![7, 8]);
        for empty in ["null", "{}", "[]"] {
            let list: Lenient<SeriesX> = parse_api_json(empty.as_bytes()).unwrap();
            assert!(list.0.is_empty());
        }
    }

    #[test]
    fn series_info_accepts_array_seasons() {
        let body = r#"{"episodes":[[{"id":"11","season":1,"episode_num":2,"container_extension":"mkv"}],[{"id":12,"season":"2","episode_num":"1"}]]}"#;
        let info: SeriesInfo = parse_api_json(body.as_bytes()).unwrap();
        let eps = episodes_from_info(&info, 5, "http://h", "u", "p");
        let got: Vec<(u32, u32, u32)> = eps.iter().map(|e| (e.season, e.episode, e.id)).collect();
        assert_eq!(got, vec![(1, 2, 11), (2, 1, 12)]);
        let empty: SeriesInfo = parse_api_json(br#"{"episodes":null}"#).unwrap();
        assert!(empty.episodes.is_empty());
    }

    #[test]
    fn scheme_less_m3u_links_get_http() {
        assert_eq!(
            normalize_host("provider.eu/get.php?username=a&password=b").unwrap(),
            "http://provider.eu/get.php?username=a&password=b"
        );
        assert_eq!(
            normalize_host("  http://10.0.2.2:8899/liste.m3u/  ").unwrap(),
            "http://10.0.2.2:8899/liste.m3u"
        );
        assert_eq!(
            normalize_host("https://example.com/list.m3u").unwrap(),
            "https://example.com/list.m3u"
        );
        assert!(normalize_host("   ").is_err());
    }

    /// Regression: the plain "one URL per line" playlist used to parse into an
    /// empty library, so a perfectly valid M3U link looked broken on login.
    #[test]
    fn bare_urls_are_channels() {
        let lib = parse_m3u(
            "#EXTM3U\n\
             http://host/live/ard.ts\n\
             https://host2/live/zdf.m3u8?token=abc\n\
             udp://@239.0.0.1:1234\n",
        );
        assert_eq!(lib.channels.len(), 3);
        assert_eq!(lib.channels[0].stream_url, "http://host/live/ard.ts");
        assert_eq!(lib.channels[0].name, "ard.ts");
        assert_eq!(lib.channels[1].name, "zdf.m3u8");
        assert_eq!(lib.channels[1].category_id, "Channels");
        assert_eq!(lib.live_categories.len(), 1);
        assert!(lib.loaded);
    }

    #[test]
    fn extinf_metadata_is_still_used() {
        let lib = parse_m3u(
            "#EXTM3U\n\
             #EXTINF:-1 tvg-logo=\"http://l/a.png\" group-title=\"Sport\",ARD HD\n\
             http://host/1.ts\n\
             #EXTINF:-1,ZDF HD\n\
             http://host/2.ts\n",
        );
        assert_eq!(lib.channels.len(), 2);
        assert_eq!(lib.channels[0].name, "ARD HD");
        assert_eq!(lib.channels[0].logo, "http://l/a.png");
        assert_eq!(lib.channels[0].category_id, "Sport");
        assert_eq!(lib.channels[1].name, "ZDF HD");
    }

    #[test]
    fn radio_attribute_marks_audio_only_channels() {
        let lib = parse_m3u(
            "#EXTM3U\n\
             #EXTINF:-1 radio=\"true\" group-title=\"Radio\",Jazz FM\n\
             https://radio.example/stream\n\
             #EXTINF:-1 radio=\"false\",Music TV\n\
             https://tv.example/live.m3u8\n",
        );
        assert_eq!(lib.channels.len(), 2);
        assert!(lib.channels[0].radio);
        assert!(!lib.channels[1].radio);
        assert_eq!(lib.channels[0].name, "Jazz FM");
        assert_eq!(lib.channels[0].category_id, "Radio");
    }

    /// An HTML error page must not be turned into a list of junk channels.
    #[test]
    fn html_is_not_a_playlist() {
        let lib = parse_m3u(
            "<!doctype html>\n<html><body>404 Not Found</body></html>\nhttps://host/a.ts\n",
        );
        // Only the genuinely URL-shaped line is accepted; the tags are skipped.
        assert_eq!(lib.channels.len(), 1);
        assert_eq!(lib.channels[0].stream_url, "https://host/a.ts");
        assert_eq!(bare_channel_name("https://h/x.ts?k=1#f"), "x.ts");
    }

    #[test]
    fn container_extensions_are_normalised() {
        assert_eq!(stream_ext("mp4", "ts"), "mp4");
        assert_eq!(stream_ext(".MKV", "ts"), "mkv");
        assert_eq!(stream_ext("", "ts"), "ts");
        assert_eq!(stream_ext("  ", "m3u8"), "m3u8");
        // A panel returning HTML or a URL in this field must not end up in the
        // stream path.
        assert_eq!(stream_ext("text/html", "mp4"), "mp4");
        assert_eq!(stream_ext("../../../etc/passwd", "mp4"), "mp4");
    }

    #[test]
    fn live_urls_use_the_selected_format() {
        assert_eq!(
            live_stream_url("http://tv:8080/", "u@x", "p w", 42, "ts"),
            "http://tv:8080/live/u%40x/p%20w/42.ts"
        );
        assert_eq!(
            live_stream_url("http://tv:8080", "u", "p", 42, "m3u8"),
            "http://tv:8080/live/u/p/42.m3u8"
        );
    }

    #[test]
    fn series_episodes_use_real_container_and_episode_num() {
        // Shape of a real Xtream `get_series_info` response: season is the map
        // key, the number is `episode_num`, and the file is an .mkv.
        let json = r#"{
            "info": {"name": "Demo"},
            "episodes": {
                "2": [
                    {"id": "902", "episode_num": 3, "title": "Folge drei",
                     "container_extension": "mkv", "season": "2"},
                    {"id": "901", "episode_num": 1, "title": "Pilot",
                     "container_extension": ".MP4"}
                ],
                "1": [
                    {"id": "900", "episode_num": "2", "title": "Auflösung",
                     "container_extension": ""}
                ]
            }
        }"#;
        let info: SeriesInfo = serde_json::from_str(json).unwrap();
        let eps = episodes_from_info(&info, 77, "http://tv:8080", "u", "p");
        assert_eq!(eps.len(), 3);
        // Sorted by season, then episode.
        assert_eq!((eps[0].season, eps[0].episode), (1, 2));
        assert_eq!((eps[1].season, eps[1].episode), (2, 1));
        assert_eq!((eps[2].season, eps[2].episode), (2, 3));
        assert_eq!(eps[0].stream_url, "http://tv:8080/series/u/p/900.mp4");
        assert_eq!(eps[1].stream_url, "http://tv:8080/series/u/p/901.mp4");
        assert_eq!(eps[2].stream_url, "http://tv:8080/series/u/p/902.mkv");
    }

    #[test]
    fn episode_number_falls_back_to_legacy_field_then_title() {
        assert_eq!(first_number("Folge 12: Der Anfang"), 12);
        assert_eq!(first_number("Keine Nummer"), 0);
    }
}

#[test]
fn sport_playlist_retains_guide_and_channel_ids() {
    for attr in ["url-tvg", "x-tvg-url"] {
        let list = parse_m3u(&format!(
            r#"#EXTM3U {attr}="https://guide.invalid/epg"
#EXTINF:-1 tvg-id="sport.1",Sport 1
https://stream.invalid/1.ts
https://stream.invalid/2.ts"#
        ));
        assert_eq!(list.m3u_guide.as_deref(), Some("https://guide.invalid/epg"));
        assert_eq!(list.channels[0].epg_channel_id, "sport.1");
        assert!(list.channels[1].epg_channel_id.is_empty());
    }
}
