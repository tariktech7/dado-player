use anyhow::{ensure, Context, Result};
use serde::Deserialize;
use std::io::Write;
use std::path::Path;
use std::time::{Duration, Instant};

const API: &str = "https://api.github.com/repos/tariktech7/dado-player/releases";
const MIN_UPDATE_VERSION: [u32; 4] = [0, 8, 3, 0];
const MAX_PACKAGE: u64 = 128 * 1024 * 1024;

#[derive(Default)]
pub(crate) struct StartupCheck {
    attempts: usize,
    retry_at: Option<Instant>,
}

impl StartupCheck {
    const RETRY_DELAYS: [Duration; 2] = [Duration::from_secs(3), Duration::from_secs(15)];

    pub(crate) fn due(&mut self, now: Instant) -> bool {
        if self.attempts != 0 && !self.retry_at.is_some_and(|retry| now >= retry) {
            return false;
        }
        self.retry_at = None;
        self.attempts += 1;
        true
    }

    pub(crate) fn retry(&mut self, now: Instant) -> Option<Duration> {
        let delay = *Self::RETRY_DELAYS.get(self.attempts.checked_sub(1)?)?;
        self.retry_at = Some(now + delay);
        Some(delay)
    }
}

#[derive(Deserialize)]
struct Release {
    tag_name: String,
    draft: bool,
    #[serde(default)]
    prerelease: bool,
    assets: Vec<Asset>,
}

#[derive(Clone, Deserialize)]
pub struct Asset {
    name: String,
    label: Option<String>,
    browser_download_url: String,
    size: u64,
    digest: Option<String>,
}

#[derive(Clone)]
pub struct Update {
    pub version: String,
    pub build: u32,
    pub beta: bool,
    tag: String,
    asset: Asset,
}

pub struct GitHub {
    client: reqwest::Client,
}

impl GitHub {
    pub fn new() -> Result<Self> {
        Ok(Self {
            client: reqwest::Client::builder()
                .user_agent("DadoPlayer-Update")
                .timeout(Duration::from_secs(180))
                .redirect(reqwest::redirect::Policy::limited(4))
                .https_only(true)
                .build()?,
        })
    }

    pub async fn check(
        &self,
        file: &str,
        label: &str,
        current_build: u32,
        previous: bool,
        beta_updates: bool,
    ) -> Result<Option<Update>> {
        let releases = self.releases(1, 30).await?;
        Ok(select(
            releases,
            file,
            label,
            version(crate::release_info::VERSION).expect("packaged version"),
            current_build,
            previous,
            beta_updates,
        ))
    }

    async fn releases(&self, page: usize, page_size: usize) -> Result<Vec<Release>> {
        let response = self
            .client
            .get(format!("{API}?per_page={page_size}&page={page}"))
            .header("Accept", "application/vnd.github+json")
            .header(reqwest::header::CACHE_CONTROL, "no-cache")
            .timeout(Duration::from_secs(15))
            .send()
            .await
            .context("GitHub-Release-API nicht erreichbar")?;
        ensure!(
            !matches!(response.status().as_u16(), 403 | 429),
            "GitHub begrenzt die Update-Abfragen. Versuche es später erneut."
        );
        response
            .error_for_status()
            .context("GitHub-Release-API meldet einen HTTP-Fehler")?
            .json()
            .await
            .context("GitHub-Releases konnten nicht gelesen werden")
    }

    async fn history(&self, file: &str, label: &str) -> Result<Vec<Update>> {
        let mut updates = Vec::new();
        let mut page = 1;
        loop {
            let releases = self.releases(page, 100).await?;
            let last = releases.len() < 100;
            updates.extend(releases.into_iter().filter_map(|release| {
                let (version, _, beta) = eligible_release(&release)?;
                let version = version.to_owned();
                let asset = release
                    .assets
                    .into_iter()
                    .find(|asset| asset.name == file && asset.digest.is_some())?;
                let build = asset
                    .label
                    .as_deref()
                    .and_then(|value| value.strip_prefix(label))
                    .and_then(|value| value.parse().ok())
                    .unwrap_or(0);
                Some(Update {
                    version,
                    build,
                    beta,
                    tag: release.tag_name,
                    asset,
                })
            }));
            if last {
                return Ok(updates);
            }
            page += 1;
        }
    }

    pub async fn download(&self, update: &Update, path: &Path) -> Result<()> {
        let asset = &update.asset;
        ensure!(
            (1..=MAX_PACKAGE).contains(&asset.size),
            "Ungültige Paketgröße"
        );
        let expected = asset
            .digest
            .as_deref()
            .and_then(|value| value.strip_prefix("sha256:"))
            .filter(|value| value.len() == 64 && value.bytes().all(|b| b.is_ascii_hexdigit()))
            .context("GitHub-Prüfsumme fehlt")?;
        let url = reqwest::Url::parse(&asset.browser_download_url)?;
        ensure!(
            url.scheme() == "https"
                && url.host_str() == Some("github.com")
                && url
                    .path()
                    .starts_with("/tariktech7/dado-player/releases/download/"),
            "Ungültige Download-Adresse"
        );
        let mut response = self.client.get(url).send().await?.error_for_status()?;
        let mut file = std::fs::File::create(path)?;
        let mut hash = ring::digest::Context::new(&ring::digest::SHA256);
        let mut size = 0u64;
        while let Some(chunk) = response.chunk().await? {
            size += chunk.len() as u64;
            ensure!(size <= asset.size, "Download zu groß");
            hash.update(&chunk);
            file.write_all(&chunk)?;
        }
        let actual: String = hash
            .finish()
            .as_ref()
            .iter()
            .map(|byte| format!("{byte:02x}"))
            .collect();
        ensure!(
            size == asset.size && expected.eq_ignore_ascii_case(&actual),
            "Download unvollständig oder Prüfsumme falsch"
        );
        file.sync_all()?;
        Ok(())
    }
}

pub(crate) fn version_picker(
    ui: &mut egui::Ui,
    enabled: bool,
    file: &'static str,
    label: &'static str,
    current_build: u32,
    beta_updates: bool,
    language: crate::types::AppLanguage,
) -> Option<Update> {
    use crate::ui::settings::{activate, select_with_placeholder};
    use std::sync::{Mutex, OnceLock};

    #[derive(Default)]
    struct History {
        loading: bool,
        result: Option<Result<Vec<Update>>>,
        selected: usize,
        beta_updates: Option<bool>,
    }

    static HISTORY: OnceLock<Mutex<History>> = OnceLock::new();
    let history = HISTORY.get_or_init(Default::default);
    let mut list = history.lock().unwrap();
    if list.beta_updates.replace(beta_updates) != Some(beta_updates) {
        list.selected = 0;
        crate::ui::settings::close_dropdown(ui.ctx());
    }
    let size = [ui.available_width(), ui.spacing().interact_size.y];
    let mut load = list.result.is_none() && !list.loading;
    let mut selected = list.selected;

    let update = ui
        .add_enabled_ui(enabled, |ui| {
            let chosen = match &list.result {
                Some(Ok(updates)) if updates.iter().any(|update| beta_updates || !update.beta) => {
                    let updates: Vec<_> = updates
                        .iter()
                        .filter(|update| beta_updates || !update.beta)
                        .collect();
                    let labels: Vec<_> = updates
                        .iter()
                        .map(|update| {
                            if update.build == current_build {
                                language
                                    .text("{tag} · installiert", "{tag} · installed")
                                    .replace("{tag}", &update.tag)
                            } else {
                                update.tag.clone()
                            }
                        })
                        .collect();
                    let options: Vec<_> = labels
                        .iter()
                        .enumerate()
                        .map(|(index, label)| (index + 1, label.as_str()))
                        .collect();
                    select_with_placeholder(
                        ui,
                        "",
                        &mut selected,
                        &options,
                        Some(language.text("Version auswählen", "Choose version")),
                    );
                    selected
                        .checked_sub(1)
                        .and_then(|index| updates.get(index).copied())
                }
                Some(Err(error)) if !list.loading => {
                    let retry = ui.add_sized(
                        size,
                        egui::Button::new(
                            language.text("Versionsliste erneut laden", "Reload version list"),
                        ),
                    );
                    load |= activate(ui, &retry.on_hover_text(error.to_string()));
                    None
                }
                _ => {
                    let label = if list.result.is_none() || list.loading {
                        language.text("Versionen werden geladen …", "Loading versions…")
                    } else {
                        language.text("Keine Version verfügbar", "No version available")
                    };
                    ui.add_enabled_ui(false, |ui| {
                        ui.add_sized(size, egui::Button::new(label));
                    });
                    None
                }
            };
            let install = ui.add_enabled_ui(
                chosen.is_some_and(|update| update.build != current_build),
                |ui| {
                    ui.add_sized(
                        size,
                        egui::Button::new(language.text("Version installieren", "Install version")),
                    )
                },
            );
            if activate(ui, &install.inner) {
                chosen.cloned()
            } else {
                None
            }
        })
        .inner;
    list.selected = selected;

    if load {
        list.loading = true;
        let ctx = ui.ctx().clone();
        std::thread::spawn(move || {
            let result = runtime()
                .and_then(|rt| rt.block_on(async { GitHub::new()?.history(file, label).await }));
            if std::env::var_os("IPTV_DEMO").is_some() {
                let report = match &result {
                    Ok(updates) => format!("QA version history: {} packages", updates.len()),
                    Err(error) => format!("QA version history: {error:#}"),
                };
                eprintln!("{report}");
                #[cfg(target_os = "android")]
                if let Some(directory) = crate::platform::android::jni_bridge::storage_dir() {
                    let _ = std::fs::write(
                        Path::new(directory).join("release-history-qa.txt"),
                        &report,
                    );
                }
            }
            let mut list = history.lock().unwrap();
            list.loading = false;
            list.result = Some(result);
            list.selected = 0;
            ctx.request_repaint();
        });
    }

    update
}

pub fn status(result: Result<bool>, previous: bool) -> String {
    match result {
        Ok(false) if previous => "Keine frühere Version verfügbar.".into(),
        Ok(false) => "Du verwendest die aktuelle Version.".into(),
        Ok(true) => "Paket geprüft.".into(),
        Err(error) => error.to_string(),
    }
}

pub fn runtime() -> Result<tokio::runtime::Runtime> {
    Ok(tokio::runtime::Builder::new_current_thread()
        .enable_all()
        .build()?)
}

fn version(value: &str) -> Option<[u32; 4]> {
    let mut parts = value.split('.');
    let mut parsed = [
        parts.next()?.parse().ok()?,
        parts.next()?.parse().ok()?,
        parts.next()?.parse().ok()?,
        0,
    ];
    if let Some(revision) = parts.next() {
        let [digit @ b'1'..=b'9'] = revision.as_bytes() else {
            return None;
        };
        parsed[3] = u32::from(*digit - b'0');
    }
    parts.next().is_none().then_some(parsed)
}

fn release_version(tag: &str) -> Option<(&str, [u32; 4])> {
    let tag = tag.strip_prefix('v')?;
    let number = if let Some((number, suffix)) = tag.split_once('-') {
        if suffix != "beta" {
            let beta = suffix.strip_prefix("beta.")?;
            if beta.starts_with('0') || !beta.bytes().all(|b| b.is_ascii_digit()) || beta.is_empty()
            {
                return None;
            }
        }
        number
    } else {
        tag
    };
    let parsed = version(number)?;
    if parsed[3] != 0 && number != tag {
        return None;
    }
    Some((number, parsed))
}

fn eligible_release(release: &Release) -> Option<(&str, [u32; 4], bool)> {
    let (version, number) = release_version(&release.tag_name)?;
    (!release.draft && number >= MIN_UPDATE_VERSION).then_some((
        version,
        number,
        release.prerelease || release.tag_name.contains('-'),
    ))
}

fn select(
    releases: Vec<Release>,
    file: &str,
    label: &str,
    current_version: [u32; 4],
    current_build: u32,
    previous: bool,
    beta_updates: bool,
) -> Option<Update> {
    releases
        .into_iter()
        .filter_map(|release| {
            let (tag, version, beta) = eligible_release(&release)?;
            if beta && !beta_updates {
                return None;
            }
            let tag = tag.to_owned();
            let asset = release
                .assets
                .into_iter()
                .find(|asset| asset.name == file)?;
            let published_build = asset
                .label
                .as_deref()
                .and_then(|value| value.strip_prefix(label))
                .and_then(|value| value.parse::<u32>().ok())?;
            let eligible = if previous {
                version <= current_version && published_build < current_build
            } else {
                version >= current_version && published_build > current_build
            };
            eligible.then_some((
                (version, published_build),
                Update {
                    version: tag,
                    build: published_build,
                    beta,
                    tag: release.tag_name,
                    asset,
                },
            ))
        })
        .max_by_key(|(key, _)| *key)
        .map(|(_, update)| update)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn startup_retries_an_error_but_stops_after_success_or_the_last_attempt() {
        let now = Instant::now();
        let mut check = StartupCheck::default();
        assert!(check.due(now));
        assert!(!check.due(now));
        let retry = now + check.retry(now).unwrap();
        assert!(!check.due(now));
        assert!(check.due(retry));
        assert!(!check.due(retry + Duration::from_secs(60)));
        let last = retry + check.retry(retry).unwrap();
        assert!(check.due(last));
        assert!(check.retry(last).is_none());
        assert!(!check.due(last + Duration::from_secs(60)));
    }

    #[test]
    fn selects_the_newest_compatible_beta_with_an_exact_canonical_asset() {
        let releases = serde_json::from_value(serde_json::json!([
            {"tag_name":"v1.0.0","draft":true,"assets":[{"name":"file","browser_download_url":"https://github.com/tariktech7/dado-player/releases/download/test/1","size":42,"label":"build-50"}]},
            {"tag_name":"v0.6.0","draft":false,"assets":[{"name":"file","browser_download_url":"https://github.com/tariktech7/dado-player/releases/download/test/2","size":42,"label":"build-60"}]},
            {"tag_name":"v0.8.6-beta","draft":false,"assets":[{"name":"file","browser_download_url":"https://github.com/tariktech7/dado-player/releases/download/test/3","size":42,"label":"build-31"}]},
            {"tag_name":"v0.8.7-beta","draft":false,"assets":[{"name":"incoming-file","browser_download_url":"https://github.com/tariktech7/dado-player/releases/download/test/4","size":42,"label":"build-32"}]},
            {"tag_name":"v0.8.6-beta.2","draft":false,"assets":[{"name":"file","browser_download_url":"https://github.com/tariktech7/dado-player/releases/download/test/6","size":42,"label":"build-32"}]},
            {"tag_name":"v0.8.6-beta.0","draft":false,"assets":[{"name":"file","browser_download_url":"https://github.com/tariktech7/dado-player/releases/download/test/7","size":42,"label":"build-99"}]},
            {"tag_name":"v0.8.6","draft":false,"assets":[{"name":"file","browser_download_url":"https://github.com/tariktech7/dado-player/releases/download/test/5","size":42,"label":"build-30"}]}
        ])).unwrap();
        let update = select(releases, "file", "build-", [0, 8, 6, 0], 30, false, true).unwrap();
        assert_eq!(update.version, "0.8.6");
        assert_eq!(update.build, 32);
        assert!(update.asset.browser_download_url.ends_with("/6"));
        let older = select(
            vec![Release {
                tag_name: "v0.8.6-beta.2".into(),
                draft: false,
                prerelease: false,
                assets: vec![update.asset],
            }],
            "file",
            "build-",
            [0, 8, 7, 0],
            33,
            true,
            true,
        )
        .unwrap();
        assert_eq!(older.build, 32);
    }

    #[test]
    fn stable_revisions_upgrade_and_roll_back_in_order() {
        let releases = || {
            [
                ("v0.8.5", 23),
                ("v0.8.5.1", 24),
                ("v0.8.5.9", 25),
                ("v0.8.5.10", 30),
                ("v0.8.5.01", 31),
                ("v0.8.5.0", 32),
                ("v0.8.5.2-beta", 33),
            ]
            .into_iter()
            .map(|(tag, build)| Release {
                tag_name: tag.into(),
                draft: false,
                prerelease: false,
                assets: vec![Asset {
                    name: "file".into(),
                    label: Some(format!("build-{build}")),
                    browser_download_url: String::new(),
                    size: 42,
                    digest: None,
                }],
            })
            .collect()
        };
        let next = select(releases(), "file", "build-", [0, 8, 5, 0], 23, false, false).unwrap();
        assert_eq!((next.version.as_str(), next.build), ("0.8.5.9", 25));
        let previous = select(releases(), "file", "build-", [0, 8, 5, 9], 25, true, false).unwrap();
        assert_eq!((previous.version.as_str(), previous.build), ("0.8.5.1", 24));
        assert!(select(releases(), "file", "build-", [0, 8, 5, 9], 25, false, false).is_none());
        assert!(version("0.8.5.9").unwrap() < version("0.8.6").unwrap());
    }
}
