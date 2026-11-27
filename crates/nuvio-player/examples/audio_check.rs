//! Headless check of the AI audio slicer: 10 s of audio from 60 s into a stream, as 16 kHz mono WAV.
//!
//!   cargo run --release -p nuvio-player --example audio_check -- <libmpv-2.dll> <url>

use nuvio_player::mpv::MpvApi;
use std::time::Instant;

fn main() {
    let args: Vec<String> = std::env::args().collect();
    let api = MpvApi::load(std::path::Path::new(&args[1])).expect("libmpv");
    let dir = std::env::temp_dir();
    let t = Instant::now();
    let wav = nuvio_player::audio::grab_wav(api, &args[2], &[], "auto", 60.0, 10.0, &dir).expect("slice");
    let samples = (wav.len() - 44) / 2;
    let peak = wav[44..].chunks_exact(2).map(|b| i16::from_le_bytes([b[0], b[1]]).unsigned_abs()).max().unwrap_or(0);
    println!(
        "{} bytes, header {:?}, {:.2} s of audio, peak {}, took {} ms",
        wav.len(),
        String::from_utf8_lossy(&wav[0..4]),
        samples as f64 / 16000.0,
        peak,
        t.elapsed().as_millis()
    );
}
