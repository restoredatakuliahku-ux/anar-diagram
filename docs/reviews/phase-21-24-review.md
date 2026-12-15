# Phase 21–24 Review — Desktop Ergonomics, Group Feel, Smart Object Align & UML Activity Diagram

## Ringkasan Implementasi

### Phase 21 — Access Menu Bar, New Window, Unsaved Changes Guard, Auto-Save & Save-Session Fix
1. **Desktop Access Menu Bar (`src/components/DesktopMenuBar.tsx`)**:
   - Menambahkan menu bar desktop terstruktur (`File`, `Edit`, `Insert`, `Arrange`, `View`, `Help`) di bilah atas `EditorShell.tsx` lengkap dengan shortcut di sisi kanan, dukungan navigasi hover antar-menu, tutup via klik luar / `Escape`, serta tombol **Jendela Baru (`Ctrl+Shift+N`)**.
2. **Multi-Window Support (`src-tauri/src/lib.rs`, `src-tauri/capabilities/default.json`, `src/engine/io/fileSessionService.ts`)**:
   - Menambahkan command Tauri `open_new_window` (membuka jendela desktop baru `nodo-<ms>` dengan `.disable_drag_drop_handler()`) dan fallback `window.open(..., '_blank')` pada mode browser.
   - Memperbarui capability agar mencakup `["main", "nodo-*"]` serta izin `core:window:allow-close` & `core:window:allow-destroy`.
3. **Peringatan Perubahan Belum Disimpan (`src/components/EditorShell.tsx`)**:
   - Menambahkan modal konfirmasi 3 pilihan (**Simpan & Lanjutkan**, **Abaikan Perubahan**, **Batal**) yang terhubung ke Tauri native `getCurrentWindow().onCloseRequested`, browser `beforeunload`, serta aksi **Dokumen Baru**, **Buka File**, dan **Template & Beranda**.
4. **Opsi Auto-Save (`src/core/store/useEditorStore.ts`, `src/components/EditorShell.tsx`, `src/components/DesktopMenuBar.tsx`)**:
   - Menambahkan toggle `Auto-Save Otomatis` (On/Off) dan pilihan interval `15s / 30s / 60s / 120s` yang tersimpan persisten di `localStorage` (`nodo_autosave_prefs_v1`) serta indikator status cepat di status bar.
   - Jika proyek sudah terikat ke file lokal (`tauri-path` / `fs-handle`), Auto-Save menulis langsung (*in-place*) ke file tujuan dan membersihkan flag `dirty`.
5. **Perbaikan Sesi Simpan `Ctrl+S` Lintas Halaman (`src/engine/io/fileSessionService.ts`, `src-tauri/src/lib.rs`, `src/components/EditorShell.tsx`)**:
   - Menambahkan command `get_default_save_dir` & `saveProjectToTauriPath` agar penyimpanan pertama di aplikasi desktop Tauri mengikat path file nyata (`tauri-path`), serta menyimpan ulang binding `virtual` secara *in-place* di browser fallback sehingga `Ctrl+S` setelah menambah halaman baru tidak lagi memunculkan dialog *Save As*.

### Phase 22 — Group Area Feel, Copy/Duplicate Subgraph & Batch Connector Styling
1. **Group Area Hover & Click-to-Drag (`src/components/CanvasWorkspace.tsx`, `src/engine/renderer/multiLayerRenderer.ts`)**:
   - Menambahkan `hitTestGroupArea` berbasis *Oriented Bounding Box* (`computeOrientedBounds` + transformasi balik rotasi grup).
   - Hover ruang kosong di dalam bingkai *Group* menampilkan outline putus-putus + tint halus dan kursor `move`; klik/drag di ruang kosong *Group* langsung memilih dan menggeser seluruh *Group*.
2. **Copy / Paste Lintas Halaman & Duplicate Mempertahankan Konektor + Grup (`src/core/model/sceneHelpers.ts`, `src/core/commands/nodeCommands.ts`, `src/components/EditorShell.tsx`)**:
   - Menambahkan `collectSelectionSubgraph(scene, selectedIds)` yang otomatis menyertakan seluruh konektor internal antar-shape terpilih beserta `GroupNode` utuhnya.
   - `cloneNodesWithNewIds` meremapping seluruh `from.shapeId`, `to.shapeId`, `waypoints`, `group.childIds`, serta membersihkan `parentId` lintas halaman.
3. **Styling Konektor Massal dalam Group / Multi-Select (`src/core/commands/connectorCommands.ts`, `src/components/PropertyInspector.tsx`)**:
   - Menambahkan `createUpdateConnectorsCommand` (1 langkah Undo/Redo) dan `collectRelevantConnectors`.
   - Inspector kini menampilkan panel **Gaya Konektor dalam Grup** (atau **Gaya Konektor (Massal)** saat beberapa konektor dipilih langsung) untuk mengatur warna, ketebalan, pola garis, routing, ujung awal, dan ujung akhir sekaligus.

### Phase 23 — Smart Object Align (Single Shape & Atomic Group) + Panel Object Align
1. **Atomic Align Engine (`src/core/commands/nodeCommands.ts`)**:
   - Merombak `createAlignNodesCommand` dan `createDistributeNodesCommand` dengan konsep *Atomic Align Units* (`buildAlignUnits` + `translateAlignUnit`):
     - **1 Unit terpilih (1 shape tunggal ATAU 1 Group utuh)**: rata kiri/tengah/kanan/atas/tengah-V/bawah terhadap batas halaman aktif. Anggota *Group* tidak lagi bertumpuk ke satu titik dan waypoint konektor internal ikut bergeser presisi.
     - **2+ Unit terpilih**: meratakan antar-unit dengan menjaga setiap *Group* tetap utuh sebagai 1 kartu.
2. **Menu & Panel Khusus Object Align (`src/components/PropertyInspector.tsx`, `src/components/EditorShell.tsx`, `src/components/DesktopMenuBar.tsx`)**:
   - Tombol Align di toolbar aktif mulai 1 shape terpilih.
   - Menambahkan panel khusus **Object Align** (terpisah jelas dari Text Align) dengan indikator dinamis (*Terhadap Halaman* vs *Antar Objek*) di tab `Arrange` (1 shape), panel *Multi-Selection/Group*, serta menu `Arrange → Object Align`.

### Phase 24 — Library UML 2.5 Activity Diagram & Starter Template
1. **11 Shape Standar UML 2.5 Activity Diagram (`src/engine/shapes/shapeRegistry.ts`)**:
   - Menambahkan kategori `activity` beserta 11 shape vektor berbasis Shared Path IR: `act-initial`, `act-action`, `act-decision`, `act-fork-h`, `act-fork-v`, `act-send-signal`, `act-accept-event`, `act-time-event`, `act-flow-final`, `act-final` (bullseye dual sub-layer), dan `act-object`.
2. **Mode Diagram, Skema & Template (`src/core/model/types.ts`, `docs/schemas/ffd-document-v1.schema.json`, `src/components/ShapeLibraryPanel.tsx`, `src/i18n/locales/*.json`, `src/engine/templates/templates.ts`)**:
   - Menambahkan mode `'uml-activity'` (`Activity Diagram`) ke union tipe, JSON Schema `.ffd` v1, lokalisasi ID/EN, serta template pemula `uml-activity-order` yang tervalidasi penuh terhadap skema AJV.

## Hasil Verifikasi
- `npm run typecheck` (`tsc --noEmit`): 0 error.
- `npm test` (Vitest): seluruh suite (termasuk `tests/phase21/desktop-ergonomics.test.ts` + AJV schema parity) lulus 100%.
- `npm run build` (Vite production bundle): sukses tanpa error.
- `cargo metadata --manifest-path src-tauri/Cargo.toml --locked --no-deps`: valid.
