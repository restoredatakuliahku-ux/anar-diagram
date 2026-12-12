use std::fs::{self, File};
use std::io::{Read, Write};
use std::path::{Component, Path};
use zip::write::SimpleFileOptions;
use zip::{CompressionMethod, ZipArchive, ZipWriter};

/// Validates an archive entry path inside a `.ffd` ZIP archive to prevent zip-slip traversal.
pub fn is_safe_archive_path(raw_path: &str) -> bool {
    if raw_path.is_empty() || raw_path.contains('\\') {
        return false;
    }
    let path = Path::new(raw_path);
    if path.is_absolute() {
        return false;
    }
    for comp in path.components() {
        match comp {
            Component::Normal(_) => {}
            _ => return false,
        }
    }
    true
}

/// Writes `.ffd` bytes atomically (write temp file -> sync_all -> rename) to prevent corruption on power loss.
pub fn atomic_write_bytes(target_path: &Path, bytes: &[u8]) -> Result<(), String> {
    if let Some(parent) = target_path.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("Failed creating parent dir: {e}"))?;
    }
    let tmp_path = target_path.with_extension("ffd.tmp");
    {
        let mut file =
            File::create(&tmp_path).map_err(|e| format!("Failed creating temp file: {e}"))?;
        file.write_all(bytes)
            .map_err(|e| format!("Failed writing temp file: {e}"))?;
        file.sync_all()
            .map_err(|e| format!("Failed syncing temp file: {e}"))?;
    }
    fs::rename(&tmp_path, target_path)
        .map_err(|e| format!("Failed renaming temp file atomically: {e}"))?;
    Ok(())
}

/// Validates every entry inside a `.ffd` ZIP buffer before returning `document.json`.
pub fn validate_and_extract_document_json(zip_bytes: &[u8]) -> Result<String, String> {
    let cursor = std::io::Cursor::new(zip_bytes);
    let mut archive =
        ZipArchive::new(cursor).map_err(|e| format!("Invalid .ffd ZIP archive: {e}"))?;

    let mut document_json: Option<String> = None;
    for i in 0..archive.len() {
        let mut entry = archive
            .by_index(i)
            .map_err(|e| format!("Failed reading ZIP entry: {e}"))?;
        let name = entry.name().to_string();
        if !is_safe_archive_path(&name) {
            return Err(format!("Blocked unsafe ZIP entry path (zip-slip): {name}"));
        }
        if name == "document.json" {
            let mut buf = String::new();
            entry
                .read_to_string(&mut buf)
                .map_err(|e| format!("Failed reading document.json: {e}"))?;
            document_json = Some(buf);
        }
    }

    document_json.ok_or_else(|| "Missing document.json inside .ffd archive".to_string())
}

/// Helper to pack a `document.json` string into a valid deflated `.ffd` ZIP buffer.
pub fn pack_document_json_zip(doc_json: &str) -> Result<Vec<u8>, String> {
    let mut cursor = std::io::Cursor::new(Vec::new());
    {
        let mut writer = ZipWriter::new(&mut cursor);
        let opts = SimpleFileOptions::default().compression_method(CompressionMethod::Deflated);
        writer
            .start_file("document.json", opts)
            .map_err(|e| format!("ZIP start_file error: {e}"))?;
        writer
            .write_all(doc_json.as_bytes())
            .map_err(|e| format!("ZIP write error: {e}"))?;
        writer.finish().map_err(|e| format!("ZIP finish error: {e}"))?;
    }
    Ok(cursor.into_inner())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn accepts_safe_ffd_paths() {
        assert!(is_safe_archive_path("document.json"));
        assert!(is_safe_archive_path("assets/a1b2c3.png"));
    }

    #[test]
    fn rejects_zip_slip_paths() {
        assert!(!is_safe_archive_path(""));
        assert!(!is_safe_archive_path("../evil.txt"));
        assert!(!is_safe_archive_path("assets/../../etc/passwd"));
        assert!(!is_safe_archive_path("/etc/passwd"));
        assert!(!is_safe_archive_path("assets\\evil.png"));
    }

    #[test]
    fn roundtrips_ffd_zip_archive() {
        let sample = r#"{"schemaVersion":"1.0.0","id":"d1","title":"Test"}"#;
        let packed = pack_document_json_zip(sample).expect("pack failed");
        let extracted = validate_and_extract_document_json(&packed).expect("extract failed");
        assert_eq!(extracted, sample);
    }
}
