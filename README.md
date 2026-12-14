# Nodo

<p align="left">
  <img src="public/nodo-logo.png" alt="Nodo Logo" width="72" />
</p>

**Nodo** adalah aplikasi desktop diagramming **offline-first** lintas platform (Windows, macOS, Linux) sebagai alternatif modern, cepat, dan ringan untuk Microsoft Visio. Dibangun di atas **Tauri 2 (Rust)**, **React 18 + TypeScript**, dan **Canvas 2D Multi-Layer Engine** yang mampu merender 2.000+ shape dan 3.000+ konektor dengan mulus.

![License](https://img.shields.io/badge/license-MIT-blue.svg)
![Version](https://img.shields.io/badge/version-1.4.0-indigo.svg)
![Tests](https://img.shields.io/badge/tests-107%20passing-brightgreen.svg)

---

## Fitur Utama

### Canvas & Rendering Engine
- **Multi-Layer Canvas 2D Engine** (Background/Grid, Content dengan Viewport Culling + Quadtree Spatial Index, dan Interaction Overlay) dengan zoom `10%–400%`, pan, ruler, minimap, dan smart alignment/spacing guides.
- **Shape Registry (57 Shape · 8 Kategori · 6 Tipe Container):** General, Flowchart, UML 2.5 (Class, Sequence, Use Case, Component, Deployment, State, Activity), ERD (Crow's Foot), Network, BPMN 2.0, C4/Cloud, Wireframe UI, serta Container (`frame`, `uml-package`, `uml-boundary`, `uml-fragment`, `network-subnet`, dan **Full Swimlane** horizontal/vertikal).
- **Smart Connector Engine:** 4 mode routing (`straight`, `orthogonal` via A* Web Worker, `curved` Bezier, `free`), 13 tipe marker/panah (termasuk UML 2.5 & ERD Crow's Foot), *line jump/bridge*, label multi-baris berposisi rasio `t` dengan *knockout background*, Floating Mini-Toolbar konektor, dan deteksi dangling connector.
- **Full Photo / Image & Sanitized SVG Engine:** Pratinjau foto (`PNG`/`JPG`/`WebP`) & SVG langsung di kanvas, Inspector (fit mode `contain`/`cover`/`stretch`, bingkai, caption), drag-and-drop gambar, paste screenshot (`Ctrl+V`), serta bundel otomatis di arsip `.ffd` dan ekspor SVG/PDF.
- **Custom Shape Studio v2:** Studio menggambar visual (Edit Titik, Pen Poligon, Gambar Bebas Freehand, Port Koneksi, impor `.svg`) dengan pilihan simpan **Project Ini**, **Aplikasi Global**, atau **Keduanya**, serta fitur Edit & Hapus aman (*safe delete fallback*).

### Domain Modeling & Produktivitas
- **UML & ERD Inspector:** Editor atribut/metode UML dengan syntax parser (`+ name: Type`), validasi relasi UML 2.5, UML Sequence activation bar & fragment (`alt`/`opt`/`loop`), serta tabel ERD (`PK`/`FK`/`Nullable`).
- **Auto-Layout (6 Mode) & Auto-Tidy:** Hierarchical (Top-Down & Left-Right), Tree, Radial, Organic (Force-Directed), Grid, dan perapian konektor otomatis dalam 1 langkah Undo/Redo.
- **Multi-Page & Layer Manager:** Tab multi-halaman, visibilitas/lock layer, Command Palette (`Ctrl+K`), Find & Replace (`Ctrl+F`), 10 template siap pakai, dan riwayat Undo/Redo hingga 200 langkah.
- **Aksesibilitas & Lokal:** Bilingual (**Bahasa Indonesia** & **English**), tema **Light / Dark / System**, skala UI `100%–150%`, dan kontras WCAG 2.1 AA.

### Interoperabilitas, Persistensi & Ekspor
- **Save / Save As Desktop & Format `.ffd` (ZIP Terbuka):** Mekanisme **Save (`Ctrl+S`)** & **Save As (`Ctrl+Shift+S`)** bergaya Word/Visio (pilih lokasi saat simpan pertama, *overwrite in-place* pada simpan berikutnya), drag-and-drop `.ffd`/`.json` untuk membuka, serta isi `document.json` (divalidasi JSON Schema v1.0.0) + aset terdeduplikasi SHA-256 dengan *atomic write* & proteksi *zip-slip*.
- **Autosave & Crash Recovery:** Penyimpanan otomatis lokal berkala (SQLite WAL di Tauri / fallback lokal di browser) beserta Version History Snapshots.
- **Ekspor Multi-Format:** Vector **SVG** (berbasis Shared Path IR), **PNG / JPEG / WebP** (1x–4x DPI), dan **PDF** (multi-halaman & *print tiling*).
- **Power Tools & Ekstensibilitas:**
  - Text-to-Diagram (**Mermaid** Flowchart/Class & **PlantUML** Sequence).
  - Impor XML **`.drawio`** dan impor SVG/gambar ter-sanitasi XSS.
  - Code Generation: UML Class → **TypeScript** & **Java**, ERD → **SQL DDL**.
  - **CSV Data Linking** ke metadata shape & **Custom Shape / Port Editor** visual.
  - Fondasi sinkronisasi **CRDT LWW-Element-Map** deterministik untuk kolaborasi multi-peer.

---

## Tech Stack

| Lapisan | Teknologi |
| :--- | :--- |
| **Desktop Shell & Backend** | Tauri 2, Rust (`rusqlite` WAL, `zip`, `sha2`, `serde`) |
| **Frontend UI** | React 18, TypeScript 5.7, Vite 6, Tailwind CSS, Radix UI, Lucide Icons |
| **State & History** | Zustand, Immer (Command Pattern + Patch Undo/Redo) |
| **Canvas, Routing & Export** | HTML5 Canvas 2D + Shared Path IR, Web Worker A* Router, `fflate`, `pdf-lib` |
| **Testing & Validasi** | Vitest, JSDOM, AJV JSON Schema 2020-12 |

---

## Memulai (Quick Start)

### Prasyarat
- **Node.js** >= 20 & **npm** >= 10
- *(Opsional untuk build desktop native)* **Rust** toolchain + dependensi sistem [Tauri 2](https://v2.tauri.app/start/prerequisites/)

### Instalasi & Pengembangan (Web / Vite)
```bash
git clone https://github.com/restoredatakuliahku-ux/anar-diagram.git
cd anar-diagram
npm install
npm run dev
```

### Pengembangan & Build Desktop (`.exe` / `.msi` / `.dmg` / `.AppImage` / `.deb`)

#### 1. Prasyarat Dependensi Sistem (Ubuntu 24.04 / Debian)
Jika muncul error `linker cc not found` saat menjalankan Tauri build di Linux, install toolchain C dan library sistem Tauri 2 terlebih dahulu:
```bash
sudo apt update && sudo apt install -y \
  build-essential curl wget file libxdo-dev libssl-dev \
  libayatana-appindicator3-dev librsvg2-dev \
  libwebkit2gtk-4.1-dev libgtk-3-dev patchelf pkg-config
```

#### 2. Jalankan Mode Dev & Build Lokal
```bash
# Jalankan aplikasi desktop dalam mode dev
npm run tauri dev

# Build installer lokal tanpa signing key (menghasilkan installer sesuai OS host)
npm run tauri build -- --config '{"bundle":{"createUpdaterArtifacts":false}}'

# Build rilis bertanda tangan (jika TAURI_SIGNING_PRIVATE_KEY sudah diatur)
npm run tauri build
```

Hasil installer lokal tersimpan di `src-tauri/target/release/bundle/`:
- **Linux:** `bundle/deb/*.deb` dan `bundle/appimage/*.AppImage`
- **Windows:** `bundle/nsis/*-setup.exe` dan `bundle/msi/*.msi`
- **macOS:** `bundle/dmg/*.dmg`

#### 3. Build Multi-OS Otomatis (`.exe`, `.msi`, `.dmg`, `.AppImage`, `.deb`) via GitHub Actions
Build lokal hanya membuat installer untuk OS yang sedang dipakai. Untuk mem-build seluruh OS secara bersamaan (termasuk Windows `.exe` dari mesin Linux):
```bash
git push origin main --tags
```
Workflow [`.github/workflows/release.yml`](.github/workflows/release.yml) (`Release Nodo v1.x`) akan otomatis berjalan pada tag `v*` (atau bisa dipicu manual dari tab **Actions** GitHub) dan melampirkan seluruh installer di halaman **Releases**.

### Pengujian & Build Produksi
```bash
npm run typecheck   # TypeScript strict check (tsc --noEmit)
npm test            # Jalankan seluruh 32 suite / 107 test (Vitest)
npm run build       # Typecheck + Vite production bundle
```

---

## Struktur Proyek

```text
.
├── .github/workflows/       # CI (ci.yml) & Multi-OS Release pipeline (release.yml)
├── docs/
│   ├── adr/                 # Architecture Decision Records (ADR 0001–0004)
│   ├── reviews/             # Laporan Review Gate (Phase 0 – Phase 20)
│   ├── schemas/             # JSON Schema resmi dokumen .ffd v1.0.0
│   ├── user-guide-id.md     # Panduan Pengguna (Bahasa Indonesia)
│   ├── user-guide-en.md     # User Guide (English)
│   └── beta-testing-protocol.md
├── src/
│   ├── components/          # UI EditorShell, CanvasWorkspace, Inspector, Modals
│   ├── core/                # Data model, Command Pattern, Zustand stores
│   ├── engine/              # Geometry, Spatial Quadtree, Renderer, Router, Domains,
│   │                        # Auto-Layout, Interop (Mermaid/.drawio/CSV), Export, CRDT
│   ├── i18n/                # Lokalisasi ID & EN
│   └── styles/              # Design tokens & tema
├── src-tauri/               # Backend Rust Tauri 2 (.ffd atomic I/O, SQLite WAL, native icons)
└── tests/                   # Pengujian otomatis terstruktur Phase 0 – Phase 17
```

---

## Dokumentasi Terkait

- **Panduan Pengguna:** [Bahasa Indonesia](docs/user-guide-id.md) · [English](docs/user-guide-en.md)
- **Dokumen Kebutuhan (PRD):** [PRD - FlowForge](PRD%20-%20FlowForge%20Aplikasi%20Desktop%20Diagram%20(Alternatif%20Visio).md)
- **Arsitektur (ADR):** [Tauri 2](docs/adr/0001-desktop-shell-tauri2.md) · [Canvas 2D Shared IR](docs/adr/0002-canvas2d-shared-ir-export.md) · [Web Worker Router](docs/adr/0003-connector-routing-worker.md) · [Model & Format `.ffd`](docs/adr/0004-data-model-and-ffd-format.md)
- **Skema `.ffd` v1:** [ffd-document-v1.schema.json](docs/schemas/ffd-document-v1.schema.json)
- **Laporan Review Gate:** [Phase 6 Release Readiness](docs/reviews/phase-6-release-readiness.md) · [Phase 7 Post-MVP Review](docs/reviews/phase-7-review.md) · [Phase 8–12 UX & Desktop Packaging Review](docs/reviews/phase-8-12-review.md) · [Phase 13–16 Desktop Polish Review](docs/reviews/phase-13-16-review.md) · [Phase 17–20 Improvements Review](docs/reviews/phase-17-20-review.md)

---

## Lisensi

Proyek ini dirilis di bawah lisensi **MIT** — lihat file [LICENSE](LICENSE) untuk detail lengkap.
