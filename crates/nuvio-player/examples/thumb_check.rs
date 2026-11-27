//! Headless check of the seek-preview core: opens a stream, asks frames at a few times and prints
//! their size, timing and how much of the picture is non-black. No window is created.
//!
//!   cargo run --release -p nuvio-player --example thumb_check -- <libmpv-2.dll> <url> [out.ppm]

use nuvio_player::mpv::MpvApi;
use nuvio_player::Thumbnailer;
use std::time::Instant;

fn main() {
    let args: Vec<String> = std::env::args().collect();
    let api = MpvApi::load(std::path::Path::new(&args[1])).expect("libmpv");
    let started = Instant::now();
    let thumbs = Thumbnailer::open(api, &args[2], &[]).expect("open");
    for seconds in [5.0, 60.0, 300.0, 61.0, 420.0] {
        let t = Instant::now();
        match thumbs.frame(seconds) {
            Ok(f) => {
                let lit = f.rgba.chunks_exact(4).filter(|p| p[0] as u32 + p[1] as u32 + p[2] as u32 > 60).count();
                println!(
                    "t={seconds:>5}s  {}x{}  {:>4} ms  lit {:.0}%",
                    f.width,
                    f.height,
                    t.elapsed().as_millis(),
                    100.0 * lit as f64 / (f.width * f.height) as f64
                );
                if let Some(out) = args.get(3) {
                    let mut ppm = format!("P6 {} {} 255\n", f.width, f.height).into_bytes();
                    for p in f.rgba.chunks_exact(4) {
                        ppm.extend_from_slice(&p[..3]);
                    }
                    std::fs::write(out, ppm).unwrap();
                }
            }
            Err(e) => println!("t={seconds:>5}s  ERROR {e}"),
        }
    }
    println!("total {} ms", started.elapsed().as_millis());
}
