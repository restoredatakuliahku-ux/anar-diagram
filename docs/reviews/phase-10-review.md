# Phase 10 Review Gate — Custom Shape Studio v2, Dual Storage & Safe Delete

- **Tanggal Verifikasi:** 2026-12-13
- **Status Gate:** **PASSED (100% Terverifikasi)**
- **Kompatibilitas `.ffd` v1.0.0:** **100% Backward Compatible** (`customShapes` bersifat opsional di JSON Schema `.ffd` v1.0.0)

## 1. Deliverable Phase 10

1. **Geometri & Dual Storage Engine** — [`src/engine/shapes/customShapeStore.ts`](../../src/engine/shapes/customShapeStore.ts), [`src/core/model/types.ts`](../../src/core/model/types.ts), [`docs/schemas/ffd-document-v1.schema.json`](../../docs/schemas/ffd-document-v1.schema.json)
   - Vertex ternormalisasi (`[-0.5, 0.5]`) dengan dukungan sudut tajam maupun kurva halus (`smooth: true` via kurva kuadratik `Q`), penskalaan responsif saat di-resize di kanvas (`buildCustomShapeOutline` & `scaleCenteredSvgPath`), penyederhanaan freehand Ramer–Douglas–Peucker (`simplifyFreehandPoints`), `flipVertices`, dan `normalizeVerticesToBounds`.
   - **Penyimpanan Dual Scope:**
     - **Project Ini Saja (`scope: 'project'`):** tersimpan di `doc.customShapes` (dibundel otomatis dalam `.ffd` & reversibel 1 langkah via `createUpsertProjectCustomShapeCommand` / `createDeleteProjectCustomShapeCommand`).
     - **Aplikasi Global (`scope: 'app'`):** tersimpan persisten di penyimpanan aplikasi (`flowforge_global_custom_shapes_v1`).
     - **Keduanya (`both`):** tersimpan di project sekaligus global aplikasi.
2. **Registry Unregister, Sync & Safe Delete Fallback** — [`src/engine/shapes/shapeRegistry.ts`](../../src/engine/shapes/shapeRegistry.ts), [`src/engine/renderer/multiLayerRenderer.ts`](../../src/engine/renderer/multiLayerRenderer.ts)
   - `unregisterCustomShape` (tidak pernah menghapus shape bawaan), `syncCustomShapesToRegistry`, serta `getShapeRegistryRevision` untuk menginvalidasi cache `Path2D` otomatis saat custom shape diedit.
   - Setiap instance shape kustom menyimpan `node.data.customShapeFallback`, sehingga menghapus definisi shape dari Library **tidak merusak** shape yang sudah terpasang di kanvas.
3. **Custom Shape Studio v2 (Kanvas Menggambar Interaktif)** — [`src/components/CustomShapeEditorModal.tsx`](../../src/components/CustomShapeEditorModal.tsx)
   - 4 tool visual di atas grid kanvas: **Edit Titik** (drag titik, klik titik tengah garis untuk tambah sudut, toggle Sudut Tajam / Lengkung Smooth, klik kanan hapus titik), **Pen Poligon** (gambar sudut bebas dari kanvas kosong), **Gambar Bebas / Freehand** (tahan mouse & gambar organik, otomatis dihaluskan), dan **Port Koneksi** (tambah/hapus port dengan inferensi arah `N/E/S/W`).
   - Dilengkapi Undo/Redo internal kanvas, Snap Grid, Flip H/V, Auto-Fit, Tutup/Buka Bentuk, 10 bentuk dasar editable + Kanvas Kosong + Impor `.svg`, serta Mode Lanjut SVG Path `d` yang terlipat rapi.
4. **Manajemen Shape Kustom di Library** — [`src/components/ShapeLibraryPanel.tsx`](../../src/components/ShapeLibraryPanel.tsx), [`src/components/EditorShell.tsx`](../../src/components/EditorShell.tsx)
   - Bagian khusus **Shape Kustom** di Library Panel dengan badge scope (`Project` / `App` / `Proj+App`), tombol **Edit**, dan tombol **Hapus** langsung dari kartu shape.

## 2. Hasil Verifikasi Gate 10

| Pemeriksaan | Hasil |
| :--- | :--- |
| `npm run typecheck` (`tsc --noEmit`) | **PASS (0 error)** |
| `npm test` (`vitest run`) | **PASS — 26/26 file, 85/85 test lolos** (termasuk 3 test baru di [`tests/phase10/custom-shape-studio.test.ts`](../../tests/phase10/custom-shape-studio.test.ts)) |
| `npm run build` (`vite build`) | **PASS — 0 warning** (`CustomShapeEditorModal` *lazy* **5.73 kB gzip**, `index.js` **72.76 kB gzip**) |
