# ADR-0002: Custom Canvas 2D Multi-Layer Renderer & Shared Geometry IR

- **Status:** Accepted
- **Tanggal:** 2026-12-13
- **Konteks:** FlowForge menargetkan 60 FPS pada 2.000 shape + 3.000 konektor sekaligus menyediakan ekspor vektor (SVG, PDF) dan raster (PNG/JPG) yang identik secara visual dengan tampilan editor.

## Keputusan
1. **Renderer Interaktif:** Menggunakan **Custom Canvas 2D** dengan arsitektur **3-layer canvas** (Background/Grid/Page Bounds, Static Content dengan viewport culling + spatial index, dan Active Interaction/Selection/Guides overlay).
2. **Shared Geometry & Text-Layout IR:** Setiap shape, konektor, panah, line jump, dan baris teks hasil wrapping dikompilasi ke **Intermediate Representation (IR)** deterministik (`RenderPrimitive[]`) yang dikonsumsi bersama oleh **Canvas 2D Renderer** maupun **SVG/PDF Exporter**.

## Alasan
- Menghindari *visual drift* antara tampilan kanvas dan hasil ekspor SVG/PDF.
- Memisahkan layer statis dan layer interaksi menghindari redraw 2.000 shape saat pengguna hanya menggeser hover, marquee, atau smart guides.
- Tetap membuka jalur upgrade ke PixiJS/WebGL di masa depan jika dibutuhkan untuk >10.000 shape karena Scene Graph & IR terpisah dari backend renderer.

## Konsekuensi
- Pengukuran lebar teks (*text metrics*) harus menggunakan font bundel (Inter, JetBrains Mono, Roboto, Poppins, Caveat) yang konsisten di Canvas dan SVG/PDF.
- Seluruh koordinat render harus mendukung `devicePixelRatio` (HiDPI) dan pixel-snapping untuk garis 1 px.
