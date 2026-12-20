//! Delve Tabletop Hub — native desktop shell (Tauri v2).
//!
//! The whole game (engine, host-authoritative networking, PF2e system, Delve sync) is the same web client
//! that runs in browsers; this crate adds what a browser cannot do well on weak PCs: SQLite WAL + FTS5
//! storage, a multi-threaded WebP tile slicer, a LAN HTTP/WebSocket server, file associations and
//! signed auto-updates from GitHub Releases.

mod commands;
mod error;
mod files;
mod lan;
pub mod storage;
pub mod tiles;

use std::path::PathBuf;
use std::sync::Arc;
use std::time::Duration;
use tauri::Manager;

pub fn run() {
    // DELVE_SELFTEST=<report.json>: run the in-app self-test against a throwaway data folder and exit.
    let selftest_report = std::env::var_os("DELVE_SELFTEST").map(PathBuf::from);

    let app = tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, argv, cwd| {
            files::register(app, files::files_from_args(&argv[1.min(argv.len())..], Some(cwd.as_ref())));
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.unminimize();
                let _ = window.set_focus();
            }
        }))
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        .manage(lan::LanState::default())
        .manage(files::OpenFiles::default())
        .setup(move |app| {
            let app_data = app.path().app_data_dir()?;
            let default_data_dir = app_data.join("storage");
            let config_path = app_data.join("config.json");
            let custom_data_dir = std::fs::read_to_string(&config_path)
                .ok()
                .and_then(|txt| serde_json::from_str::<serde_json::Value>(&txt).ok())
                .and_then(|v| v.get("dataDir")?.as_str().map(PathBuf::from))
                .filter(|p| p.is_absolute());

            let data_dir = match &selftest_report {
                Some(_) => std::env::temp_dir().join(format!("delve-selftest-{}", std::process::id())),
                None => custom_data_dir.unwrap_or_else(|| default_data_dir.clone()),
            };
            app.manage(commands::AppConfig {
                selftest_report: selftest_report.clone(),
                default_data_dir,
                config_path,
            });
            let store = storage::Store::open(&data_dir)
                .map_err(|e| Box::<dyn std::error::Error>::from(e.to_string()))?;
            app.manage(Arc::new(store));

            let args: Vec<String> = std::env::args().skip(1).collect();
            files::register(app.handle(), files::files_from_args(&args, std::env::current_dir().ok().as_deref()));

            if selftest_report.is_some() {
                // Never hang a CI job: give the web self-test two minutes.
                let handle = app.handle().clone();
                let report = selftest_report.clone();
                std::thread::spawn(move || {
                    std::thread::sleep(Duration::from_secs(120));
                    if let Some(path) = report {
                        let _ = std::fs::write(path, br#"{"ok":false,"error":"timeout"}"#);
                    }
                    handle.exit(2);
                });
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::app_info,
            commands::app_open_data_dir,
            commands::app_set_data_dir,
            commands::app_exit,
            commands::selftest_finish,
            commands::storage_get,
            commands::storage_put,
            commands::storage_delete,
            commands::storage_list,
            commands::storage_count,
            commands::storage_list_worlds,
            commands::storage_delete_world,
            commands::storage_clear,
            commands::storage_apply,
            commands::storage_export,
            commands::storage_stats,
            commands::asset_put,
            commands::asset_get,
            commands::asset_has,
            commands::asset_delete,
            commands::asset_list,
            commands::tiles_slice,
            lan::lan_start,
            lan::lan_stop,
            lan::lan_status,
            lan::lan_set_info,
            lan::lan_send,
            lan::lan_close_peer,
            lan::lan_list_adapters,
            files::take_open_files,
            files::read_open_file,
        ])
        .build(tauri::generate_context!())
        .expect("failed to build the Delve desktop app");

    app.run(|_app, _event| {
        #[cfg(any(target_os = "macos", target_os = "ios"))]
        if let tauri::RunEvent::Opened { urls } = &_event {
            let paths: Vec<PathBuf> = urls
                .iter()
                .filter_map(|u| u.to_file_path().ok())
                .filter(|p| files::supported(p))
                .collect();
            files::register(_app, paths);
        }
    });
}
