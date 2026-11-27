//! Runs the same one-time import from the original Nuvio that the app runs at start, without a
//! window, and prints what was imported. Add-on addresses are shown by host only (they can carry
//! private configuration such as debrid keys).
//!
//!   cargo run --release -p nuvio-store --example migrate_now

use nuvio_store::nextgen::{default_app_dir, migrate_from_legacy, AppStore};
use nuvio_store::{default_legacy_data_dir, LegacyStore};

fn host(url: &str) -> &str {
    let rest = url.split("://").nth(1).unwrap_or(url);
    rest.split(['/', '?']).next().unwrap_or(rest)
}

fn main() {
    let app = AppStore::open(default_app_dir().expect("APPDATA")).expect("app store");
    let legacy = LegacyStore::open(default_legacy_data_dir().expect("legacy dir")).expect("legacy store");
    let record = migrate_from_legacy(&app, &legacy).expect("migration");
    println!(
        "migration v{}: {} backup files, profiles {}, addons {}, library {} saved / {} progress / {} watched, live TV favorites {}",
        record.version,
        record.backup_files,
        record.imported_profiles,
        record.imported_addons,
        record.library.saved_items,
        record.library.progress_entries,
        record.library.watched_items,
        record.live_tv_favorites
    );
    if let Ok(profiles) = app.profiles() {
        for p in &profiles.profiles {
            let addons = app.addons(p.index).unwrap_or_default();
            let on = addons.iter().filter(|a| a.enabled).count();
            let hosts: Vec<&str> = addons.iter().map(|a| host(&a.manifest_url)).collect();
            println!("profile {} \"{}\": {} add-ons ({} on) {:?}", p.index, p.name, addons.len(), on, hosts);
        }
    }
}
