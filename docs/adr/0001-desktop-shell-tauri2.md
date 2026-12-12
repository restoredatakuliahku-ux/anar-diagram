# ADR-0001: Pilihan Shell Desktop — Tauri 2 (Rust)

- **Status:** Accepted
- **Tanggal:** 2026-12-13
- **Konteks:** FlowForge membutuhkan aplikasi desktop lintas platform (Windows 10+, macOS 12+, Ubuntu 22.04+) dengan ukuran installer < 40 MB, konsumsi memori < 400 MB untuk 2.000 shape, cold startup < 2 detik, akses file sistem aman (`.ffd`, SQLite autosave), dan dukungan offline 100%.

## Keputusan
Menggunakan **Tauri 2 (Rust)** sebagai shell desktop dengan frontend **React 18 + TypeScript + Vite**.

## Alasan
1. **Ukuran & Memori:** Memanfaatkan OS WebView (WebView2 / WKWebView / WebKitGTK) sehingga ukuran installer berada di kisaran 10–20 MB dan overhead RAM jauh lebih rendah dibanding membundel Chromium (Electron).
2. **Keamanan Offline-First:** Tauri 2 menyediakan sistem kapabilitas/izin (*capabilities*) granular, CSP ketat, serta operasi I/O (ekstraksi ZIP `.ffd`, atomic file write, SQLite WAL via `rusqlite`) sepenuhnya terisolasi di backend Rust.
3. **Kinerja Native:** Operasi ZIP dan SQLite autosave 30 detik berjalan di thread native Rust tanpa memblokir main thread rendering Canvas 2D.

## Konsekuensi & Mitigasi
- **Perbedaan WebView lintas OS:** Pengujian visual dan rendering Canvas/WASM dilakukan di 3 OS sejak Phase 0 melalui GitHub Actions matrix.
- **Kebutuhan toolchain lokal:** Developer lokal perlu memasang Rust + C compiler + library WebKitGTK dev di Linux. Semua kode frontend tetap bisa dikembangkan dan diuji secara mandiri via `npm run dev` dan `vitest` tanpa menunggu kompilasi Rust.
