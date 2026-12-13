# Phase 13–16 Review — Desktop Installer Polish, Group Resize & Vector Print Engine

Laporan ini merangkum penyelesaian 4 temuan pengujian nyata pada aplikasi desktop **Nodo** (`.deb`) lintas **Phase 13 hingga Phase 16**.

---

## Ringkasan Perubahan

1. **Phase 13 — Save / Save As Project Title Sync & `.ffd` Integrity ([`fileSessionService.ts`](file:///home/andika-arbillah/Documents/Projects/diagramapp/src/engine/io/fileSessionService.ts), [`useDocumentStore.ts`](file:///home/andika-arbillah/Documents/Projects/diagramapp/src/core/store/useDocumentStore.ts), [`EditorShell.tsx`](file:///home/andika-arbillah/Documents/Projects/diagramapp/src/components/EditorShell.tsx), [`ExportDialog.tsx`](file:///home/andika-arbillah/Documents/Projects/diagramapp/src/components/ExportDialog.tsx)):**
   - Saat **Save pertama kali** dari dokumen default (`Untitled Diagram`) atau saat **Save As**, judul project di Title Bar, judul jendela OS (`document.title`), dan `document.json` di dalam arsip `.ffd` otomatis disinkronkan dengan nama file yang dipilih tanpa meninggalkan status *dirty*.
   - Ekspor `.ffd` melalui `ExportDialog` kini turut membundel seluruh aset gambar/SVG (`collectDocumentAssetBlobs(doc)`).

2. **Phase 14 — Group & Multi-Selection Proportional Resizing ([`geometry.ts`](file:///home/andika-arbillah/Documents/Projects/diagramapp/src/engine/geometry/geometry.ts), [`nodeCommands.ts`](file:///home/andika-arbillah/Documents/Projects/diagramapp/src/core/commands/nodeCommands.ts), [`multiLayerRenderer.ts`](file:///home/andika-arbillah/Documents/Projects/diagramapp/src/engine/renderer/multiLayerRenderer.ts), [`CanvasWorkspace.tsx`](file:///home/andika-arbillah/Documents/Projects/diagramapp/src/components/CanvasWorkspace.tsx)):**
   - Menambahkan 8 titik handle resize (`nw, n, ne, e, se, s, sw, w`) pada bounding box **Group** & **Multi-Selection** lengkap dengan hover cursor spesifik dan kunci rasio proporsional saat menahan **`Shift`**.
   - `createScaleNodesCommand` menskalakan seluruh shape serta waypoint/ujung bebas konektor internal secara proporsional dengan batas aman `MIN_SHAPE_SIZE` (`24 px`) dan 1-langkah Undo/Redo penuh.

3. **Phase 15 — Library Component Cursor, Drag & Hit-Area Feel ([`ShapeLibraryPanel.tsx`](file:///home/andika-arbillah/Documents/Projects/diagramapp/src/components/ShapeLibraryPanel.tsx), [`useEditorStore.ts`](file:///home/andika-arbillah/Documents/Projects/diagramapp/src/core/store/useEditorStore.ts), [`CanvasWorkspace.tsx`](file:///home/andika-arbillah/Documents/Projects/diagramapp/src/components/CanvasWorkspace.tsx)):**
   - Seluruh elemen dekoratif di dalam kartu Library (`<svg>` thumbnail, ikon `<Box>`, label `<span>`, badge scope) diberi `pointer-events-none select-none`, dan tombol overlay (`Star`, `Edit`, `Delete`) diberi `pointer-events-none group-hover:pointer-events-auto cursor-pointer` sehingga 100% permukaan kartu langsung merespons `cursor-grab` dan drag tanpa hambatan di WebKit2GTK (Linux) maupun browser.
   - Kartu **Container** kini juga mendukung *single-click to place* di kanvas seperti seluruh kartu shape lainnya.

4. **Phase 16 — Dedicated Vector Print Engine ([`printEngine.ts`](file:///home/andika-arbillah/Documents/Projects/diagramapp/src/engine/export/printEngine.ts), [`tokens.css`](file:///home/andika-arbillah/Documents/Projects/diagramapp/src/styles/tokens.css), [`ExportDialog.tsx`](file:///home/andika-arbillah/Documents/Projects/diagramapp/src/components/ExportDialog.tsx), [`EditorShell.tsx`](file:///home/andika-arbillah/Documents/Projects/diagramapp/src/components/EditorShell.tsx)):**
   - Tombol **Cetak** di dialog Ekspor dan pintasan **`Ctrl+P`** kini mencetak lewat portal SVG vektor khusus (`#nodo-print-root`) yang mengikuti orientasi `@page` (`portrait`/`landscape`) dan pilihan area (**Halaman Aktif**, **Seleksi**, atau **Semua Halaman**), 100% bersih dari Ruler, Minimap, Grid, dan distorsi zoom/pan.

## Status Verifikasi Gate 13–16
- [x] Unit test Phase 13–16 di [`tests/phase13/desktop-polish.test.ts`](file:///home/andika-arbillah/Documents/Projects/diagramapp/tests/phase13/desktop-polish.test.ts) lulus 100%.
- [x] `npm run typecheck && npm test && npm run build` lulus penuh lintas Phase 0–16 tanpa error maupun regresi.
