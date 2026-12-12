# ADR-0004: Model Data Inti, Format `.ffd`, Basic Container & Command Pattern

- **Status:** Accepted
- **Tanggal:** 2026-12-13
- **Konteks:** Analisa PRD menemukan celah pada model data Bagian 3.3 (belum mencakup `parentId` container, konektor `floating`/`free-end`, `schemaVersion`, `altText`, dan `assetManifest`) serta ketegangan prioritas Container antara MoSCoW dan diagram MVP (UML Sequence Fragment, Package, System Boundary, Network Subnet).

## Keputusan
1. **Format `.ffd` v1:** Arsip ZIP standar berisi `document.json` (divalidasi terhadap JSON Schema `ffd-document-v1.schema.json`) dan folder `assets/<sha256>.<ext>` (*content-addressed*).
2. **Ekstensi Model Data:**
   - Menambahkan `schemaVersion: "1.0.0"` pada root `Document` dan `assets: Record<string, AssetEntry>`.
   - Menambahkan `parentId?: string | null` pada `BaseNode` untuk mendukung **Basic Container** sejak Phase 3 (MVP), sementara **Full Swimlane** tetap di Phase 7 (v1.1).
   - Memperluas endpoint konektor menjadi discriminated union: `port` (menempel port tertentu), `floating` (menempel tepi terdekat shape), atau `free` (titik koordinat bebas di kanvas).
   - Menambahkan `altText?: string` pada `Document`, `Page`, dan `Node` untuk aksesibilitas WCAG & ekspor SVG/PDF.
3. **Command Pattern + Immer Patches:** Semua mutasi dokumen wajib melewati `CommandDispatcher` menggunakan `immer` (`produceWithPatches`) dengan dukungan *transaction coalescing* (1 aksi drag = 1 entri undo) dan kapasitas default 200 langkah.
4. **Autosave & Atomic Write:** Penyimpanan `.ffd` menggunakan pola write-temp → fsync → rename. Autosave setiap 30 detik disimpan ke SQLite (`rusqlite`, WAL mode) untuk pemulihan crash.
