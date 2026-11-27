//! Lumora AI subtitles, with the user's own API keys (Claude, OpenAI, Gemini).
//!
//! Two modes, both writing an SRT file next to the player and showing it as a subtitle track that
//! grows while you watch:
//! - `translate`: an add-on subtitle in another language (for example English) is downloaded and
//!   translated line by line, starting at the current position. Any of the three providers.
//! - `listen`: no subtitle at all. Slices of the stream's audio (20 s, decoded ahead of the
//!   playhead by a hidden mpv core) are sent to speech-to-text and translated. OpenAI (Whisper +
//!   a chat model, or the translator the user picked) or Gemini (hears and translates in one
//!   call). Claude does not take audio, so it can only be the translator.
//!
//! Keys are stored encrypted for the current Windows user (DPAPI) in `%APPDATA%\Lumora\ai.bin` and
//! never reach the UI.

use crate::AppState;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::BTreeMap;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;
use tauri::{AppHandle, Emitter, Manager, State};

const CLAUDE_URL: &str = "https://api.anthropic.com/v1/messages";
const OPENAI_CHAT_URL: &str = "https://api.openai.com/v1/chat/completions";
const OPENAI_STT_URL: &str = "https://api.openai.com/v1/audio/transcriptions";
const GEMINI_BASE: &str = "https://generativelanguage.googleapis.com/v1beta/models";

/// Audio slice length and how far ahead of the playhead the listener works.
const SLICE_SECONDS: f64 = 20.0;
const LEAD_SECONDS: f64 = 80.0;
const BATCH_LINES: usize = 30;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
struct AiConfig {
    claude_key: String,
    openai_key: String,
    gemini_key: String,
    /// "auto" | "claude" | "openai" | "gemini"
    translator: String,
    /// "auto" | "openai" | "gemini"
    listener: String,
    claude_model: String,
    openai_model: String,
    openai_stt_model: String,
    gemini_model: String,
    /// Offer AI subtitles automatically when no subtitle exists in the user's language.
    auto_fallback: bool,
}

impl Default for AiConfig {
    fn default() -> Self {
        Self {
            claude_key: String::new(),
            openai_key: String::new(),
            gemini_key: String::new(),
            translator: "auto".into(),
            listener: "auto".into(),
            claude_model: "claude-opus-5-5".into(),
            openai_model: "gpt-4.1-mini".into(),
            openai_stt_model: "whisper-1".into(),
            gemini_model: "gemini-2.5-flash".into(),
            auto_fallback: true,
        }
    }
}

fn config_path() -> Result<PathBuf, String> {
    Ok(nuvio_store::nextgen::default_app_dir().map_err(|e| e.to_string())?.join("ai.bin"))
}

fn load_config() -> AiConfig {
    let Ok(path) = config_path() else { return AiConfig::default() };
    let Ok(cipher) = std::fs::read(&path) else { return AiConfig::default() };
    nuvio_sync::crypto::unprotect(&cipher)
        .ok()
        .and_then(|plain| serde_json::from_slice(&plain).ok())
        .unwrap_or_default()
}

fn save_config(cfg: &AiConfig) -> Result<(), String> {
    let path = config_path()?;
    let plain = serde_json::to_vec(cfg).map_err(|e| e.to_string())?;
    let cipher = nuvio_sync::crypto::protect(&plain)?;
    let tmp = path.with_extension("bin.tmp");
    std::fs::write(&tmp, cipher).map_err(|e| e.to_string())?;
    std::fs::rename(&tmp, &path).map_err(|e| e.to_string())
}

#[derive(Debug, Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AiRun {
    pub active: bool,
    /// "translate" | "listen"
    pub mode: String,
    /// "starting" | "working" | "ready" | "error" | "stopped"
    pub state: String,
    /// Translated lines so far / total (translate mode).
    pub done: usize,
    pub total: usize,
    /// Seconds of the video covered (listen mode).
    pub covered_until: f64,
    pub target: String,
    pub provider: String,
    pub message: Option<String>,
    /// Full mode: "extracting" | "transcribing" | "translating" | "done".
    pub phase: String,
}

#[derive(Default)]
pub struct AiState {
    run: Mutex<AiRun>,
    stop: Mutex<Option<Arc<AtomicBool>>>,
}

impl AiState {
    /// Stops the running job (player closed, new episode, user turned it off).
    pub fn stop(&self) {
        if let Some(flag) = self.stop.lock().expect("ai stop").take() {
            flag.store(true, Ordering::SeqCst);
        }
        let mut run = self.run.lock().expect("ai run");
        if run.active {
            run.active = false;
            run.state = "stopped".into();
        }
    }
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AiStatus {
    has_claude: bool,
    has_openai: bool,
    has_gemini: bool,
    translator: String,
    listener: String,
    claude_model: String,
    openai_model: String,
    openai_stt_model: String,
    gemini_model: String,
    auto_fallback: bool,
    /// Provider used for each mode right now ("" when no key allows it).
    translate_with: String,
    listen_with: String,
    run: AiRun,
}

fn translator_of(cfg: &AiConfig) -> Option<&'static str> {
    let has = |p: &str| match p {
        "claude" => !cfg.claude_key.is_empty(),
        "openai" => !cfg.openai_key.is_empty(),
        "gemini" => !cfg.gemini_key.is_empty(),
        _ => false,
    };
    for p in ["claude", "openai", "gemini"] {
        if cfg.translator == p && has(p) {
            return Some(p);
        }
    }
    ["claude", "openai", "gemini"].into_iter().find(|p| has(p))
}

fn listener_of(cfg: &AiConfig) -> Option<&'static str> {
    let has = |p: &str| match p {
        "openai" => !cfg.openai_key.is_empty(),
        "gemini" => !cfg.gemini_key.is_empty(),
        _ => false,
    };
    for p in ["openai", "gemini"] {
        if cfg.listener == p && has(p) {
            return Some(p);
        }
    }
    ["openai", "gemini"].into_iter().find(|p| has(p))
}

fn status_of(cfg: &AiConfig, state: &AiState) -> AiStatus {
    AiStatus {
        has_claude: !cfg.claude_key.is_empty(),
        has_openai: !cfg.openai_key.is_empty(),
        has_gemini: !cfg.gemini_key.is_empty(),
        translator: cfg.translator.clone(),
        listener: cfg.listener.clone(),
        claude_model: cfg.claude_model.clone(),
        openai_model: cfg.openai_model.clone(),
        openai_stt_model: cfg.openai_stt_model.clone(),
        gemini_model: cfg.gemini_model.clone(),
        auto_fallback: cfg.auto_fallback,
        translate_with: translator_of(cfg).unwrap_or_default().into(),
        listen_with: listener_of(cfg).unwrap_or_default().into(),
        run: state.run.lock().expect("ai run").clone(),
    }
}

#[tauri::command]
pub fn ai_status(state: State<'_, AppState>) -> AiStatus {
    status_of(&load_config(), &state.ai)
}

/// Saves (or, with an empty key, removes) one provider's key.
#[tauri::command]
pub fn ai_set_key(state: State<'_, AppState>, provider: String, key: String) -> Result<AiStatus, String> {
    let mut cfg = load_config();
    let key = key.trim().to_string();
    match provider.as_str() {
        "claude" => cfg.claude_key = key,
        "openai" => cfg.openai_key = key,
        "gemini" => cfg.gemini_key = key,
        _ => return Err("unknown provider".into()),
    }
    save_config(&cfg)?;
    Ok(status_of(&cfg, &state.ai))
}

#[tauri::command]
pub fn ai_clear_key(state: State<'_, AppState>, provider: String) -> Result<AiStatus, String> {
    ai_set_key(state, provider, String::new())
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AiOptions {
    translator: String,
    listener: String,
    claude_model: String,
    openai_model: String,
    openai_stt_model: String,
    gemini_model: String,
    auto_fallback: bool,
}

#[tauri::command]
pub fn ai_set_config(state: State<'_, AppState>, options: AiOptions) -> Result<AiStatus, String> {
    let mut cfg = load_config();
    let pick = |v: String, fallback: &str| if v.trim().is_empty() { fallback.to_string() } else { v.trim().to_string() };
    let d = AiConfig::default();
    cfg.translator = pick(options.translator, "auto");
    cfg.listener = pick(options.listener, "auto");
    cfg.claude_model = pick(options.claude_model, &d.claude_model);
    cfg.openai_model = pick(options.openai_model, &d.openai_model);
    cfg.openai_stt_model = pick(options.openai_stt_model, &d.openai_stt_model);
    cfg.gemini_model = pick(options.gemini_model, &d.gemini_model);
    cfg.auto_fallback = options.auto_fallback;
    save_config(&cfg)?;
    Ok(status_of(&cfg, &state.ai))
}

#[tauri::command]
pub fn ai_stop(state: State<'_, AppState>) {
    state.ai.stop();
}

/// Starts AI subtitles for the current session: `translate` an add-on subtitle (`subtitle_key`),
/// or `listen` to the audio. `target_name` is the target language in English ("Arabic").
#[tauri::command]
pub fn ai_start(app: AppHandle, state: State<'_, AppState>, mode: String, subtitle_key: Option<String>, target_lang: String, target_name: String) -> Result<AiStatus, String> {
    let cfg = load_config();
    let provider = match mode.as_str() {
        "translate" => translator_of(&cfg).ok_or("AI_NO_TRANSLATOR")?,
        "listen" | "full" => listener_of(&cfg).ok_or("AI_NO_LISTENER")?,
        _ => return Err("unknown mode".into()),
    };
    state.ai.stop();
    let flag = Arc::new(AtomicBool::new(false));
    *state.ai.stop.lock().expect("ai stop") = Some(flag.clone());
    *state.ai.run.lock().expect("ai run") = AiRun {
        active: true,
        mode: mode.clone(),
        state: "starting".into(),
        target: target_lang.clone(),
        provider: provider.into(),
        ..Default::default()
    };
    let session = state.session.load(Ordering::SeqCst);
    let job = Job { app: app.clone(), stop: flag, session, cfg, target_lang, target_name, title: String::new() };
    tauri::async_runtime::spawn(async move {
        let result = match mode.as_str() {
            "translate" => run_translate(job.clone(), subtitle_key.unwrap_or_default()).await,
            "full" => run_full(job.clone()).await,
            _ => run_listen(job.clone()).await,
        };
        if let Err(e) = result {
            if !job.stop.load(Ordering::SeqCst) {
                job.update(|r| {
                    r.active = false;
                    r.state = "error".into();
                    r.message = Some(e);
                });
            }
        }
    });
    Ok(status_of(&load_config(), &state.ai))
}

#[derive(Clone)]
struct Job {
    app: AppHandle,
    stop: Arc<AtomicBool>,
    session: u64,
    cfg: AiConfig,
    target_lang: String,
    target_name: String,
    title: String,
}

impl Job {
    fn state(&self) -> tauri::State<'_, AppState> {
        self.app.state::<AppState>()
    }

    fn alive(&self) -> bool {
        !self.stop.load(Ordering::SeqCst) && self.state().session.load(Ordering::SeqCst) == self.session
    }

    fn update(&self, change: impl FnOnce(&mut AiRun)) {
        let run = {
            let state = self.state();
            let mut run = state.ai.run.lock().expect("ai run");
            change(&mut run);
            run.clone()
        };
        let _ = self.app.emit("ai-status", run);
    }

    /// Position, duration and selected audio track of the player.
    fn player(&self) -> Option<(f64, f64, String)> {
        self.state()
            .with_player(|p| {
                let s = p.snapshot();
                Ok((s.time_pos, s.duration, s.aid.clone().unwrap_or_else(|| "auto".into())))
            })
            .ok()
    }

    fn srt_path(&self) -> Result<PathBuf, String> {
        let base = std::env::var_os("LOCALAPPDATA").ok_or("no LOCALAPPDATA")?;
        let dir = PathBuf::from(base).join("Lumora").join("ai-subtitles");
        std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
        Ok(dir.join(format!("session-{}-{}.srt", self.session, self.target_lang)))
    }
}

/// Subtitle cues by start time (ms) → (end ms, text).
type Cues = BTreeMap<i64, (i64, String)>;

fn srt_time(ms: i64) -> String {
    let ms = ms.max(0);
    format!("{:02}:{:02}:{:02},{:03}", ms / 3_600_000, ms / 60_000 % 60, ms / 1000 % 60, ms % 1000)
}

/// Netflix timed-text rules: at most 42 characters per line and 2 lines (broken at the space
/// nearest the middle), on screen 1–7 s, never overlapping the next subtitle.
const MAX_LINE: usize = 42;

fn wrap_cue(text: &str) -> String {
    let text = text.split_whitespace().collect::<Vec<_>>().join(" ");
    // Two speakers in one cue keep their "- " lines.
    if text.contains("\n") || text.chars().count() <= MAX_LINE {
        return text;
    }
    let chars: Vec<char> = text.chars().collect();
    let mid = chars.len() / 2;
    let split = (0..chars.len())
        .filter(|&i| chars[i] == ' ')
        .min_by_key(|&i| (i as i64 - mid as i64).abs());
    match split {
        Some(i) => format!("{}\n{}", chars[..i].iter().collect::<String>().trim(), chars[i + 1..].iter().collect::<String>().trim()),
        None => text,
    }
}

fn write_srt(path: &PathBuf, cues: &Cues) -> Result<(), String> {
    let list: Vec<(&i64, &(i64, String))> = cues.iter().collect();
    let mut out = String::new();
    for (i, (start, (end, text))) in list.iter().enumerate() {
        let start = **start;
        let mut end = (*end).clamp(start + 1000, start + 7000);
        if let Some((next, _)) = list.get(i + 1) {
            end = end.min(**next - 80).max(start + 500);
        }
        out.push_str(&format!("{}\n{} --> {}\n{}\n\n", i + 1, srt_time(start), srt_time(end), wrap_cue(text)));
    }
    let tmp = path.with_extension("srt.tmp");
    std::fs::write(&tmp, out).map_err(|e| e.to_string())?;
    std::fs::rename(&tmp, path).map_err(|e| e.to_string())
}

/// Shows the file in the player the first time, re-reads it afterwards.
fn publish(job: &Job, path: &PathBuf, track: &mut Option<i64>) -> Result<(), String> {
    use nuvio_player::PlayerCommand;
    let state = job.state();
    if let Some(id) = *track {
        return state.with_player(|p| p.execute(&PlayerCommand::ReloadSubtitle { id }).map_err(|e| e.to_string()));
    }
    let url = path.to_string_lossy().into_owned();
    state.with_player(|p| {
        p.execute(&PlayerCommand::AddSubtitleTrack { url: url.clone(), title: job.title.clone(), lang: job.target_lang.clone() })
            .map_err(|e| e.to_string())
    })?;
    // The id of the new track, by its title (needed for sub-reload).
    for _ in 0..20 {
        let found = state
            .with_player(|p| Ok(p.snapshot().tracks.iter().rev().find(|t| t.kind == "sub" && t.external && t.title.as_deref() == Some(job.title.as_str())).map(|t| t.id)))
            .ok()
            .flatten();
        if found.is_some() {
            *track = found;
            break;
        }
        std::thread::sleep(Duration::from_millis(100));
    }
    Ok(())
}

// ---------- subtitle files ----------

fn parse_time(t: &str) -> Option<i64> {
    let t = t.trim().replace(',', ".");
    let t = t.split_whitespace().next()?;
    let parts: Vec<&str> = t.split(':').collect();
    let (h, m, s) = match parts.as_slice() {
        [h, m, s] => (h.parse::<i64>().ok()?, m.parse::<i64>().ok()?, *s),
        [m, s] => (0, m.parse::<i64>().ok()?, *s),
        _ => return None,
    };
    let secs: f64 = s.parse().ok()?;
    Some((h * 3600 + m * 60) * 1000 + (secs * 1000.0).round() as i64)
}

/// SRT and WebVTT cues (tags and ASS overrides removed).
fn parse_subtitles(text: &str) -> Vec<(i64, i64, String)> {
    let text = text.replace("\r\n", "\n").replace('\r', "\n");
    let mut out = Vec::new();
    for block in text.split("\n\n") {
        let lines: Vec<&str> = block.lines().filter(|l| !l.trim().is_empty()).collect();
        let Some(pos) = lines.iter().position(|l| l.contains("-->")) else { continue };
        let mut it = lines[pos].split("-->");
        let (Some(a), Some(b)) = (it.next().and_then(parse_time), it.next().and_then(parse_time)) else { continue };
        let body: Vec<String> = lines[pos + 1..]
            .iter()
            .map(|l| {
                let mut s = String::new();
                let mut skip = 0;
                for c in l.chars() {
                    match c {
                        '<' | '{' => skip += 1,
                        '>' | '}' if skip > 0 => skip -= 1,
                        _ if skip == 0 => s.push(c),
                        _ => {}
                    }
                }
                s.trim().to_string()
            })
            .filter(|l| !l.is_empty())
            .collect();
        if !body.is_empty() {
            out.push((a, b, body.join("\n")));
        }
    }
    out
}

// ---------- providers ----------

fn client() -> reqwest::Client {
    reqwest::Client::builder().timeout(Duration::from_secs(120)).build().expect("http client")
}

async fn read_json(resp: reqwest::Response, who: &str) -> Result<Value, String> {
    let status = resp.status();
    let body = resp.text().await.map_err(|e| format!("{who}: {e}"))?;
    let v: Value = serde_json::from_str(&body).map_err(|_| format!("{who}: HTTP {status}"))?;
    if !status.is_success() {
        let msg = v.pointer("/error/message").and_then(Value::as_str).unwrap_or("request failed");
        return Err(format!("{who}: HTTP {} — {msg}", status.as_u16()));
    }
    Ok(v)
}

/// Text of a JSON object or array inside a model answer (tolerates code fences).
fn json_in(text: &str) -> Option<Value> {
    let start = text.find(['{', '['])?;
    let end = text.rfind(['}', ']'])?;
    serde_json::from_str(&text[start..=end]).ok()
}

fn system_prompt(target: &str) -> String {
    let arabic = if target.eq_ignore_ascii_case("Arabic") {
        " Write fluent Modern Standard Arabic like professional Crunchyroll / Netflix Arabic anime subtitles: natural, not literal, \
no diacritics, Arabic punctuation (، ؟), character names and attack names written in Arabic letters, consistent across the episode."
    } else {
        ""
    };
    format!(
        "You are a professional subtitle translator for streaming services (Netflix, Crunchyroll). Translate into {target}.{arabic} \
Rules: each item is one subtitle spoken by one character — never merge two items and never move words between items; \
keep the meaning and the tone of each speaker (who is angry, joking, polite); keep names and terms consistent with the context; \
keep it short and readable (at most about 84 characters per item); no notes, no brackets for sound effects unless they are in the source. \
Input is JSON {{\"context\": [...earlier lines with their translation...], \"transcript\": \"optional full episode text\", \"lines\": [...]}}. \
Answer with JSON only: {{\"lines\": [...]}} with exactly the same number of items as \"lines\", in the same order."
    )
}

async fn chat(job: &Job, provider: &str, system: &str, user: &str) -> Result<String, String> {
    let http = client();
    let cfg = &job.cfg;
    match provider {
        "claude" => {
            let model = cfg.claude_model.as_str();
            let mut body = json!({
                "model": model,
                "max_tokens": 16000,
                "system": system,
                "messages": [{"role": "user", "content": user}],
            });
            // Fast translations: low effort on models that take it; server-side fallback on refusal.
            let modern = ["claude-opus-5", "claude-sonnet-5", "claude-haiku-5", "claude-fable-5"].iter().any(|p| model.starts_with(p));
            if modern {
                body["output_config"] = json!({"effort": "low"});
            }
            let fallback = ["claude-fable-5-2", "claude-fable-5-1", "claude-opus-5-5", "claude-opus-5", "claude-sonnet-5-5"].contains(&model);
            let mut req = http
                .post(CLAUDE_URL)
                .header("x-api-key", &cfg.claude_key)
                .header("anthropic-version", "2026-10-21")
                .header("content-type", "application/json");
            if fallback {
                body["fallbacks"] = json!("default");
                req = req.header("anthropic-beta", "server-side-fallback-2026-07-01");
            }
            let v = read_json(req.json(&body).send().await.map_err(|e| format!("Claude: {e}"))?, "Claude").await?;
            if v.get("stop_reason").and_then(Value::as_str) == Some("refusal") {
                return Err("Claude: refused".into());
            }
            Ok(v.get("content")
                .and_then(Value::as_array)
                .map(|c| c.iter().filter(|b| b.get("type").and_then(Value::as_str) == Some("text")).filter_map(|b| b.get("text").and_then(Value::as_str)).collect::<Vec<_>>().join(""))
                .unwrap_or_default())
        }
        "openai" => {
            let body = json!({
                "model": cfg.openai_model,
                "messages": [{"role": "system", "content": system}, {"role": "user", "content": user}],
                "response_format": {"type": "json_object"},
            });
            let resp = http.post(OPENAI_CHAT_URL).bearer_auth(&cfg.openai_key).json(&body).send().await.map_err(|e| format!("OpenAI: {e}"))?;
            let v = read_json(resp, "OpenAI").await?;
            Ok(v.pointer("/choices/0/message/content").and_then(Value::as_str).unwrap_or_default().to_string())
        }
        _ => {
            let body = json!({
                "systemInstruction": {"parts": [{"text": system}]},
                "contents": [{"role": "user", "parts": [{"text": user}]}],
                "generationConfig": {"responseMimeType": "application/json"},
            });
            let url = format!("{GEMINI_BASE}/{}:generateContent", cfg.gemini_model);
            let resp = http.post(url).header("x-goog-api-key", &cfg.gemini_key).json(&body).send().await.map_err(|e| format!("Gemini: {e}"))?;
            let v = read_json(resp, "Gemini").await?;
            Ok(gemini_text(&v))
        }
    }
}

fn gemini_text(v: &Value) -> String {
    v.pointer("/candidates/0/content/parts")
        .and_then(Value::as_array)
        .map(|p| p.iter().filter_map(|x| x.get("text").and_then(Value::as_str)).collect::<Vec<_>>().join(""))
        .unwrap_or_default()
}

/// Translates lines, keeping count and order (missing items fall back to the source line).
/// `context`: the previous lines with their translation; `transcript`: the whole episode (full mode).
async fn translate_lines(job: &Job, provider: &str, lines: &[String], context: &[(String, String)], transcript: Option<&str>) -> Result<Vec<String>, String> {
    if lines.is_empty() {
        return Ok(vec![]);
    }
    let ctx: Vec<Value> = context.iter().map(|(a, b)| json!({ "source": a, "translation": b })).collect();
    let mut payload = json!({ "context": ctx, "lines": lines });
    if let Some(t) = transcript {
        payload["transcript"] = json!(t);
    }
    let answer = chat(job, provider, &system_prompt(&job.target_name), &payload.to_string()).await?;
    let v = json_in(&answer).ok_or("AI: answer is not JSON")?;
    let arr = v.get("lines").and_then(Value::as_array).or_else(|| v.as_array()).ok_or("AI: no lines in answer")?;
    Ok(lines
        .iter()
        .enumerate()
        .map(|(i, src)| arr.get(i).and_then(Value::as_str).map(str::to_string).filter(|s| !s.trim().is_empty()).unwrap_or_else(|| src.clone()))
        .collect())
}

fn b64(data: &[u8]) -> String {
    const T: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::with_capacity(data.len().div_ceil(3) * 4);
    for chunk in data.chunks(3) {
        let n = (chunk[0] as u32) << 16 | (*chunk.get(1).unwrap_or(&0) as u32) << 8 | *chunk.get(2).unwrap_or(&0) as u32;
        out.push(T[(n >> 18) as usize & 63] as char);
        out.push(T[(n >> 12) as usize & 63] as char);
        out.push(if chunk.len() > 1 { T[(n >> 6) as usize & 63] as char } else { '=' });
        out.push(if chunk.len() > 2 { T[n as usize & 63] as char } else { '=' });
    }
    out
}

/// Whisper words → subtitle lines: a new line at every pause of 0.45 s or more (usually a new
/// speaker), at the end of a sentence once the line is 1.2 s long, or past 80 characters / 6 s.
fn lines_from_words(words: &[(f64, f64, String)], spaced: bool) -> Vec<(f64, f64, String)> {
    let mut out: Vec<(f64, f64, String)> = Vec::new();
    let mut cur: Option<(f64, f64, String)> = None;
    for (a, b, w) in words {
        let w = w.trim();
        if w.is_empty() {
            continue;
        }
        if let Some((cs, ce, text)) = &mut cur {
            let gap = a - *ce;
            let ends_sentence = text.ends_with(['.', '?', '!', '。', '？', '！', '…']);
            let long = text.chars().count() > 80 || b - *cs > 6.0;
            if gap >= 0.45 || long || (ends_sentence && *ce - *cs >= 1.2) {
                out.push(cur.take().unwrap());
            }
        }
        match &mut cur {
            Some((_, ce, text)) => {
                if spaced {
                    text.push(' ');
                }
                text.push_str(w);
                *ce = *b;
            }
            None => cur = Some((*a, *b, w.to_string())),
        }
    }
    out.extend(cur);
    out
}

/// Speech in a WAV slice → source-language subtitle lines (seconds relative to the slice).
async fn transcribe(job: &Job, listener: &str, wav: Vec<u8>) -> Result<Vec<(f64, f64, String)>, String> {
    let http = client();
    if listener == "gemini" {
        let prompt = "This audio is dialogue from a video (often anime). Transcribe exactly what is spoken, in the original language. \
Make one item per subtitle: a new item whenever the speaker changes or after a pause, never two speakers in one item; \
short subtitle-sized items (at most about 80 characters, 1 to 6 seconds). \
Answer with JSON only: an array of {\"start\": seconds, \"end\": seconds, \"text\": \"...\"} with times relative to the start of this audio, \
accurate to a tenth of a second. Ignore music, songs and background noise. If nothing is spoken, answer [].";
        let body = json!({
            "contents": [{"role": "user", "parts": [{"text": prompt}, {"inline_data": {"mime_type": "audio/wav", "data": b64(&wav)}}]}],
            "generationConfig": {"responseMimeType": "application/json"},
        });
        let url = format!("{GEMINI_BASE}/{}:generateContent", job.cfg.gemini_model);
        let resp = http.post(url).header("x-goog-api-key", &job.cfg.gemini_key).json(&body).send().await.map_err(|e| format!("Gemini: {e}"))?;
        let v = read_json(resp, "Gemini").await?;
        let parsed = json_in(&gemini_text(&v)).unwrap_or(json!([]));
        let list = parsed.as_array().cloned().unwrap_or_default();
        return Ok(list
            .iter()
            .filter_map(|s| {
                let a = s.get("start")?.as_f64()?;
                let b = s.get("end").and_then(Value::as_f64).unwrap_or(a + 2.5);
                let t = s.get("text")?.as_str()?.trim().to_string();
                (!t.is_empty()).then_some((a, b.max(a + 0.6), t))
            })
            .collect());
    }
    // OpenAI speech-to-text with word timings (multipart, built by hand).
    let boundary = format!("lumora{}", job.session);
    let mut body: Vec<u8> = Vec::with_capacity(wav.len() + 1024);
    let field = |body: &mut Vec<u8>, name: &str, value: &str| {
        body.extend_from_slice(format!("--{boundary}\r\nContent-Disposition: form-data; name=\"{name}\"\r\n\r\n{value}\r\n").as_bytes());
    };
    field(&mut body, "model", &job.cfg.openai_stt_model);
    field(&mut body, "response_format", "verbose_json");
    field(&mut body, "timestamp_granularities[]", "segment");
    field(&mut body, "timestamp_granularities[]", "word");
    body.extend_from_slice(format!("--{boundary}\r\nContent-Disposition: form-data; name=\"file\"; filename=\"slice.wav\"\r\nContent-Type: audio/wav\r\n\r\n").as_bytes());
    body.extend_from_slice(&wav);
    body.extend_from_slice(format!("\r\n--{boundary}--\r\n").as_bytes());
    let resp = http
        .post(OPENAI_STT_URL)
        .bearer_auth(&job.cfg.openai_key)
        .header("content-type", format!("multipart/form-data; boundary={boundary}"))
        .body(body)
        .send()
        .await
        .map_err(|e| format!("OpenAI: {e}"))?;
    let v = read_json(resp, "OpenAI").await?;
    let language = v.get("language").and_then(Value::as_str).unwrap_or("").to_lowercase();
    let spaced = !["japanese", "chinese", "ja", "zh", "thai", "th"].contains(&language.as_str());
    let words: Vec<(f64, f64, String)> = v
        .get("words")
        .and_then(Value::as_array)
        .map(|list| list.iter().filter_map(|w| Some((w.get("start")?.as_f64()?, w.get("end")?.as_f64()?, w.get("word")?.as_str()?.to_string()))).collect())
        .unwrap_or_default();
    if !words.is_empty() {
        return Ok(lines_from_words(&words, spaced));
    }
    Ok(v.get("segments")
        .and_then(Value::as_array)
        .map(|list| {
            list.iter()
                .filter_map(|s| Some((s.get("start")?.as_f64()?, s.get("end")?.as_f64()?, s.get("text")?.as_str()?.trim().to_string())))
                .filter(|(_, _, t)| !t.is_empty())
                .collect()
        })
        .unwrap_or_default())
}

/// Speech in a WAV slice → translated subtitle lines, with the previous lines as context.
async fn hear(job: &Job, listener: &str, wav: Vec<u8>, context: &mut Vec<(String, String)>) -> Result<Vec<(f64, f64, String)>, String> {
    let lines = transcribe(job, listener, wav).await?;
    if lines.is_empty() {
        return Ok(vec![]);
    }
    let translator = translator_of(&job.cfg).unwrap_or(if listener == "gemini" { "gemini" } else { "openai" });
    let source: Vec<String> = lines.iter().map(|l| l.2.clone()).collect();
    let ctx: Vec<(String, String)> = context.iter().rev().take(12).rev().cloned().collect();
    let translated = translate_lines(job, translator, &source, &ctx, None).await?;
    for (a, b) in source.iter().zip(&translated) {
        context.push((a.clone(), b.clone()));
    }
    Ok(lines.into_iter().zip(translated).map(|((a, b, _), t)| (a, b, t)).collect())
}

// ---------- jobs ----------

async fn run_translate(mut job: Job, key: String) -> Result<(), String> {
    let (url, source_title, _) = job.state().subtitles.get(&key).ok_or("unknown subtitle (search again)")?;
    let provider = translator_of(&job.cfg).ok_or("AI_NO_TRANSLATOR")?;
    job.title = format!("AI · {} ({})", job.target_name, source_title.split(" · ").next().unwrap_or("subtitle"));
    let raw = client().get(&url).send().await.map_err(|e| e.to_string())?.bytes().await.map_err(|e| e.to_string())?;
    let cues = parse_subtitles(&String::from_utf8_lossy(&raw));
    if cues.is_empty() {
        return Err("AI: this subtitle file could not be read".into());
    }
    let total = cues.len();
    job.update(|r| {
        r.state = "working".into();
        r.total = total;
    });
    // Batches from the one at the playhead onwards, then the ones before it.
    let pos_ms = job.player().map(|p| (p.0 * 1000.0) as i64).unwrap_or(0);
    let first = cues.iter().position(|c| c.1 >= pos_ms).unwrap_or(0) / BATCH_LINES;
    let batches = total.div_ceil(BATCH_LINES);
    let order: Vec<usize> = (first..batches).chain(0..first).collect();
    let path = job.srt_path()?;
    let mut out: Cues = BTreeMap::new();
    let mut track = None;
    let mut done = 0;
    let mut context: Vec<(String, String)> = Vec::new();
    for b in order {
        if !job.alive() {
            return Ok(());
        }
        let slice = &cues[b * BATCH_LINES..((b + 1) * BATCH_LINES).min(total)];
        let lines: Vec<String> = slice.iter().map(|c| c.2.clone()).collect();
        let ctx: Vec<(String, String)> = context.iter().rev().take(12).rev().cloned().collect();
        let translated = translate_lines(&job, provider, &lines, &ctx, None).await?;
        for (c, t) in slice.iter().zip(translated) {
            context.push((c.2.clone(), t.clone()));
            out.insert(c.0, (c.1, t));
        }
        done += slice.len();
        write_srt(&path, &out)?;
        let j = job.clone();
        let p = path.clone();
        track = tauri::async_runtime::spawn_blocking(move || {
            let mut t = track;
            publish(&j, &p, &mut t).map(|_| t)
        })
        .await
        .map_err(|e| e.to_string())??;
        job.update(|r| {
            r.state = if done >= total { "ready".into() } else { "working".into() };
            r.done = done;
        });
    }
    job.update(|r| r.active = false);
    Ok(())
}

async fn run_listen(mut job: Job) -> Result<(), String> {
    let listener = listener_of(&job.cfg).ok_or("AI_NO_LISTENER")?;
    job.title = format!("AI · {} ({})", job.target_name, if listener == "gemini" { "Gemini" } else { "Whisper" });
    let (url, headers) = {
        let state = job.state();
        let slot = state.thumbs.lock().expect("thumbs lock");
        let source = slot.as_ref().ok_or("no active player")?;
        (source.url.clone(), source.headers.clone())
    };
    let api = job.state().api()?;
    let scratch = job.srt_path()?.parent().map(|p| p.to_path_buf()).ok_or("no folder")?;
    let path = job.srt_path()?;
    let mut cues: Cues = BTreeMap::new();
    let mut track = None;
    let mut next: Option<f64> = None;
    let mut covered_from = 0.0;
    let mut context: Vec<(String, String)> = Vec::new();
    job.update(|r| r.state = "working".into());
    while job.alive() {
        let Some((pos, duration, aid)) = job.player() else {
            tokio::time::sleep(Duration::from_millis(500)).await;
            continue;
        };
        // A seek outside the covered range restarts the work at the new position.
        let start = match next {
            Some(n) if pos >= covered_from - 2.0 && pos <= n + 2.0 => n,
            _ => {
                covered_from = (pos - 1.0).max(0.0);
                covered_from
            }
        };
        if duration > 0.0 && start >= duration {
            tokio::time::sleep(Duration::from_secs(1)).await;
            next = Some(start);
            continue;
        }
        if start - pos > LEAD_SECONDS {
            tokio::time::sleep(Duration::from_millis(800)).await;
            next = Some(start);
            continue;
        }
        let (a, u, h, s) = (api.clone(), url.clone(), headers.clone(), scratch.clone());
        let wav = tauri::async_runtime::spawn_blocking(move || nuvio_player::audio::grab_wav(a, &u, &h, &aid, start, SLICE_SECONDS, &s).map_err(|e| e.to_string()))
            .await
            .map_err(|e| e.to_string())??;
        if !job.alive() {
            break;
        }
        let segments = hear(&job, listener, wav, &mut context).await?;
        for (a, b, text) in segments {
            let from = ((start + a) * 1000.0) as i64;
            let to = ((start + b.min(SLICE_SECONDS + 1.0)) * 1000.0) as i64;
            cues.insert(from, (to.max(from + 600), text));
        }
        write_srt(&path, &cues)?;
        let j = job.clone();
        let p = path.clone();
        track = tauri::async_runtime::spawn_blocking(move || {
            let mut t = track;
            publish(&j, &p, &mut t).map(|_| t)
        })
        .await
        .map_err(|e| e.to_string())??;
        next = Some(start + SLICE_SECONDS);
        job.update(|r| r.covered_until = start + SLICE_SECONDS);
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_srt_and_vtt_and_writes_srt_times() {
        let srt = "1\r\n00:00:01,500 --> 00:00:03,000\r\n<i>Hello</i>\r\nthere\r\n\r\n2\r\n00:01:02,000 --> 00:01:04,250\r\n{\\an8}Top\r\n";
        let cues = parse_subtitles(srt);
        assert_eq!(cues, vec![(1500, 3000, "Hello\nthere".into()), (62000, 64250, "Top".into())]);
        let vtt = "WEBVTT\n\n00:05.000 --> 00:06.500 align:start\nHi\n";
        assert_eq!(parse_subtitles(vtt), vec![(5000, 6500, "Hi".into())]);
        assert_eq!(srt_time(3_723_004), "01:02:03,004");
    }

    #[test]
    fn words_split_at_pauses_and_lines_wrap() {
        let w = |a: f64, b: f64, t: &str| (a, b, t.to_string());
        let words = vec![w(0.0, 0.3, "I"), w(0.3, 0.6, "will"), w(0.6, 1.4, "be"), w(1.4, 2.0, "king."), w(2.8, 3.1, "I'll"), w(3.1, 3.6, "kill"), w(3.6, 4.0, "you.")];
        let lines = lines_from_words(&words, true);
        assert_eq!(lines.len(), 2, "{lines:?}");
        assert_eq!(lines[0].2, "I will be king.");
        assert_eq!(lines[1].2, "I'll kill you.");
        let wrapped = wrap_cue("This is a fairly long subtitle line that needs to be wrapped nicely");
        assert!(wrapped.lines().all(|l| l.chars().count() <= 42), "{wrapped}");
        assert_eq!(wrapped.lines().count(), 2);
    }

    #[test]
    fn base64_matches_rfc4648() {
        assert_eq!(b64(b"foobar"), "Zm9vYmFy");
        assert_eq!(b64(b"fo"), "Zm8=");
        assert_eq!(b64(b"f"), "Zg==");
    }

    #[test]
    fn finds_json_inside_answers() {
        assert_eq!(json_in("```json\n{\"lines\":[\"a\"]}\n```").unwrap()["lines"][0], "a");
    }
}


/// Lumora "whole episode" mode: all the audio is extracted (3 parts at a time), transcribed with
/// word timings and split by speaker, then translated with the full episode text as context —
/// slower (minutes) but the best quality. The finished subtitle is added at the end, and grows
/// while the translation runs.
async fn run_full(mut job: Job) -> Result<(), String> {
    const PART: f64 = 120.0;
    let listener = listener_of(&job.cfg).ok_or("AI_NO_LISTENER")?;
    let translator = translator_of(&job.cfg).unwrap_or(if listener == "gemini" { "gemini" } else { "openai" });
    job.title = format!("AI · {} ({})", job.target_name, if listener == "gemini" { "Gemini HQ" } else { "Whisper HQ" });
    let (url, headers) = {
        let state = job.state();
        let slot = state.thumbs.lock().expect("thumbs lock");
        let source = slot.as_ref().ok_or("no active player")?;
        (source.url.clone(), source.headers.clone())
    };
    let mut duration = 0.0;
    for _ in 0..40 {
        duration = job.player().map(|p| p.1).unwrap_or(0.0);
        if duration > 0.0 {
            break;
        }
        tokio::time::sleep(Duration::from_millis(250)).await;
    }
    if duration <= 0.0 {
        return Err("AI: the video length is not known yet".into());
    }
    let aid = job.player().map(|p| p.2).unwrap_or_else(|| "auto".into());
    let api = job.state().api()?;
    let path = job.srt_path()?;
    let scratch = path.parent().map(|p| p.to_path_buf()).ok_or("no folder")?;
    let parts: Vec<f64> = (0..).map(|i| i as f64 * PART).take_while(|t| *t < duration).collect();
    let total_parts = parts.len();
    job.update(|r| {
        r.state = "working".into();
        r.mode = "full".into();
        r.phase = "extracting".into();
        r.total = total_parts;
        r.done = 0;
    });

    // 1–2. Extract and transcribe, 3 parts at a time.
    let mut lines: Vec<(f64, f64, String)> = Vec::new();
    let mut finished = 0;
    for group in parts.chunks(3) {
        if !job.alive() {
            return Ok(());
        }
        let mut tasks = Vec::new();
        for &start in group {
            let (a, u, h, s, aid) = (api.clone(), url.clone(), headers.clone(), scratch.clone(), aid.clone());
            let len = PART.min(duration - start);
            let job2 = job.clone();
            tasks.push(tauri::async_runtime::spawn(async move {
                let wav = tauri::async_runtime::spawn_blocking(move || nuvio_player::audio::grab_wav(a, &u, &h, &aid, start, len, &s).map_err(|e| e.to_string()))
                    .await
                    .map_err(|e| e.to_string())??;
                let found = transcribe(&job2, listener, wav).await?;
                Ok::<_, String>(found.into_iter().map(|(x, y, t)| (start + x, start + y, t)).collect::<Vec<_>>())
            }));
        }
        for task in tasks {
            let part = task.await.map_err(|e| e.to_string())??;
            lines.extend(part);
            finished += 1;
            job.update(|r| {
                r.phase = "transcribing".into();
                r.done = finished;
            });
        }
    }
    lines.sort_by(|a, b| a.0.total_cmp(&b.0));
    if lines.is_empty() {
        return Err("AI: no speech was found in this video".into());
    }

    // 3. Translate with the whole episode as context.
    let transcript: String = lines.iter().map(|l| format!("[{}] {}", srt_time((l.0 * 1000.0) as i64), l.2)).collect::<Vec<_>>().join("\n");
    let total = lines.len();
    job.update(|r| {
        r.phase = "translating".into();
        r.total = total;
        r.done = 0;
    });
    let mut cues: Cues = BTreeMap::new();
    let mut context: Vec<(String, String)> = Vec::new();
    let mut track = None;
    for (i, batch) in lines.chunks(60).enumerate() {
        if !job.alive() {
            return Ok(());
        }
        let source: Vec<String> = batch.iter().map(|l| l.2.clone()).collect();
        let ctx: Vec<(String, String)> = context.iter().rev().take(20).rev().cloned().collect();
        let translated = translate_lines(&job, translator, &source, &ctx, Some(&transcript)).await?;
        for (l, t) in batch.iter().zip(&translated) {
            context.push((l.2.clone(), t.clone()));
            cues.insert((l.0 * 1000.0) as i64, ((l.1 * 1000.0) as i64, t.clone()));
        }
        write_srt(&path, &cues)?;
        let j = job.clone();
        let p = path.clone();
        track = tauri::async_runtime::spawn_blocking(move || {
            let mut t = track;
            publish(&j, &p, &mut t).map(|_| t)
        })
        .await
        .map_err(|e| e.to_string())??;
        let done = ((i + 1) * 60).min(total);
        job.update(|r| r.done = done);
    }
    job.update(|r| {
        r.state = "ready".into();
        r.phase = "done".into();
        r.active = false;
    });
    Ok(())
}
