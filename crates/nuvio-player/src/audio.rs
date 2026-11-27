//! Lumora AI subtitles: decodes a slice of a stream's audio (no video, no output device) as fast as
//! possible into a 16 kHz mono 16-bit WAV, ready for a speech-to-text service.
//!
//! A short-lived mpv core per slice (`ao=pcm`, `untimed`), so slices never share state with the
//! player and a cancelled slice leaves nothing running.

use crate::mpv::*;
use crate::{player::http_header_lines, PlayerError};
use std::path::Path;
use std::sync::Arc;
use std::time::{Duration, Instant};

/// WAV bytes of `[start, start + seconds)` of `url`, audio track `aid` (mpv id, or "auto").
pub fn grab_wav(api: Arc<MpvApi>, url: &str, headers: &[(String, String)], aid: &str, start: f64, seconds: f64, scratch: &Path) -> Result<Vec<u8>, PlayerError> {
    let file = scratch.join(format!("slice-{}-{}.wav", std::process::id(), (start * 1000.0) as i64));
    let _ = std::fs::remove_file(&file);
    {
        let mpv = Mpv::create(api)?;
        let path = file.to_string_lossy().into_owned();
        let begin = format!("{start:.3}");
        let end = format!("{:.3}", start + seconds);
        let options: &[(&str, &str)] = &[
            ("config", "no"),
            ("terminal", "no"),
            ("load-scripts", "no"),
            ("ytdl", "no"),
            ("vo", "null"),
            ("vid", "no"),
            ("sid", "no"),
            ("sub-auto", "no"),
            ("aid", aid),
            ("ao", "pcm"),
            ("ao-pcm-file", &path),
            ("ao-pcm-waveheader", "yes"),
            ("audio-channels", "mono"),
            ("audio-samplerate", "16000"),
            ("audio-format", "s16"),
            ("untimed", "yes"),
            ("hr-seek", "yes"),
            ("start", &begin),
            ("end", &end),
            ("keep-open", "no"),
            ("idle", "yes"),
            ("demuxer-max-bytes", "32MiB"),
        ];
        for (name, value) in options {
            mpv.set_option(name, value)?;
        }
        let lines = http_header_lines(headers);
        if !lines.is_empty() {
            mpv.set_option_string_list("http-header-fields", &lines)?;
        }
        mpv.initialize()?;
        mpv.command(&["loadfile", url])?;
        let deadline = Instant::now() + Duration::from_secs(90);
        loop {
            let left = deadline.saturating_duration_since(Instant::now());
            if left.is_zero() {
                return Err(PlayerError::Mpv("audio slice timeout".into()));
            }
            // SAFETY: this core is used only by this thread.
            let event = unsafe { &*mpv.wait_event(left.as_secs_f64().min(0.5)) };
            if event.event_id == EVENT_END_FILE {
                // SAFETY: END_FILE events carry an mpv_event_end_file.
                let reason = unsafe { (*(event.data as *const MpvEventEndFile)).reason };
                if reason == END_FILE_ERROR {
                    return Err(PlayerError::Mpv("audio slice could not be decoded".into()));
                }
                break;
            }
            if event.event_id == EVENT_SHUTDOWN {
                break;
            }
        }
        // Dropping the core closes the PCM writer, which fixes the WAV header sizes.
    }
    let bytes = std::fs::read(&file).map_err(|e| PlayerError::Mpv(format!("audio slice: {e}")))?;
    let _ = std::fs::remove_file(&file);
    if bytes.len() <= 44 {
        return Err(PlayerError::Mpv("audio slice is empty".into()));
    }
    Ok(bytes)
}
