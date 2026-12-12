pub mod ffd;
pub mod storage;

use serde::Serialize;
use std::path::PathBuf;
use tauri::{AppHandle, Manager};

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
pub fn get_app_info() -> AppInfo {
    AppInfo {
        name: "FlowForge",
        version: env!("CARGO_PKG_VERSION"),
        schema_version: "1.0.0",
        os: std::env::consts::OS,
        arch: std::env::consts::ARCH,
    }
}

#[tauri::command]
pub fn ping_ipc(nonce: u64) -> u64 {
    nonce
}

#[tauri::command]
pub fn save_ffd_atomic(path: String, bytes: Vec<u8>) -> Result<(), String> {
    ffd::atomic_write_bytes(&PathBuf::from(path), &bytes)
}

#[tauri::command]
pub fn read_ffd_bytes(path: String) -> Result<Vec<u8>, String> {
    let bytes = std::fs::read(&path).map_err(|e| format!("Failed reading .ffd file: {e}"))?;
    // Validate archive integrity & zip-slip safety before returning to WebView
    let _ = ffd::validate_and_extract_document_json(&bytes)?;
    Ok(bytes)
}

#[tauri::command]
pub fn upsert_autosave(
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
pub fn load_latest_autosave(app: AppHandle) -> Result<Option<storage::AutosaveRecord>, String> {
    let conn = storage::open_storage(&resolve_db_path(&app)?)?;
    storage::load_latest_autosave(&conn)
}

#[tauri::command]
pub fn clear_autosave(app: AppHandle, doc_id: String) -> Result<(), String> {
    let conn = storage::open_storage(&resolve_db_path(&app)?)?;
    storage::clear_autosave(&conn, &doc_id)
}

#[tauri::command]
pub fn save_version_snapshot(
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
pub fn list_version_snapshots(
    app: AppHandle,
    doc_id: String,
) -> Result<Vec<storage::VersionSnapshotRecord>, String> {
    let conn = storage::open_storage(&resolve_db_path(&app)?)?;
    storage::list_snapshots(&conn, &doc_id)
}

#[tauri::command]
pub fn upsert_recent_file(
    app: AppHandle,
    path: String,
    title: String,
    last_opened_at: String,
) -> Result<(), String> {
    let conn = storage::open_storage(&resolve_db_path(&app)?)?;
    storage::upsert_recent(&conn, &path, &title, &last_opened_at)
}

#[tauri::command]
pub fn list_recent_files(app: AppHandle) -> Result<Vec<storage::RecentFileRecord>, String> {
    let conn = storage::open_storage(&resolve_db_path(&app)?)?;
    storage::list_recent(&conn)
}

#[tauri::command]
pub fn toggle_pin_recent_file(app: AppHandle, path: String) -> Result<(), String> {
    let conn = storage::open_storage(&resolve_db_path(&app)?)?;
    storage::toggle_pin_recent(&conn, &path)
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
            toggle_pin_recent_file
        ])
        .run(tauri::generate_context!())
        .expect("error while running FlowForge Tauri application");
}
