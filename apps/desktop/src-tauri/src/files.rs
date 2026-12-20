//! File associations: `.dd2vtt` / `.uvtt` maps and `.delveworld` backups opened from the OS (double click,
//! "Open with", or a second launch forwarded by the single-instance plugin). The webview may read only the
//! files the OS handed to the app — never arbitrary paths.

use crate::error::{AppError, AppResult};
use parking_lot::Mutex;
use std::collections::HashSet;
use std::path::{Path, PathBuf};
use tauri::{AppHandle, Emitter, Manager};

pub const OPEN_FILES_EVENT: &str = "delve://open-files";
const EXTENSIONS: [&str; 3] = ["dd2vtt", "uvtt", "delveworld"];
const MAX_FILE_BYTES: u64 = 1 << 30;

#[derive(Default)]
pub struct OpenFiles {
    pending: Mutex<Vec<String>>,
    allowed: Mutex<HashSet<PathBuf>>,
}

pub fn supported(path: &Path) -> bool {
    path.extension()
        .and_then(|e| e.to_str())
        .map(|e| EXTENSIONS.contains(&e.to_ascii_lowercase().as_str()))
        .unwrap_or(false)
}

/// Supported, existing files among command-line arguments (relative ones against `cwd`).
pub fn files_from_args(args: &[String], cwd: Option<&Path>) -> Vec<PathBuf> {
    args.iter()
        .filter(|a| !a.starts_with('-'))
        .map(PathBuf::from)
        .map(|p| match (p.is_relative(), cwd) {
            (true, Some(dir)) => dir.join(p),
            _ => p,
        })
        .filter(|p| supported(p) && p.is_file())
        .filter_map(|p| dunce_canonical(&p))
        .collect()
}

fn dunce_canonical(p: &Path) -> Option<PathBuf> {
    let c = p.canonicalize().ok()?;
    // Strip Windows verbatim prefix (\\?\C:\...) so paths look normal in the UI.
    let s = c.to_string_lossy();
    Some(match s.strip_prefix(r"\\?\") {
        Some(rest) if !rest.starts_with("UNC") => PathBuf::from(rest),
        _ => c,
    })
}

/// Queues files for the webview and notifies it (it may not be listening yet on first launch).
pub fn register(app: &AppHandle, files: Vec<PathBuf>) {
    if files.is_empty() {
        return;
    }
    let state = app.state::<OpenFiles>();
    let names: Vec<String> = files.iter().map(|p| p.to_string_lossy().into_owned()).collect();
    state.allowed.lock().extend(files);
    state.pending.lock().extend(names.iter().cloned());
    let _ = app.emit(OPEN_FILES_EVENT, names);
}

#[tauri::command]
pub fn take_open_files(state: tauri::State<'_, OpenFiles>) -> Vec<String> {
    std::mem::take(&mut *state.pending.lock())
}

#[tauri::command]
pub async fn read_open_file(
    state: tauri::State<'_, OpenFiles>,
    path: String,
) -> AppResult<tauri::ipc::Response> {
    let p = PathBuf::from(&path);
    if !state.allowed.lock().contains(&p) {
        return Err(AppError::msg("Этот файл не был открыт через Delve."));
    }
    let len = std::fs::metadata(&p)?.len();
    if len > MAX_FILE_BYTES {
        return Err(AppError::msg("Файл больше 1 ГБ."));
    }
    let bytes = tokio::fs::read(&p).await?;
    Ok(tauri::ipc::Response::new(bytes))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn picks_only_supported_existing_files() {
        let dir = tempfile::tempdir().unwrap();
        let map = dir.path().join("Пещера.dd2vtt");
        std::fs::write(&map, "{}").unwrap();
        std::fs::write(dir.path().join("notes.txt"), "x").unwrap();
        let args = vec![
            "--flag".to_owned(),
            "Пещера.dd2vtt".to_owned(),
            "notes.txt".to_owned(),
            "missing.delveworld".to_owned(),
        ];
        let found = files_from_args(&args, Some(dir.path()));
        assert_eq!(found.len(), 1);
        assert!(found[0].ends_with("Пещера.dd2vtt"));
        assert!(supported(Path::new("World.DELVEWORLD")));
    }
}
