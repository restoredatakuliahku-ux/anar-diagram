pub mod ffd;
pub mod storage;

use serde::Serialize;
use std::path::PathBuf;
use std::time::{SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Manager, WebviewUrl, WebviewWindowBuilder};

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AppInfo {
    pub name: &'static str,
    pub version: &'static str,
    pub schema_version: &'static str,
    pub os: &'static str,
    pub arch: &'static str,
}

fn resolve_db_path(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("Unable to resolve app_data_dir: {e}"))?;
    Ok(dir.join("flowforge.sqlite3"))
}

#[tauri::command]
fn get_app_info() -> AppInfo {
    AppInfo {
        name: "Nodo",
        version: env!("CARGO_PKG_VERSION"),
        schema_version: "1.0.0",
        os: std::env::consts::OS,
        arch: std::env::consts::ARCH,
    }
}

#[tauri::command]
fn ping_ipc(nonce: u64) -> u64 {
    nonce
}

#[tauri::command]
fn save_ffd_atomic(path: String, bytes: Vec<u8>) -> Result<(), String> {
    ffd::atomic_write_bytes(&PathBuf::from(path), &bytes)
}

#[tauri::command]
fn read_ffd_bytes(path: String) -> Result<Vec<u8>, String> {
    let bytes = std::fs::read(&path).map_err(|e| format!("Failed reading .ffd file: {e}"))?;
    // Validate archive integrity & zip-slip safety before returning to WebView
    let _ = ffd::validate_and_extract_document_json(&bytes)?;
    Ok(bytes)
}

#[tauri::command]
fn upsert_autosave(
    app: AppHandle,
    doc_id: String,
    title: String,
    payload_json: String,
    saved_at: String,
) -> Result<(), String> {
    let conn = storage::open_storage(&resolve_db_path(&app)?)?;
    storage::upsert_autosave(&conn, &doc_id, &title, &payload_json, &saved_at)
}

#[tauri::command]
fn load_latest_autosave(app: AppHandle) -> Result<Option<storage::AutosaveRecord>, String> {
    let conn = storage::open_storage(&resolve_db_path(&app)?)?;
    storage::load_latest_autosave(&conn)
}

#[tauri::command]
fn clear_autosave(app: AppHandle, doc_id: String) -> Result<(), String> {
    let conn = storage::open_storage(&resolve_db_path(&app)?)?;
    storage::clear_autosave(&conn, &doc_id)
}

#[tauri::command]
fn save_version_snapshot(
    app: AppHandle,
    doc_id: String,
    label: String,
    payload_json: String,
    created_at: String,
) -> Result<i64, String> {
    let conn = storage::open_storage(&resolve_db_path(&app)?)?;
    storage::save_snapshot(&conn, &doc_id, &label, &payload_json, &created_at)
}

#[tauri::command]
fn list_version_snapshots(
    app: AppHandle,
    doc_id: String,
) -> Result<Vec<storage::VersionSnapshotRecord>, String> {
    let conn = storage::open_storage(&resolve_db_path(&app)?)?;
    storage::list_snapshots(&conn, &doc_id)
}

#[tauri::command]
fn upsert_recent_file(
    app: AppHandle,
    path: String,
    title: String,
    last_opened_at: String,
) -> Result<(), String> {
    let conn = storage::open_storage(&resolve_db_path(&app)?)?;
    storage::upsert_recent(&conn, &path, &title, &last_opened_at)
}

#[tauri::command]
fn list_recent_files(app: AppHandle) -> Result<Vec<storage::RecentFileRecord>, String> {
    let conn = storage::open_storage(&resolve_db_path(&app)?)?;
    storage::list_recent(&conn)
}

#[tauri::command]
fn toggle_pin_recent_file(app: AppHandle, path: String) -> Result<(), String> {
    let conn = storage::open_storage(&resolve_db_path(&app)?)?;
    storage::toggle_pin_recent(&conn, &path)
}

#[tauri::command]
fn get_default_save_dir(app: AppHandle) -> Result<String, String> {
    let dir = app
        .path()
        .document_dir()
        .or_else(|_| app.path().home_dir())
        .or_else(|_| app.path().app_data_dir())
        .map_err(|e| format!("Unable to resolve save directory: {e}"))?;
    Ok(dir.to_string_lossy().to_string())
}

#[tauri::command]
fn open_new_window(app: AppHandle) -> Result<String, String> {
    let ms = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or(0);
    let label = format!("nodo-{ms}");
    WebviewWindowBuilder::new(&app, &label, WebviewUrl::App("index.html".into()))
        .title("Nodo")
        .inner_size(1280.0, 800.0)
        .min_inner_size(760.0, 540.0)
        .resizable(true)
        .disable_drag_drop_handler()
        .build()
        .map_err(|e| format!("Failed to open new window: {e}"))?;
    Ok(label)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![
            get_app_info,
            ping_ipc,
            save_ffd_atomic,
            read_ffd_bytes,
            upsert_autosave,
            load_latest_autosave,
            clear_autosave,
            save_version_snapshot,
            list_version_snapshots,
            upsert_recent_file,
            list_recent_files,
            toggle_pin_recent_file,
            get_default_save_dir,
            open_new_window
        ])
        .run(tauri::generate_context!())
        .expect("error while running Nodo Tauri application");
}
