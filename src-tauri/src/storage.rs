use rusqlite::{params, Connection};
use serde::Serialize;
use std::path::Path;

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AutosaveRecord {
    pub doc_id: String,
    pub title: String,
    pub payload_json: String,
    pub saved_at: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct VersionSnapshotRecord {
    pub id: i64,
    pub doc_id: String,
    pub label: String,
    pub payload_json: String,
    pub created_at: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RecentFileRecord {
    pub path: String,
    pub title: String,
    pub pinned: bool,
    pub last_opened_at: String,
}

pub fn open_storage(db_path: &Path) -> Result<Connection, String> {
    if let Some(parent) = db_path.parent() {
        std::fs::create_dir_all(parent).map_err(|e| format!("Create DB dir failed: {e}"))?;
    }
    let conn = Connection::open(db_path).map_err(|e| format!("SQLite open failed: {e}"))?;
    conn.execute_batch(
        "PRAGMA journal_mode = WAL;
         PRAGMA synchronous = NORMAL;
         CREATE TABLE IF NOT EXISTS autosave_sessions (
           doc_id TEXT PRIMARY KEY,
           title TEXT NOT NULL,
           payload_json TEXT NOT NULL,
           saved_at TEXT NOT NULL
         );
         CREATE TABLE IF NOT EXISTS version_snapshots (
           id INTEGER PRIMARY KEY AUTOINCREMENT,
           doc_id TEXT NOT NULL,
           label TEXT NOT NULL,
           payload_json TEXT NOT NULL,
           created_at TEXT NOT NULL
         );
         CREATE TABLE IF NOT EXISTS recent_files (
           path TEXT PRIMARY KEY,
           title TEXT NOT NULL,
           pinned INTEGER NOT NULL DEFAULT 0,
           last_opened_at TEXT NOT NULL
         );",
    )
    .map_err(|e| format!("SQLite schema init failed: {e}"))?;
    Ok(conn)
}

pub fn upsert_autosave(
    conn: &Connection,
    doc_id: &str,
    title: &str,
    payload_json: &str,
    saved_at: &str,
) -> Result<(), String> {
    conn.execute(
        "INSERT INTO autosave_sessions (doc_id, title, payload_json, saved_at)
         VALUES (?1, ?2, ?3, ?4)
         ON CONFLICT(doc_id) DO UPDATE SET
           title = excluded.title,
           payload_json = excluded.payload_json,
           saved_at = excluded.saved_at",
        params![doc_id, title, payload_json, saved_at],
    )
    .map_err(|e| format!("Autosave upsert failed: {e}"))?;
    Ok(())
}

pub fn load_latest_autosave(conn: &Connection) -> Result<Option<AutosaveRecord>, String> {
    let mut stmt = conn
        .prepare(
            "SELECT doc_id, title, payload_json, saved_at
             FROM autosave_sessions
             ORDER BY saved_at DESC
             LIMIT 1",
        )
        .map_err(|e| format!("Prepare failed: {e}"))?;

    let mut rows = stmt
        .query_map([], |row| {
            Ok(AutosaveRecord {
                doc_id: row.get(0)?,
                title: row.get(1)?,
                payload_json: row.get(2)?,
                saved_at: row.get(3)?,
            })
        })
        .map_err(|e| format!("Query failed: {e}"))?;

    match rows.next() {
        Some(Ok(rec)) => Ok(Some(rec)),
        Some(Err(e)) => Err(format!("Row decode failed: {e}")),
        None => Ok(None),
    }
}

pub fn clear_autosave(conn: &Connection, doc_id: &str) -> Result<(), String> {
    conn.execute("DELETE FROM autosave_sessions WHERE doc_id = ?1", params![doc_id])
        .map_err(|e| format!("Clear autosave failed: {e}"))?;
    Ok(())
}

pub fn save_snapshot(
    conn: &Connection,
    doc_id: &str,
    label: &str,
    payload_json: &str,
    created_at: &str,
) -> Result<i64, String> {
    conn.execute(
        "INSERT INTO version_snapshots (doc_id, label, payload_json, created_at)
         VALUES (?1, ?2, ?3, ?4)",
        params![doc_id, label, payload_json, created_at],
    )
    .map_err(|e| format!("Save snapshot failed: {e}"))?;
    Ok(conn.last_insert_rowid())
}

pub fn list_snapshots(conn: &Connection, doc_id: &str) -> Result<Vec<VersionSnapshotRecord>, String> {
    let mut stmt = conn
        .prepare(
            "SELECT id, doc_id, label, payload_json, created_at
             FROM version_snapshots
             WHERE doc_id = ?1
             ORDER BY id DESC
             LIMIT 50",
        )
        .map_err(|e| format!("Prepare snapshots failed: {e}"))?;

    let rows = stmt
        .query_map(params![doc_id], |row| {
            Ok(VersionSnapshotRecord {
                id: row.get(0)?,
                doc_id: row.get(1)?,
                label: row.get(2)?,
                payload_json: row.get(3)?,
                created_at: row.get(4)?,
            })
        })
        .map_err(|e| format!("Query snapshots failed: {e}"))?;

    let mut out = Vec::new();
    for r in rows {
        out.push(r.map_err(|e| format!("Decode snapshot failed: {e}"))?);
    }
    Ok(out)
}

pub fn upsert_recent(
    conn: &Connection,
    path: &str,
    title: &str,
    last_opened_at: &str,
) -> Result<(), String> {
    conn.execute(
        "INSERT INTO recent_files (path, title, pinned, last_opened_at)
         VALUES (?1, ?2, 0, ?3)
         ON CONFLICT(path) DO UPDATE SET
           title = excluded.title,
           last_opened_at = excluded.last_opened_at",
        params![path, title, last_opened_at],
    )
    .map_err(|e| format!("Upsert recent failed: {e}"))?;
    Ok(())
}

pub fn list_recent(conn: &Connection) -> Result<Vec<RecentFileRecord>, String> {
    let mut stmt = conn
        .prepare(
            "SELECT path, title, pinned, last_opened_at
             FROM recent_files
             ORDER BY pinned DESC, last_opened_at DESC
             LIMIT 30",
        )
        .map_err(|e| format!("Prepare recent failed: {e}"))?;

    let rows = stmt
        .query_map([], |row| {
            let pinned_int: i64 = row.get(2)?;
            Ok(RecentFileRecord {
                path: row.get(0)?,
                title: row.get(1)?,
                pinned: pinned_int != 0,
                last_opened_at: row.get(3)?,
            })
        })
        .map_err(|e| format!("Query recent failed: {e}"))?;

    let mut out = Vec::new();
    for r in rows {
        out.push(r.map_err(|e| format!("Decode recent failed: {e}"))?);
    }
    Ok(out)
}

pub fn toggle_pin_recent(conn: &Connection, path: &str) -> Result<(), String> {
    conn.execute(
        "UPDATE recent_files SET pinned = CASE WHEN pinned = 0 THEN 1 ELSE 0 END WHERE path = ?1",
        params![path],
    )
    .map_err(|e| format!("Toggle pin failed: {e}"))?;
    Ok(())
}
