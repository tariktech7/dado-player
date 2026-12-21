use crate::{client::migrated_stream_id, parental, store::ProfileData, types::*};
use std::collections::{HashMap, HashSet};

/// The legacy sequence number is only evidence when the catalogue is still
/// active in memory or a saved title agrees with the current playlist.
pub(crate) fn keys(
    source: &Library,
    destination: &Library,
    profile: &Profile,
    saved: &ProfileData,
    trusted: bool,
) -> HashMap<String, String> {
    let titles: HashMap<_, _> = saved
        .history
        .iter()
        .map(|entry| (entry.key.as_str(), entry.title.as_str()))
        .collect();
    let channels: HashSet<_> = destination.channels.iter().map(|item| item.id).collect();
    let movies: HashSet<_> = destination.movies.iter().map(|item| item.id).collect();
    let mut keys = HashMap::new();
    let mut add = |old, name: &str, address: &str, movie| {
        let legacy = format!("live:{old}");
        let kind = if movie { "vod" } else { "live" };
        let existing = format!("{kind}:{old}");
        if !trusted
            && ![legacy.as_str(), existing.as_str()]
                .iter()
                .any(|key| titles.get(key).is_some_and(|title| *title == name))
        {
            return;
        }
        let Some(id) = migrated_stream_id(profile, address, movie) else {
            return;
        };
        if (if movie { &movies } else { &channels }).contains(&id) {
            let key = format!("{kind}:{id}");
            keys.insert(legacy, key.clone());
            keys.insert(existing, key);
        }
    };
    for channel in &source.channels {
        add(channel.id, &channel.name, &channel.stream_url, false);
    }
    for movie in &source.movies {
        add(movie.id, &movie.name, &movie.stream_url, true);
    }
    keys
}

pub(crate) fn data(source: &ProfileData, keys: &HashMap<String, String>) -> ProfileData {
    fn times(
        source: &HashMap<String, u64>,
        keys: &HashMap<String, String>,
    ) -> HashMap<String, u64> {
        let mut result = HashMap::new();
        for (old, value) in source {
            if let Some(new) = keys.get(old) {
                let entry = result.entry(new.clone()).or_insert(0_u64);
                *entry = (*entry).max(*value);
            }
        }
        result
    }
    let mut seen = HashSet::new();
    let mut history: Vec<_> = source.history.iter().collect();
    history.sort_by_key(|row| std::cmp::Reverse(row.ts));
    ProfileData {
        favorites: source
            .favorites
            .iter()
            .filter_map(|key| keys.get(key).cloned())
            .collect(),
        progress: times(&source.progress, keys),
        durations: times(&source.durations, keys),
        history: history
            .into_iter()
            .filter_map(|row| {
                let key = keys.get(&row.key)?.clone();
                seen.insert(key.clone())
                    .then(|| HistEntry { key, ..row.clone() })
            })
            .collect(),
    }
}

pub(crate) fn playlist_keys(library: &Library, source: &ProfileData) -> HashMap<String, String> {
    let movies = library.movies.iter().map(|item| {
        (
            format!("live:{}", item.id),
            (format!("vod:{}", item.id), item.name.as_str()),
        )
    });
    let episodes = library.m3u_episodes.values().flatten().map(|item| {
        (
            format!("live:{}", item.id),
            (
                format!("ep:{}:{}", item.series_id, item.id),
                item.title.as_str(),
            ),
        )
    });
    let candidates: HashMap<_, _> = movies.chain(episodes).collect();
    let titles: HashMap<_, _> = source
        .history
        .iter()
        .map(|row| (row.key.as_str(), row.title.as_str()))
        .collect();
    source
        .favorites
        .iter()
        .chain(source.progress.keys())
        .chain(source.durations.keys())
        .chain(source.history.iter().map(|row| &row.key))
        .map(|key| {
            let replacement = candidates
                .get(key)
                .filter(|(_, title)| titles.get(key.as_str()).is_none_or(|old| old == title))
                .map_or_else(|| key.clone(), |(replacement, _)| replacement.clone());
            (key.clone(), replacement)
        })
        .collect()
}

pub(crate) fn policy(
    policy: &parental::Policy,
    old: &str,
    new: &str,
    keys: &HashMap<String, String>,
) -> Option<parental::Policy> {
    let prefix = parental::scoped_key(old, "");
    let mut result = policy.clone();
    for key in policy
        .blocked
        .iter()
        .filter_map(|key| key.strip_prefix(&prefix))
    {
        // A missing match must never turn off a parental restriction.
        result
            .blocked
            .insert(parental::scoped_key(new, keys.get(key)?));
    }
    Some(result)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn migration_preserves_matching_data_and_never_uses_an_unconfirmed_numeric_key() {
        let playlist = crate::client::parse_m3u(
            "#EXTM3U\n#EXTINF:-1,News\nhttp://localhost/live/demo/demo/123.ts\n#EXTINF:-1,Film\nhttp://localhost/movie/demo/demo/456.mkv\n#EXTINF:-1,New row\nhttp://localhost/live/demo/demo/1.ts",
        );
        let mut destination = playlist.clone();
        destination.channels[0].id = 123;
        destination.channels[1].id = 1;
        destination.movies[0].id = 456;
        let mut profile = Profile::new("Fixture", ProfileKind::Xtream);
        profile.host = "http://localhost".into();
        profile.username = "demo".into();
        profile.password = "demo".into();
        profile.m3u_upgraded = true;
        let original = ProfileData {
            favorites: ["live:1", "live:2", "live:3"]
                .into_iter()
                .map(str::to_owned)
                .collect(),
            history: vec![
                HistEntry {
                    key: "live:1".into(),
                    title: "News".into(),
                    sub: String::new(),
                    ts: 1,
                },
                HistEntry {
                    key: "live:2".into(),
                    title: "Film".into(),
                    sub: String::new(),
                    ts: 2,
                },
                HistEntry {
                    key: "live:3".into(),
                    title: "Old row".into(),
                    sub: String::new(),
                    ts: 3,
                },
            ],
            progress: HashMap::from([("live:2".into(), 18)]),
            durations: HashMap::from([("live:2".into(), 42)]),
        };
        let keys = keys(&playlist, &destination, &profile, &original, false);
        let migrated = data(&original, &keys);
        let local = data(&original, &playlist_keys(&playlist, &original));
        assert_eq!(local.progress.get("vod:2"), Some(&18));
        assert!(local.favorites.contains("live:1") && local.favorites.contains("live:3"));
        assert_eq!(
            migrated.favorites,
            HashSet::from(["live:123".into(), "vod:456".into()])
        );
        assert_eq!(migrated.progress.get("vod:456"), Some(&18));
        assert_eq!(migrated.durations.get("vod:456"), Some(&42));
        assert_eq!(migrated.history[0].key, "vod:456");
        assert_eq!(migrated.history.len(), 2);
        assert_eq!(original.favorites.len(), 3);

        let mut pin = parental::Policy::default();
        pin.blocked
            .insert(parental::scoped_key(&profile.id, "live:2"));
        let new_id = profile.data_id();
        let migrated = policy(&pin, &profile.id, &new_id, &keys).unwrap();
        assert!(migrated
            .blocked
            .contains(&parental::scoped_key(&new_id, "vod:456")));
        assert!(migrated
            .blocked
            .contains(&parental::scoped_key(&profile.id, "live:2")));
        pin.blocked
            .insert(parental::scoped_key(&profile.id, "live:3"));
        assert!(policy(&pin, &profile.id, &new_id, &keys).is_none());
    }
}
