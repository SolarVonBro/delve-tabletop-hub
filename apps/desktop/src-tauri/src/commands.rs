//! IPC commands behind `DesktopStorageAdapter` (apps/client/src/desktop) and the native tile slicer.
//! Documents travel as JSON text (no re-serialization on reads), assets and tiles as raw bytes.

use crate::error::{AppError, AppResult};
use crate::storage::{AssetMeta, DocQuery, StorageStats, Store, TxOp};
use crate::tiles;
use serde::Serialize;
use serde_json::Value;
use std::path::PathBuf;
use std::sync::Arc;
use tauri::ipc::{InvokeBody, InvokeResponseBody, Request, Response};
use tauri::{AppHandle, Manager};

type StoreState<'a> = tauri::State<'a, Arc<Store>>;

fn json(text: String) -> Response {
    Response::new(InvokeResponseBody::Json(text))
}

fn header<'a>(request: &'a Request<'_>, name: &str) -> Option<String> {
    request
        .headers()
        .get(name)
        .and_then(|v| v.to_str().ok())
        .map(|v| {
            percent_encoding::percent_decode_str(v)
                .decode_utf8_lossy()
                .into_owned()
        })
}

fn raw_body(request: &Request<'_>) -> AppResult<Vec<u8>> {
    match request.body() {
        InvokeBody::Raw(bytes) => Ok(bytes.clone()),
        InvokeBody::Json(_) => Err(AppError::msg("Ожидались байты (Uint8Array).")),
    }
}

/// Runs blocking SQLite / file work off the async runtime's reactor threads.
async fn blocking<T: Send + 'static>(f: impl FnOnce() -> AppResult<T> + Send + 'static) -> AppResult<T> {
    tauri::async_runtime::spawn_blocking(f)
        .await
        .map_err(|e| AppError::msg(e.to_string()))?
}

// ------------------------------------------------------------------ app

pub struct AppConfig {
    pub selftest_report: Option<PathBuf>,
    pub default_data_dir: PathBuf,
    pub config_path: PathBuf,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AppInfo {
    version: String,
    platform: &'static str,
    selftest: bool,
    data_dir: String,
    default_data_dir: String,
    cpu_threads: usize,
}

#[tauri::command]
pub fn app_info(app: AppHandle, config: tauri::State<'_, AppConfig>, store: StoreState<'_>) -> AppInfo {
    AppInfo {
        version: app.package_info().version.to_string(),
        platform: std::env::consts::OS,
        selftest: config.selftest_report.is_some(),
        data_dir: store.root().to_string_lossy().into_owned(),
        default_data_dir: config.default_data_dir.to_string_lossy().into_owned(),
        cpu_threads: std::thread::available_parallelism().map(|n| n.get()).unwrap_or(1),
    }
}

/// Opens the current storage data directory in the OS file manager.
#[tauri::command]
pub fn app_open_data_dir(store: StoreState<'_>) -> AppResult<()> {
    let dir = store.root().to_path_buf();
    std::fs::create_dir_all(&dir)?;
    #[cfg(target_os = "windows")]
    {
        std::process::Command::new("explorer").arg(&dir).spawn()?;
    }
    #[cfg(target_os = "macos")]
    {
        std::process::Command::new("open").arg(&dir).spawn()?;
    }
    #[cfg(all(unix, not(target_os = "macos")))]
    {
        std::process::Command::new("xdg-open").arg(&dir).spawn()?;
    }
    Ok(())
}

/// Saves a custom data directory (or resets to default when empty) for the next launch.
#[tauri::command]
pub fn app_set_data_dir(
    config: tauri::State<'_, AppConfig>,
    path: Option<String>,
) -> AppResult<String> {
    let cleaned = path.map(|p| p.trim().to_owned()).filter(|p| !p.is_empty());
    if let Some(parent) = config.config_path.parent() {
        std::fs::create_dir_all(parent)?;
    }
    match cleaned {
        Some(custom) => {
            let target = PathBuf::from(&custom);
            if !target.is_absolute() {
                return Err(AppError::msg("Укажите полный (абсолютный) путь к папке данных."));
            }
            std::fs::create_dir_all(&target)?;
            let body = serde_json::json!({ "dataDir": custom });
            std::fs::write(&config.config_path, serde_json::to_vec_pretty(&body)?)?;
            Ok(target.to_string_lossy().into_owned())
        }
        None => {
            let _ = std::fs::remove_file(&config.config_path);
            Ok(config.default_data_dir.to_string_lossy().into_owned())
        }
    }
}

/// Exits the desktop application cleanly from the in-game menu.
#[tauri::command]
pub fn app_exit(app: AppHandle) {
    app.exit(0);
}

/// Ends a `DELVE_SELFTEST` run: writes the report next to the caller and exits with its status.
#[tauri::command]
pub fn selftest_finish(app: AppHandle, config: tauri::State<'_, AppConfig>, report: Value, ok: bool) -> AppResult<()> {
    let Some(path) = &config.selftest_report else {
        return Err(AppError::msg("Не в режиме самопроверки."));
    };
    std::fs::write(path, serde_json::to_vec_pretty(&report)?)?;
    app.exit(if ok { 0 } else { 1 });
    Ok(())
}

// ------------------------------------------------------------------ documents

#[tauri::command]
pub async fn storage_get(store: StoreState<'_>, world: String, collection: String, id: String) -> AppResult<Response> {
    let store = store.inner().clone();
    let doc = blocking(move || store.get(&world, &collection, &id)).await?;
    Ok(json(doc.unwrap_or_else(|| "null".to_owned())))
}

#[tauri::command]
pub async fn storage_put(store: StoreState<'_>, world: String, collection: String, docs: Vec<Value>) -> AppResult<()> {
    let store = store.inner().clone();
    blocking(move || store.put_many(&world, &collection, &docs)).await
}

#[tauri::command]
pub async fn storage_delete(store: StoreState<'_>, world: String, collection: String, id: String) -> AppResult<bool> {
    let store = store.inner().clone();
    blocking(move || store.delete(&world, &collection, &id)).await
}

#[tauri::command]
pub async fn storage_list(
    store: StoreState<'_>,
    world: String,
    collection: String,
    query: Option<Value>,
) -> AppResult<Response> {
    let store = store.inner().clone();
    let q = query.as_ref().map(DocQuery::from_json).unwrap_or_default();
    let docs = blocking(move || store.list(&world, &collection, &q)).await?;
    Ok(json(format!("[{}]", docs.join(","))))
}

#[tauri::command]
pub async fn storage_count(
    store: StoreState<'_>,
    world: String,
    collection: String,
    query: Option<Value>,
) -> AppResult<u64> {
    let store = store.inner().clone();
    let q = query.as_ref().map(DocQuery::from_json).unwrap_or_default();
    blocking(move || store.count(&world, &collection, &q)).await
}

#[tauri::command]
pub async fn storage_delete_world(store: StoreState<'_>, world: String) -> AppResult<()> {
    let store = store.inner().clone();
    blocking(move || store.delete_world(&world)).await
}

#[tauri::command]
pub async fn storage_list_worlds(store: StoreState<'_>) -> AppResult<Response> {
    let store = store.inner().clone();
    let docs = blocking(move || store.list_worlds()).await?;
    Ok(json(format!("[{}]", docs.join(","))))
}

#[tauri::command]
pub async fn storage_clear(store: StoreState<'_>) -> AppResult<()> {
    let store = store.inner().clone();
    blocking(move || store.clear()).await
}

#[tauri::command]
pub async fn storage_apply(
    store: StoreState<'_>,
    world: String,
    ops: Vec<TxOp>,
    replace_world: Option<bool>,
) -> AppResult<()> {
    let store = store.inner().clone();
    blocking(move || store.apply(&world, &ops, replace_world.unwrap_or(false))).await
}

#[tauri::command]
pub async fn storage_export(store: StoreState<'_>, world: String) -> AppResult<Response> {
    let store = store.inner().clone();
    Ok(json(blocking(move || store.export_world(&world)).await?))
}

#[tauri::command]
pub async fn storage_stats(store: StoreState<'_>) -> AppResult<StorageStats> {
    let store = store.inner().clone();
    blocking(move || store.stats()).await
}

// ------------------------------------------------------------------ assets

/// Body: the bytes; headers: `x-mime`, optional `x-filename` (percent-encoded) and `x-hash`.
#[tauri::command]
pub async fn asset_put(store: StoreState<'_>, request: Request<'_>) -> AppResult<AssetMeta> {
    let data = raw_body(&request)?;
    let mime = header(&request, "x-mime").unwrap_or_else(|| "application/octet-stream".to_owned());
    let filename = header(&request, "x-filename").filter(|s| !s.is_empty());
    let expected = header(&request, "x-hash").filter(|s| !s.is_empty());
    let store = store.inner().clone();
    blocking(move || store.put_asset(&data, &mime, filename, expected.as_deref())).await
}

/// Empty response = missing; otherwise `[u32 LE meta length][meta JSON][bytes]`.
#[tauri::command]
pub async fn asset_get(store: StoreState<'_>, hash: String) -> AppResult<Response> {
    let store = store.inner().clone();
    let found = blocking(move || store.get_asset(&hash)).await?;
    let Some((data, meta)) = found else {
        return Ok(Response::new(Vec::<u8>::new()));
    };
    let meta = serde_json::to_vec(&meta)?;
    let mut out = Vec::with_capacity(4 + meta.len() + data.len());
    out.extend_from_slice(&(meta.len() as u32).to_le_bytes());
    out.extend_from_slice(&meta);
    out.extend_from_slice(&data);
    Ok(Response::new(out))
}

#[tauri::command]
pub async fn asset_has(store: StoreState<'_>, hash: String) -> AppResult<bool> {
    let store = store.inner().clone();
    blocking(move || store.has_asset(&hash)).await
}

#[tauri::command]
pub async fn asset_delete(store: StoreState<'_>, hash: String) -> AppResult<bool> {
    let store = store.inner().clone();
    blocking(move || store.delete_asset(&hash)).await
}

#[tauri::command]
pub async fn asset_list(store: StoreState<'_>) -> AppResult<Vec<AssetMeta>> {
    let store = store.inner().clone();
    blocking(move || store.list_assets()).await
}

// ------------------------------------------------------------------ tiles

/// Body: source image; headers: `x-base-hash`, `x-tile-size`, `x-quality` (0..1), `x-profile`.
#[tauri::command]
pub async fn tiles_slice(app: AppHandle, request: Request<'_>) -> AppResult<tiles::SliceResult> {
    let bytes = raw_body(&request)?;
    let base = header(&request, "x-base-hash").unwrap_or_default();
    let tile_size = header(&request, "x-tile-size").and_then(|v| v.parse().ok()).unwrap_or(512);
    let quality = header(&request, "x-quality").and_then(|v| v.parse().ok()).unwrap_or(0.85);
    let threads = tiles::threads_for_profile(&header(&request, "x-profile").unwrap_or_default());
    let store = app.state::<Arc<Store>>().inner().clone();
    blocking(move || tiles::slice_into_store(&store, &bytes, &base, tile_size, quality, threads)).await
}
