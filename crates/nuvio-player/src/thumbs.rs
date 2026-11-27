//! Seek-bar previews: a second, tiny mpv core that opens the same stream without audio, video
//! output or GPU, decodes only keyframes scaled to 320 px wide, and returns the frame at a given
//! time as RGBA pixels (`screenshot-raw` of the decoded image).
//!
//! It is created on the first hover and destroyed with the playback session, so it costs nothing
//! when previews are not used. One request at a time (the UI drops intermediate hovers).

use crate::mpv::*;
use crate::{player::http_header_lines, PlayerError};
use std::ffi::CStr;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

pub struct Thumbnailer {
    mpv: Mpv,
    state: Mutex<State>,
}

#[derive(Default)]
struct State {
    loaded: bool,
    last: Option<(i64, Frame)>,
}

#[derive(Clone)]
pub struct Frame {
    pub width: u32,
    pub height: u32,
    /// RGBA, row by row, no padding.
    pub rgba: Vec<u8>,
}

/// Preview width in pixels (height follows the aspect ratio).
pub const PREVIEW_WIDTH: u32 = 320;

impl Thumbnailer {
    pub fn open(api: Arc<MpvApi>, url: &str, headers: &[(String, String)]) -> Result<Self, PlayerError> {
        Self::open_width(api, url, headers, PREVIEW_WIDTH)
    }

    /// A core whose frames are `width` pixels wide (Lumora: 640 for the background scans).
    pub fn open_width(api: Arc<MpvApi>, url: &str, headers: &[(String, String)], width: u32) -> Result<Self, PlayerError> {
        let mpv = Mpv::create(api)?;
        let scale = format!("scale=w={width}:h=-2");
        let options: &[(&str, &str)] = &[
            ("config", "no"),
            ("terminal", "no"),
            ("osc", "no"),
            ("input-default-bindings", "no"),
            ("load-scripts", "no"),
            ("ytdl", "no"),
            ("vo", "null"),
            ("ao", "null"),
            ("audio", "no"),
            ("sid", "no"),
            ("sub-auto", "no"),
            ("hwdec", "no"),
            ("vd-lavc-threads", "2"),
            ("vd-lavc-skiploopfilter", "all"),
            ("vd-lavc-fast", "yes"),
            ("sws-scaler", "fast-bilinear"),
            ("hr-seek", "no"),
            ("pause", "yes"),
            ("keep-open", "always"),
            ("idle", "yes"),
            ("cache", "no"),
            ("demuxer-max-bytes", "8MiB"),
            ("demuxer-max-back-bytes", "1MiB"),
            ("demuxer-readahead-secs", "0"),
            // Smallest rendition of adaptive streams: previews do not need the full bitrate.
            ("hls-bitrate", "min"),
            ("vf", &scale),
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
        Ok(Self { mpv, state: Mutex::new(State::default()) })
    }

    /// Waits for one of `ids` (or an error/end) until `deadline`.
    fn wait_for(&self, ids: &[i32], deadline: Instant) -> Result<(), PlayerError> {
        loop {
            let left = deadline.saturating_duration_since(Instant::now());
            if left.is_zero() {
                return Err(PlayerError::Mpv("preview timeout".into()));
            }
            // SAFETY: only this thread waits on this handle (the state lock is held by the caller).
            let event = unsafe { &*self.mpv.wait_event(left.as_secs_f64().min(0.5)) };
            if ids.contains(&event.event_id) {
                return Ok(());
            }
            if event.event_id == EVENT_END_FILE || event.event_id == EVENT_SHUTDOWN {
                return Err(PlayerError::Mpv("preview source ended".into()));
            }
        }
    }

    /// Frame near `seconds` (the keyframe at or before it). Results are cached per second.
    pub fn frame(&self, seconds: f64) -> Result<Frame, PlayerError> {
        let mut state = self.state.lock().expect("thumbnail lock");
        let second = seconds.max(0.0).round() as i64;
        if let Some((at, frame)) = &state.last {
            if *at == second {
                return Ok(frame.clone());
            }
        }
        if !state.loaded {
            self.wait_for(&[EVENT_FILE_LOADED], Instant::now() + Duration::from_secs(15))?;
            state.loaded = true;
        }
        self.mpv.command(&["seek", &format!("{seconds:.3}"), "absolute+keyframes"])?;
        self.wait_for(&[EVENT_PLAYBACK_RESTART], Instant::now() + Duration::from_secs(8))?;
        let frame = self.mpv.command_ret(&["screenshot-raw", "video", "bgra"], read_frame)??;
        state.last = Some((second, frame.clone()));
        Ok(frame)
    }
}

/// `screenshot-raw` result: map with w, h, stride, format and data (byte array).
fn read_frame(node: &MpvNode) -> Result<Frame, PlayerError> {
    if node.format != FORMAT_NODE_MAP {
        return Err(PlayerError::Mpv("unexpected screenshot result".into()));
    }
    let (mut w, mut h, mut stride) = (0i64, 0i64, 0i64);
    let mut data: Option<&[u8]> = None;
    // SAFETY: a NODE_MAP holds `num` values with matching keys, valid until freed by the caller.
    unsafe {
        let list = &*node.u.list;
        for i in 0..list.num as usize {
            let key = CStr::from_ptr(*list.keys.add(i)).to_string_lossy();
            let value = &*list.values.add(i);
            match (key.as_ref(), value.format) {
                ("w", FORMAT_INT64) => w = value.u.int64,
                ("h", FORMAT_INT64) => h = value.u.int64,
                ("stride", FORMAT_INT64) => stride = value.u.int64,
                ("data", FORMAT_BYTE_ARRAY) => {
                    let ba = &*value.u.ba;
                    data = Some(std::slice::from_raw_parts(ba.data as *const u8, ba.size));
                }
                _ => {}
            }
        }
    }
    let data = data.ok_or_else(|| PlayerError::Mpv("screenshot without data".into()))?;
    if w <= 0 || h <= 0 || stride < w * 4 || data.len() < (stride * h) as usize {
        return Err(PlayerError::Mpv("invalid screenshot size".into()));
    }
    let (w, h, stride) = (w as usize, h as usize, stride as usize);
    let mut rgba = Vec::with_capacity(w * h * 4);
    for row in 0..h {
        let line = &data[row * stride..row * stride + w * 4];
        for px in line.chunks_exact(4) {
            rgba.extend_from_slice(&[px[2], px[1], px[0], 255]);
        }
    }
    Ok(Frame { width: w as u32, height: h as u32, rgba })
}
