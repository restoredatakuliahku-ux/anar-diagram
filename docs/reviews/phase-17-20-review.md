# Laporan Review Implementasi — Phase 17 s.d. Phase 20

**Versi Target:** Nodo `v1.4.0` (siap rilis setelah verifikasi)  
**Cakupan:** 8 kebutuhan perbaikan & peningkatan UX + perbaikan Drag & Drop Windows WebView2.

---

## Ringkasan Perubahan per Phase

### Phase 17 — Interaksi Kanvas, Insert Line & Fix Drag-and-Drop Windows
- **Shortcut `Ctrl+N` Halaman Baru:** Ditambahkan pada `EditorShell.tsx` (mencegah jendela baru browser, otomatis membuat halaman baru, reset seleksi, toast konfirmasi), terdokumentasi di `ShortcutsHelpModal.tsx`, Command Palette, dan tooltip tombol `+` halaman.
- **Pemisahan Tegas Hover-Link vs Selected-Resize:**
  - Prioritas hit-test di `CanvasWorkspace.tsx` dibalik sehingga **8 Resize Handles + Rotate + Corner Radius** (single & group, radius `10px`) selalu dicek PERTAMA sebelum port & quick-create.
  - Di `multiLayerRenderer.ts`, lingkaran Port disembunyikan pada shape yang sudah terpilih dalam mode `Select` agar tidak menumpuk dengan handle `N / S / E / W`, sementara panah Quick-Create di luar bounding box tetap mendukung klik (quick-create) maupun drag (`>= 5px`) untuk menarik konektor baru.
  - Hover pada shape yang *belum terpilih* tetap menampilkan Port biru untuk drag-link cepat.
- **Fitur Insert Line:**
  - Tool **`Garis (L)`** baru di toolbar utama (drag untuk menggambar garis bebas, tahan `Shift` untuk snap sudut 15°) serta 3 kartu garis (`Garis Lurus`, `Garis Panah`, `Garis Putus`) di `ShapeLibraryPanel.tsx`.
  - Garis bebas diberi penanda `data.isStandaloneLine = true` sehingga tidak dianggap *dangling connector*, mendukung drag seluruh badan garis (`move-connector`), dan ujungnya bisa diubah atau ditempel ke port.
- **Fix Drag & Drop Windows (Tauri 2 / WebView2):**
  - Menambahkan `"dragDropEnabled": false` di `src-tauri/tauri.conf.json` agar handler OLE Win32 Tauri tidak lagi memblokir HTML5 DnD di Windows WebView2.
  - Menerapkan **Pointer-Based Drag & Drop lintas OS** dengan floating ghost preview di `ShapeLibraryPanel.tsx` & `CanvasWorkspace.tsx`.

### Phase 18 — Setting Fill & Border/Line + Setting Warna Sekitar & Kanvas
- **Setting Fill & Border/Line Lengkap:**
  - Panel Style di `PropertyInspector.tsx` dirombak menjadi bagian **Fill** & **Border / Garis** terpisah dengan toggle cepat *Tanpa Fill* / *Tanpa Border*, input kode **HEX**, preset ketebalan (`1 / 1.5 / 2 / 3 / 4 px`), serta tombol segmented pola garis (`Solid / Dash / Dot`).
  - Mendukung styling **Multi-Selection** (ubah Fill & Border banyak shape serentak).
  - `ConnectorInspector.tsx` dilengkapi penanda `Garis Bebas (Line)`, input HEX, preset ketebalan cepat, pola garis segmented, dan slider Opacity.
- **Setting Warna Sekitar Kanvas & Kanvas:**
  - Menambahkan `theme.canvasSurroundColor` & `page.grid.color` opsional (100% valid terhadap skema `.ffd` v1.0.0).
  - Panel **Tampilan & Warna Kanvas** di Inspector (saat seleksi kosong) menyediakan pengaturan warna latar halaman, warna sekitar kanvas (pasteboard) + *Reset Auto*, dimensi halaman kustom (`px`), serta tipe/ukuran/warna/snap grid real-time di `renderGridLayer`.

### Phase 19 — Drag-and-Drop Reorder Field ERD & Paritas Ekspor ERD
- **Drag-and-Drop Reorder Kolom ERD:** `ErdEntityInspector` di `DomainInspector.tsx` kini memiliki drag handle (`GripVertical`) lintas OS berbasis pointer events dengan garis indikator drop posisi atas/bawah + tombol naik/turun yang terintegrasi dalam 1 langkah Undo/Redo.
- **Paritas Ekspor ERD (Canvas ↔ SVG ↔ PNG/JPG ↔ PDF ↔ Cetak):**
  - Menambahkan `src/engine/export/exportRouting.ts` (`computeExportRoutedWaypoints`) agar routing A* orthogonal yang sama persis dengan kanvas digunakan pada seluruh format ekspor.
  - `svgExporter.ts`: merender badge **PK** (`#FEF3C7`/`#B45309`) & **FK** (`#E0F2FE`/`#0369A1`), `<clipPath>` sesuai bentuk/radius, baseline vertikal presisi (`dominant-baseline="central"`), border ganda `erd-weak-entity`, dan urutan z-order label konektor & textbox yang identik dengan Canvas 2D.
  - `rasterPdfExporter.ts`: meng-upgrade Vector PDF agar merender tabel ERD (header tint, divider, judul rata tengah, badge PK/FK berwarna, tipe data rata kanan), tabel UML, bentuk SVG Path nyata, seluruh marker Crow's Foot & UML/Flowchart, garis putus-putus, serta knockout pill label.

### Phase 20 — Custom Shape Studio v3 (Multi-Element Composer)
- Memperluas `CustomShapeRecord` & skema `.ffd` v1.0.0 dengan `elements?: CustomShapeElement[]` (backward-compatible 100% dengan shape lama).
- `CustomShapeEditorModal.tsx` kini mendukung komposisi **multi-elemen aditif** (kombinasi persegi, lingkaran/oval, segitiga, diamond, bintang, panah, poligon, kurva bebas, dan **garis / line** dalam 1 custom shape) lengkap dengan daftar lapisan, urut naik/turun, duplikat, hapus elemen, drag posisi, edit titik/radius, dan gaya per elemen.
- `ShapePathIR.subLayers` ter-render konsisten di **Canvas 2D**, **Thumbnail Library**, **SVG**, **PNG/JPG**, **PDF**, dan **Cetak**.
