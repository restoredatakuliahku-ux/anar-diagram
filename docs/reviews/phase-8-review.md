# Phase 8 Review Gate — Fix Connector Labeling & Inline Text Reliability

- **Tanggal Verifikasi:** 2026-12-13
- **Status Gate:** **PASSED (100% Terverifikasi)**

## 1. Perbaikan yang Diimplementasikan

1. **Center-Label Helper & Preservasi Multiplisitas** — [`src/core/commands/connectorCommands.ts`](../../src/core/commands/connectorCommands.ts), [`src/components/ConnectorInspector.tsx`](../../src/components/ConnectorInspector.tsx)
   - Menambahkan `getConnectorCenterLabel` dan `upsertConnectorCenterLabel` sehingga edit/hapus label tengah konektor selalu mempertahankan label multiplisitas ujung (`t <= 0.25` dan `t >= 0.75`) serta posisi rasio `t` sebelumnya.
   - Menambahkan handler `Enter` (blur rapi) dan rentang slider tengah `26%–74%` pada `ConnectorInspector`.
2. **Perbaikan Lifecycle Inline Editor (`Enter` / `Escape` / `onBlur`)** — [`src/components/CanvasWorkspace.tsx`](../../src/components/CanvasWorkspace.tsx)
   - Menambahkan `inlineClosedRef` guard sehingga `Enter` tidak pernah *double-commit* dengan `onBlur`, dan `Escape` membatalkan edit tanpa menyimpan.
   - Menambahkan `e.preventDefault()`, `e.stopPropagation()`, pengecekan `isComposing`, `select-text`, serta pengiriman nilai langsung `e.currentTarget.value` ke `commitInlineText`.
   - Sinkronisasi `inlineDraftText` lewat `useEffect` saat `editingNodeId` dibuka dari mana pun (double-click, klik kanan, maupun shortcut `Enter`/`F2`).
3. **Pemisahan Double-Click Label dari Midpoint Waypoint Insertion & Drag Label** — [`src/components/CanvasWorkspace.tsx`](../../src/components/CanvasWorkspace.tsx), [`src/engine/connectors/connectorGeometry.ts`](../../src/engine/connectors/connectorGeometry.ts)
   - Menunda penyisipan waypoint midpoint (`pending-midpoint`) hingga pointer benar-benar digeser `>= 4px` sehingga double-click di tengah konektor tidak lagi memicu tambah/hapus waypoint palsu.
   - Menambahkan `getClosestRatioOnPolyline` dan drag langsung pill label konektor untuk menggeser posisi `t`, serta hit-test langsung pada pill label saat klik/double-click.
4. **Rendering Pill Label di Atas Layer 3** — [`src/engine/renderer/multiLayerRenderer.ts`](../../src/engine/renderer/multiLayerRenderer.ts)
   - Pill label konektor digambar sebagai rounded badge rapi (`drawConnectorLabelPill`), disembunyikan saat `editingNodeId === conn.id`, dan dirender ulang **di atas** garis seleksi biru Layer 3 (`renderOverlayLayer`) sambil menyembunyikan titik midpoint yang bertabrakan dengan pill.
5. **Shortcut Keyboard `Enter` / `F2`** — [`src/components/EditorShell.tsx`](../../src/components/EditorShell.tsx)
   - Menekan `Enter` atau `F2` saat 1 konektor atau 1 shape tidak terkunci terpilih langsung membuka inline editor.

## 2. Hasil Verifikasi Gate 8

| Pemeriksaan | Hasil |
| :--- | :--- |
| `npm run typecheck` (`tsc --noEmit`) | **PASS (0 error)** |
| `npm test` (`vitest run`) | **PASS — 24/24 file, 78/78 test lolos** (termasuk 4 test baru di [`tests/phase8/connector-labeling.test.ts`](../../tests/phase8/connector-labeling.test.ts)) |
| `npm run build` (`vite build`) | **PASS — 0 warning** (`index.js` 64.46 kB gzip) |
