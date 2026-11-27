//! Lumora: subtitles from the enabled subtitle add-ons (OpenSubtitles, SubSense, Cuetrove…),
//! asked with the Stremio protocol (`subtitles/{type}/{id}/videoHash=…&videoSize=…&filename=….json`)
//! for the stream that plays, so add-ons that match by file can pick the exact release.
//!
//! The UI gets keys, add-on names, languages and labels; subtitle URLs stay in Rust and are added
//! to the player by key.

use nuvio_core::client::AddonClient;
use nuvio_core::manifest::AddonManifest;
use nuvio_core::url::{build_resource_url, encode_path_segment};
use serde::Serialize;
use serde_json::Value;
use std::collections::HashMap;
use std::sync::Mutex;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SubtitleEntry {
    pub key: String,
    pub addon_name: String,
    /// As the add-on sent it ("eng", "ara", "pt-BR", "Arabic"…); normalized in the UI.
    pub lang: String,
    pub label: Option<String>,
}

#[derive(Default)]
pub struct SubtitleCache {
    urls: Mutex<HashMap<String, (String, String, String)>>,
}

impl SubtitleCache {
    /// URL, title shown in the player and language of a key from the last search.
    pub fn get(&self, key: &str) -> Option<(String, String, String)> {
        self.urls.lock().expect("subtitle cache").get(key).cloned()
    }
}

/// File hints of the playing stream (empty when unknown).
#[derive(Default, Clone)]
pub struct VideoHints {
    pub hash: Option<String>,
    pub size: Option<i64>,
    pub filename: Option<String>,
}

fn extra(h: &VideoHints) -> Option<String> {
    let mut parts = Vec::new();
    if let Some(hash) = h.hash.as_deref().filter(|v| !v.is_empty()) {
        parts.push(format!("videoHash={}", encode_path_segment(hash)));
    }
    if let Some(size) = h.size.filter(|v| *v > 0) {
        parts.push(format!("videoSize={size}"));
    }
    if let Some(name) = h.filename.as_deref().filter(|v| !v.is_empty()) {
        parts.push(format!("filename={}", encode_path_segment(name)));
    }
    (!parts.is_empty()).then(|| parts.join("&"))
}

fn parse(payload: &str) -> Vec<(String, String, Option<String>)> {
    let Ok(root) = serde_json::from_str::<Value>(payload) else { return vec![] };
    root.get("subtitles")
        .and_then(Value::as_array)
        .map(|list| {
            list.iter()
                .filter_map(|s| {
                    let url = s.get("url")?.as_str()?.trim().to_string();
                    if url.is_empty() {
                        return None;
                    }
                    let lang = s.get("lang").and_then(Value::as_str).unwrap_or("und").trim().to_string();
                    let label = ["label", "title", "name"].iter().find_map(|k| s.get(*k).and_then(Value::as_str)).map(str::to_string);
                    Some((url, lang, label))
                })
                .collect()
        })
        .unwrap_or_default()
}

/// Asks every enabled add-on that serves `subtitles` for this title, in add-on order.
pub async fn search(client: &AddonClient, cache: &SubtitleCache, manifests: &[AddonManifest], content_type: &str, id: &str, hints: &VideoHints) -> Vec<SubtitleEntry> {
    let extra = extra(hints);
    // Anime catalogs use their own type ("anime"); subtitle add-ons such as SubSense only declare
    // movie/series, so like the original Nuvio an anime is asked as a series (or a movie).
    let types: Vec<&str> = match content_type {
        "movie" | "series" => vec![content_type],
        other => vec![other, "series", "movie"],
    };
    let targets: Vec<(&AddonManifest, &str)> = manifests
        .iter()
        .filter_map(|m| types.iter().find(|t| m.supports_resource("subtitles", t, id)).map(|t| (m, *t)))
        .collect();
    let tasks: Vec<_> = targets
        .iter()
        .map(|(m, content_type)| {
            let client = client.clone();
            let name = m.name.clone();
            let with_extra = build_resource_url(&m.transport_url, "subtitles", content_type, id, extra.as_deref());
            let plain = build_resource_url(&m.transport_url, "subtitles", content_type, id, None);
            tauri::async_runtime::spawn(async move {
                let mut found = match client.get_text(&with_extra, false).await {
                    Ok(p) => parse(&p),
                    Err(_) => vec![],
                };
                // Some add-ons only answer the plain address.
                if found.is_empty() && with_extra != plain {
                    if let Ok(p) = client.get_text(&plain, false).await {
                        found = parse(&p);
                    }
                }
                (name, found)
            })
        })
        .collect();
    let mut out = Vec::new();
    let mut urls = HashMap::new();
    for (group, task) in tasks.into_iter().enumerate() {
        let Ok((addon, list)) = task.await else { continue };
        for (i, (url, lang, label)) in list.into_iter().enumerate() {
            let key = format!("s{group}:{i}");
            let title = match &label {
                Some(l) if !l.is_empty() => format!("{l} · {addon}"),
                _ => format!("{lang} · {addon}"),
            };
            urls.insert(key.clone(), (url, title, lang.clone()));
            out.push(SubtitleEntry { key, addon_name: addon.clone(), lang, label });
        }
    }
    *cache.urls.lock().expect("subtitle cache") = urls;
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_stremio_subtitles_and_builds_file_hints() {
        let p = r#"{"subtitles":[{"id":"1","url":"https://s.test/a.srt","lang":"ara"},{"url":"","lang":"eng"},{"url":"https://s.test/b.vtt","lang":"eng","label":"SDH"}]}"#;
        let got = parse(p);
        assert_eq!(got.len(), 2);
        assert_eq!(got[1].2.as_deref(), Some("SDH"));
        let h = VideoHints { hash: Some("abc".into()), size: Some(12), filename: Some("A B.mkv".into()) };
        assert_eq!(extra(&h).unwrap(), "videoHash=abc&videoSize=12&filename=A%20B.mkv");
    }
}
