# ADR-0003: Two-Tier Connector Routing di Web Worker

- **Status:** Accepted
- **Tanggal:** 2026-12-13
- **Konteks:** Routing konektor orthogonal yang menghindari shape (*obstacle avoidance*) pada 3.000 konektor dapat memblokir main thread dan menurunkan frame rate jauh di bawah 60 FPS jika dijalankan sinkron di setiap frame drag.

## Keputusan
Menerapkan strategi **Two-Tier Routing** berbasis **Web Worker**:
1. **Tier 1 — Fast Preview (Main Thread, < 2 ms):** Saat pengguna sedang menyeret (*dragging*) shape, konektor yang terdampak menggunakan rute cepat (straight / simple orthogonal elbow) agar interaksi tetap mulus 60 FPS.
2. **Tier 2 — Full Obstacle-Avoiding Routing (Web Worker, async):** Saat drag selesai atau melewati jendela debounce, obstacle graph dikirim ke Web Worker (menggunakan A* orthogonal grid router pada Phase 0–2 dengan antarmuka pluggable untuk `libavoid` WASM).
3. **Kontrol Konkurensi:** Setiap permintaan routing membawa `revision: number` monotonik; hasil dari worker dengan `revision` lebih lama dari state saat ini langsung dibuang (*discarded*).

## Alasan
- Menjamin target 60 FPS pada 2.000 shape + 3.000 konektor.
- Menghilangkan *race condition* ketika pengguna melakukan drag cepat atau undo/redo beruntun.
- Antarmuka `ConnectorRouter` yang abstrak memungkinkan perpindahan mulus antara implementasi A* TypeScript (zero native/WASM overhead) dan `libavoid` WASM untuk graf sangat padat.
