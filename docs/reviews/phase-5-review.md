# Phase 5 Review Gate Report — FlowForge

**Tanggal:** 2026-12-13  
**Fase:** Phase 5 — Persistensi File (`.ffd`), Autosave, Impor/Ekspor & Integrasi OS

## Cakupan yang Diimplementasikan
1. **Format File Native `.ffd` (ZIP) & Backend Rust Tauri:**
   - [ffdCodec.ts](../../src/engine/io/ffdCodec.ts) & [src-tauri/src/ffd.rs](../../src-tauri/src/ffd.rs): packing/unpacking arsip ZIP `.ffd` (`document.json` + content-addressed `assets/<hash>.<ext>`), **Atomic Save** di Rust (write-temp → `sync_all` → rename), **Schema Migrator** (migrasi v0.9 → v1.0.0 & penolakan major version tak didukung), serta validasi anti **zip-slip** di frontend & Rust.
2. **SQLite WAL Autosave, Crash Recovery, Version Snapshots & Recent/Pinned:**
   - [src-tauri/src/storage.rs](../../src-tauri/src/storage.rs), [src-tauri/src/lib.rs](../../src-tauri/src/lib.rs), & [persistenceService.ts](../../src/engine/io/persistenceService.ts): tabel SQLite WAL (`autosave_sessions`, `version_snapshots`, `recent_files`) dengan fallback adaptif untuk dev web/Vitest, autosave tiap 30 detik, banner **Crash Recovery** saat startup, riwayat versi lokal ([VersionHistoryModal.tsx](../../src/components/VersionHistoryModal.tsx)), serta Recent & Pinned files.
3. **Pipeline Ekspor Terpadu (Shared IR) & Print Tiling:**
   - [svgExporter.ts](../../src/engine/export/svgExporter.ts): SVG Vektor mandiri memakai *Shared Path IR*, *Shared Text-Layout IR*, WCAG `<title>`/`<desc>` (`altText`), 5 tipe Container, UML Class 3 kompartemen, ERD PK/FK, Sequence Activation Bars, 13 marker panah, dan opsi area halaman/seleksi + background transparan.
   - [rasterPdfExporter.ts](../../src/engine/export/rasterPdfExporter.ts): ekspor **PNG (1x/2x/4x, transparan)** & **JPG**, **PDF Vektor** (1 halaman / semua halaman) via `pdf-lib`, serta kalkulasi **Print Tiling** multi-halaman.
4. **Impor Aman & 10 Template Bawaan PRD:**
   - [importSanitizer.ts](../../src/engine/io/importSanitizer.ts): sanitasi SVG anti-XSS (menghapus `<script>`, `<iframe>`, `<foreignObject>`, atribut `on*`, dan URI `javascript:`) + ekstraksi path SVG untuk custom shape import.
   - [templates.ts](../../src/engine/templates/templates.ts): 10 template siap pakai (Flowchart, Swimlane, ERD, UML Class, UML Sequence, Network Topology, Cloud VPC, Org Chart, Mind Map, Kanban).
   - [WelcomeScreen.tsx](../../src/components/WelcomeScreen.tsx), [ExportDialog.tsx](../../src/components/ExportDialog.tsx), & [EditorShell.tsx](../../src/components/EditorShell.tsx): layar awal, dialog ekspor dengan live SVG preview, shortcut `Ctrl+S` / `Ctrl+O` / `Ctrl+E` / `Ctrl+P`.

## Hasil Verifikasi Review Gate 5

| Dimensi Review | Instrumen Verifikasi | Status | Hasil Terukur |
| :--- | :--- | :---: | :--- |
| **Round-Trip `.ffd` & 1 MB Speed** | `tests/phase5/ffd-roundtrip-security.test.ts` (5 tests) | **PASS** | 5/5 lulus: deep-equal dokumen multi-page + aset biner, buka file > 1 MB (5.000 node) **< 1 detik** (NFR Section 8), migrasi v0.9 → v1.0.0 |
| **Security Audit (Zip-Slip & XSS)** | `tests/phase5/ffd-roundtrip-security.test.ts` + Rust `ffd.rs` | **PASS** | Path traversal `../../etc/passwd`, `/etc/passwd`, `\` ditolak; payload `<script>`, `<foreignObject>`, `onload=`, `javascript:` ter-sanitasi |
| **10 Template, SVG & Vector PDF** | `tests/phase5/export-parity.test.ts` (4 tests) | **PASS** | 4/4 lulus: 10/10 template lulus JSON Schema `.ffd` v1, SVG menyertakan WCAG `<title>/<desc>` + UML/ERD/Sequence, PDF Vektor 1 & 2 halaman valid via `pdf-lib`, Print Tiling 2×2 akurat |
| **Crash Recovery & Snapshots** | `tests/phase5/autosave-recovery.test.ts` (3 tests) | **PASS** | 3/3 lulus: simulasi crash memulihkan dokumen utuh, version snapshot simpan/rollback akurat, pinned file terurut paling atas |
| **Regresi Phase 0–4** | `tests/phase0..4/*.test.ts` (47 tests) | **PASS** | 47/47 lulus tanpa regresi |
| **Typecheck & Production Build** | `npm run typecheck && npm run build` | **PASS** | 0 error TypeScript; `vite build` 15,96s *(catatan optimasi Phase 6: lazy-load `pdf-lib` untuk memangkas chunk utama)* |

## Keputusan Gate
- **Review Gate 5:** **GO** — seluruh kriteria kelulusan Phase 5 terpenuhi. Siap melanjutkan ke **Phase 6: Beta Tertutup, Optimasi Performa & Rilis v1.0**.
