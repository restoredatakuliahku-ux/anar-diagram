# PRD: FlowForge – Aplikasi Desktop Diagram

*Versi 1.0 · 12 Desember 2026 · Nama kerja: FlowForge (bisa diganti)*

## 1. Ringkasan Produk

FlowForge adalah aplikasi desktop (Windows, macOS, Linux) untuk membuat diagram profesional seperti Microsoft Visio: flowchart, UML, ERD, diagram jaringan, arsitektur cloud, BPMN, org chart, dan denah sederhana. Pengguna menyeret shape dari library ke kanvas, menghubungkan antar shape dengan konektor cerdas yang tetap menempel saat shape dipindah, lalu mengekspor hasilnya.

**Visi:** Visio yang ringan, cepat, modern, bisa offline, dan harganya terjangkau.

**Target pengguna**

- Software engineer / arsitek sistem (arsitektur, ERD, sequence diagram)
- Business analyst (flowchart, BPMN, proses bisnis)
- Network engineer (topologi jaringan)
- Mahasiswa dan guru (diagram tugas dan materi)
- Tim manajemen (org chart, roadmap)

**Tujuan utama**

1. Membuat diagram 50 shape dalam kurang dari 5 menit bagi pengguna baru.
2. Kanvas tetap 60 FPS dengan 2.000 shape.
3. Bekerja 100% offline, file disimpan lokal.
4. Ekspor ke SVG, PNG, PDF, dan impor/ekspor format lain secara bertahap.

**Non-goal (v1):** kolaborasi real-time, versi web, simulasi proses, integrasi data live (masuk roadmap).

## 2. Masalah yang Diselesaikan

| Masalah | Solusi FlowForge |
| --- | --- |
| Visio mahal dan hanya Windows | Lintas platform, lisensi terjangkau/freemium |
| draw.io berbasis web, berat untuk diagram besar | Desktop native-like, rendering kanvas cepat |
| Konektor sering berantakan | Routing otomatis (orthogonal, curved, straight) dengan penghindaran shape |
| Library shape terbatas | Library bawaan banyak + import SVG + buat shape sendiri |

## 3. Tech Stack yang Direkomendasikan

### 3.1 Pilihan utama

| Layer | Teknologi | Alasan |
| --- | --- | --- |
| Shell desktop | **Tauri 2** (Rust) | Installer kecil (\~10 MB), RAM hemat, akses file sistem aman. Alternatif: Electron jika tim hanya menguasai JS |
| UI framework | **React 18 + TypeScript** | Ekosistem besar, mudah mencari developer |
| Build tool | **Vite** | Dev server cepat |
| State management | **Zustand + Immer** | Ringan; Immer memberi patch untuk undo/redo |
| Rendering kanvas | **Canvas 2D custom (scene graph sendiri)**, opsi PixiJS/WebGL untuk diagram sangat besar | Kontrol penuh, performa tinggi. SVG dipakai untuk ekspor |
| Styling UI | **Tailwind CSS + Radix UI** (komponen aksesibel) + shadcn/ui | Cepat dan konsisten |
| Routing konektor | **libavoid (WASM)** atau implementasi A\* orthogonal sendiri | Konektor menghindari shape |
| Auto layout | **ELK.js** (elkjs) | Layout hierarkis, tree, layered |
| Geometri | **Paper.js / flatten-js** atau util sendiri | Intersection, hit testing, boolean ops |
| Teks | Canvas text + editor overlay (contenteditable) | Edit teks di dalam shape |
| Ekspor PDF | **pdf-lib / jsPDF** + SVG serializer | PDF vektor |
| Penyimpanan lokal | **SQLite (rusqlite via Tauri)** untuk autosave, recent files, template | Andal dan cepat |
| Format file | `.ffd` = ZIP berisi `document.json` + aset (gambar, ikon) | Mudah diversi dan di-diff |
| Pengujian | Vitest, Playwright (E2E), cargo test | Unit + E2E |
| CI/CD | GitHub Actions + Tauri bundler (MSI, DMG, AppImage/deb) + auto-update | Rilis lintas OS |
| Fase lanjut (kolaborasi) | **Yjs (CRDT)** + WebSocket | Real-time editing |

### 3.2 Arsitektur tingkat tinggi

```
┌──────────────────────── Tauri Shell (Rust) ────────────────────────┐
│  File I/O · Autosave (SQLite) · Update · Print · Native menu       │
└───────────────▲───────────────────────────────────────▲────────────┘
                │ IPC (invoke)                          │
┌───────────────┴──────────── Frontend (React/TS) ──────┴────────────┐
│  UI Layer: Toolbar · Panels · Inspector · Dialogs                  │
│  State: Document Store (Zustand+Immer) · History (undo/redo)       │
│  Engine: Scene Graph · Hit Test · Snap · Router · Layout           │
│  Renderer: Canvas 2D / WebGL · SVG Exporter                        │
└────────────────────────────────────────────────────────────────────┘
```

### 3.3 Model data inti

```ts
Document { id, title, pages: Page[], styles, libraries, meta }
Page     { id, name, size, grid, layers: Layer[] }
Layer    { id, name, visible, locked, nodes: Node[] }
Node     = Shape | Connector | Group | Container
Shape    { id, type, x, y, w, h, rotation, style, text, ports: Port[], data }
Port     { id, position(0..1,0..1), direction, maxConnections }
Connector{ id, from:{shapeId,portId}, to:{shapeId,portId}, routing, waypoints[],
           style, labels[], arrowStart, arrowEnd }
```

Semua operasi memakai **Command pattern** (add, move, resize, style, connect, delete) sehingga undo/redo konsisten.

## 4. Perancangan Fitur Detail

### 4.1 Prioritas (MoSCoW)

| Prioritas | Fitur |
| --- | --- |
| **Must (MVP)** | Kanvas zoom/pan, library shape, drag-drop, resize/rotate, konektor menempel ke port, teks dalam shape, styling, grouping, layer, undo/redo, snap & guide, save/open, ekspor PNG/SVG/PDF, autosave |
| **Should** | Multi-page, container/swimlane, auto layout, template, import gambar/SVG, shortcut lengkap, dark mode, command palette |
| **Could** | Import Visio (.vsdx), Mermaid/PlantUML ke diagram, custom shape editor, data linking (CSV) |
| **Won't (v1)** | Kolaborasi real-time, versi web, plugin marketplace |

### 4.2 Fitur Kanvas

- **Zoom & pan:** scroll wheel = zoom ke kursor, Space+drag atau tombol tengah mouse = pan, pinch di trackpad. Rentang 10%–800%. Tombol *Fit to page*, *Fit selection*, *100%*.
- **Grid:** dot grid / line grid, ukuran bisa diatur (10, 20 px), toggle snap to grid.
- **Ruler & guides:** penggaris horizontal/vertikal, tarik guide dari ruler.
- **Smart guides:** garis bantu saat shape sejajar atau berjarak sama dengan shape lain (magenta line), plus indikator jarak.
- **Minimap:** panel kecil untuk navigasi diagram besar.
- **Infinite canvas** dengan opsi batas halaman (A4, A3, Letter, custom) untuk cetak.

### 4.3 Shape dan Library

- **Panel library** (kiri) dengan pencarian, kategori yang bisa dilipat, dan favorit.
- **Kategori bawaan:**
  - Umum: persegi, rounded, elips, diamond, segitiga, heksagon, bintang, panah, callout, teks
  - Flowchart: process, decision, terminator, data, document, database, manual input, delay, subprocess
  - UML: class, interface, actor, use case, lifeline, activation, package, note, component, node
  - ERD: entity, weak entity, attribute, relationship, notasi crow's foot
  - Jaringan: router, switch, firewall, server, PC, laptop, cloud, access point, printer
  - Cloud/arsitektur: ikon AWS, Azure, GCP, Kubernetes, Docker (SVG)
  - BPMN: event, task, gateway, pool/lane, data object
  - Org chart: kotak orang, grup, garis hierarki
  - Denah: dinding, pintu, jendela, furnitur dasar
- **Aksi:** drag-drop, klik lalu klik kanvas, double-click untuk menaruh di tengah viewport.
- **Custom shape:** import SVG sebagai shape, tentukan port, simpan ke library pribadi.
- **Shape punya properti:** posisi, ukuran, rotasi, flip, aspect lock, corner radius, kunci posisi, tooltip, link/hyperlink, metadata (key-value).

### 4.3.1 Jenis Diagram yang Didukung

FlowForge mendukung 16 keluarga diagram. Setiap keluarga punya library shape, aturan konektor, dan template sendiri, dengan UML sebagai prioritas utama di samping flowchart.

| Keluarga diagram | Jenis / contoh | Shape & konektor khusus | Fase |
| --- | --- | --- | --- |
| **UML – Class** | Class, interface, abstract class, enum, package, note | Kotak 3 kompartemen (nama, atribut, metode), visibilitas + - # \~, stereotype «interface»; relasi: asosiasi, agregasi, komposisi, pewarisan, realisasi, dependensi, multiplisitas (1, 0..*, 1..*) di ujung garis | MVP |
| **UML – Sequence** | Lifeline, actor, activation bar, message sync/async/return, self-message | Lifeline vertikal dengan garis putus-putus; pesan otomatis menempel ke lifeline dan menggeser urutan saat dipindah; fragment alt, opt, loop, par | MVP |
| **UML – Use Case** | Actor, use case, system boundary | Elips, actor stick-figure; relasi include, extend, generalisasi | MVP |
| **UML – Activity** | Initial/final node, action, decision, merge, fork/join, swimlane | Bar fork/join, partisi swimlane | v1.x |
| **UML – State Machine** | State, composite state, transition, history | Transisi dengan label event \[guard\] / action | v1.x |
| **UML – Component, Deployment, Object, Package** | Component, interface lollipop/socket, node, artifact, object instance | Port dan konektor interface | v1.x |
| **Flowchart** | Start/end, process, decision, I/O, subprocess, database, document | Konektor orthogonal, label Ya/Tidak | MVP |
| **ERD** | Entity, weak entity, atribut, relationship; notasi Chen dan Crow's Foot | Tabel entity dengan baris kolom (PK, FK, tipe data); ujung konektor one/many/optional | MVP |
| **BPMN 2.0** | Event, task, gateway, pool/lane, sub-process, data object | Sequence flow, message flow, association | v1.x |
| **Data Flow Diagram (DFD)** | Process, data store, external entity, data flow | Notasi Yourdon/DeMarco dan Gane-Sarson | v1.x |
| **Jaringan** | Router, switch, firewall, server, load balancer, cloud | Konektor dengan label interface/bandwidth, grouping subnet/VLAN | MVP |
| **Arsitektur Cloud** | AWS, Azure, GCP, Kubernetes, Docker | Ikon SVG, container VPC/region/subnet, konektor berlabel protokol | v1.x |
| **C4 Model & Arsitektur Software** | Context, container, component, microservice, API gateway, message queue | Shape bertingkat dengan nama, teknologi, deskripsi | v1.x |
| **Org Chart & Mind Map** | Kotak orang, departemen, node pusat, cabang | Auto layout tree/radial, tombol tambah anak/saudara | v1.x |
| **Wireframe / UI Mockup** | Button, input, dropdown, card, navbar, device frame (web, mobile) | Komponen UI siap pakai, grid layout | Could |
| **Lainnya** | Timeline/Gantt sederhana, Kanban, Venn, SWOT, denah ruangan, rangkaian listrik dasar | Library khusus per jenis | Could |

**Fitur khusus UML**

- **Edit inline class:** klik baris atribut/metode untuk mengedit; Enter menambah baris baru, tombol panah mengatur urutan, ikon mata menyembunyikan kompartemen.
- **Autocomplete tipe data** (string, int, List\<T>, dll.) dan format `+ nama: Tipe` yang diparsing otomatis.
- **Sequence diagram cerdas:** pesan otomatis terurut berdasarkan posisi vertikal, lifeline memanjang otomatis, activation bar mengikuti pesan.
- **Text-to-diagram:** tempel kode Mermaid atau PlantUML dan hasilnya dibuat sebagai diagram yang bisa diedit di kanvas (Could, v1.x).
- **Validasi sintaks UML:** peringatan jika relasi tidak valid, misalnya pewarisan antar jenis berbeda.
- **Ekspor kode (Could):** dari class diagram ke kerangka kelas TypeScript, Java, atau SQL DDL untuk ERD.

**Mode diagram:** saat pengguna memilih template atau jenis diagram saat membuat dokumen, library kiri, preset konektor, dan aturan snap menyesuaikan otomatis, tetapi semua shape tetap bisa dicampur dalam satu halaman.

### 4.4 Konektor (fitur inti)

1. **Cara membuat:** hover shape → titik koneksi (port) muncul → drag dari port ke shape/port lain. Atau pilih tool *Connector* lalu klik dua shape. Atau tarik dari panah biru di tepi shape (quick-create: otomatis membuat shape baru di ujung).
2. **Port:** tiap shape punya port default (atas, bawah, kiri, kanan, + sudut). Shape custom bisa punya banyak port. Konektor bisa menempel ke port tertentu atau ke "tepi shape terdekat" (floating).
3. **Menempel dinamis:** saat shape digeser/di-resize/diputar, konektor ikut dan routing dihitung ulang.
4. **Tipe routing:**
   - Straight (lurus)
   - Orthogonal / elbow (siku, menghindari shape lain)
   - Curved (bezier)
   - Free (waypoint manual)
5. **Edit waypoint:** drag segmen untuk menggeser, drag titik tengah untuk menambah belokan, double-click titik untuk menghapus.
6. **Ujung konektor:** panah (none, arrow, open, diamond, circle, crow's foot one/many, UML inheritance/aggregation/composition), ukuran bisa diatur.
7. **Label konektor:** teks di tengah/awal/akhir, posisi bisa digeser sepanjang garis, background putih opsional.
8. **Gaya garis:** solid, dashed, dotted, ketebalan, warna, efek *jump/bridge* saat garis bersilangan.
9. **Sambungan banyak:** satu port boleh banyak konektor; aturan `maxConnections` opsional.
10. **Reconnect:** drag ujung konektor ke shape lain; jika dilepas di kanvas kosong, ujung jadi "free end" atau memunculkan menu buat shape baru.
11. **Validasi (opsional):** peringatan jika konektor tidak terhubung (dangling) atau aturan tipe diagram dilanggar.

### 4.5 Seleksi dan Manipulasi

- Klik, Shift+klik, marquee (kotak seleksi), Ctrl/Cmd+A, seleksi per layer/tipe.
- Handle resize 8 arah, handle rotasi, handle corner radius.
- Pindah dengan mouse atau panah keyboard (Shift = 10 px).
- **Align & distribute:** kiri, tengah, kanan, atas, tengah vertikal, bawah, distribusi horizontal/vertikal, *same size*.
- **Arrange:** bring to front/back, forward/backward.
- **Group/Ungroup**, **Lock**, **Hide**.
- **Copy, Cut, Paste, Duplicate (Ctrl+D)**, paste di tempat, paste style.
- **Format Painter** untuk menyalin gaya.
- **Undo/Redo** tak terbatas (batas default 200 langkah, bisa diatur).

### 4.6 Teks

- Double-click shape untuk edit teks; teks otomatis wrap dan bisa auto-resize shape.
- Font family, ukuran, bold/italic/underline/strike, warna, alignment (H & V), line height, bullet list sederhana.
- Text box bebas (tanpa shape).
- Rotasi teks mengikuti shape atau tetap horizontal.

### 4.7 Styling

- **Fill:** none, solid, gradient (linear/radial), gambar.
- **Stroke:** warna, tebal, pola garis, cap/join.
- **Efek:** shadow, opacity, glass/blur ringan.
- **Style preset:** koleksi gaya (Sketch, Clean, Blueprint, Pastel, Monochrome) satu klik untuk semua shape.
- **Tema dokumen:** ubah palet warna seluruh diagram sekaligus.
- **Mode sketsa (hand-drawn)** opsional via rough.js.

### 4.8 Container, Swimlane, dan Layout

- Container/frame: shape yang bisa menampung shape lain; memindahkan container memindahkan isi.
- Swimlane horizontal/vertikal, tambah/hapus lane, resize otomatis.
- **Auto layout (ELK):** Hierarchical (atas-bawah/kiri-kanan), Tree, Radial, Organic, Grid. Bisa diterapkan ke seleksi atau seluruh halaman.
- **Auto-tidy konektor:** rapikan routing semua konektor.

### 4.9 Halaman dan Layer

- Multi-page dengan tab di bawah; rename, duplikat, reorder, hapus.
- Layer per halaman: tampil/sembunyi, kunci, warna label, drag untuk urutan.
- **Page link:** shape bisa mengarah ke halaman lain (drill-down).

### 4.10 Panel Properti (Inspector)

Konteks mengikuti seleksi, tiga tab: **Style · Text · Arrange**

- Style: fill, stroke, shadow, opacity, corner radius.
- Text: font, ukuran, alignment, padding.
- Arrange: X, Y, W, H, rotasi, lock aspect, layer, align, ukuran koneksi.
- Untuk konektor: routing, jenis garis, arrow start/end, jump style.
- Tab **Data:** metadata key-value dan hyperlink.

### 4.11 File, Impor, dan Ekspor

| Fungsi | Format |
| --- | --- |
| Simpan/buka native | `.ffd` |
| Ekspor gambar | PNG (skala 1x/2x/4x, transparan), JPG |
| Ekspor vektor | SVG, PDF (satu halaman / semua halaman) |
| Ekspor kode | JSON |
| Impor | SVG, PNG/JPG, Mermaid/PlantUML (Should/Could), `.vsdx` (Could), draw.io `.drawio` (Could) |
| Cetak | Print dialog native, pengaturan skala, tile ke banyak halaman |

- **Autosave** tiap 30 detik ke SQLite + pemulihan crash.
- **Version snapshot** lokal (riwayat versi sederhana).
- **Recent files** dan *Pinned* di layar awal.

### 4.12 Template dan Starter

- Layar awal: *New blank*, *From template*, *Open*, *Recent*.
- Template: Flowchart dasar, Swimlane proses bisnis, ERD, Class diagram, Sequence diagram, Network topology, AWS architecture, Org chart, Mind map, Kanban.

### 4.13 Produktivitas

- **Command palette** (Ctrl/Cmd+K): cari aksi, shape, atau halaman.
- **Quick-create:** ketik teks lalu Tab untuk membuat shape berikutnya yang terhubung otomatis.
- **Shortcut:** lihat tabel di bawah.
- **Find & replace** teks di seluruh halaman.

| Aksi | Windows/Linux | macOS |
| --- | --- | --- |
| Undo / Redo | Ctrl+Z / Ctrl+Y | ⌘Z / ⇧⌘Z |
| Duplikat | Ctrl+D | ⌘D |
| Group / Ungroup | Ctrl+G / Ctrl+Shift+G | ⌘G / ⇧⌘G |
| Zoom in / out | Ctrl + / Ctrl - | ⌘ + / ⌘ - |
| Fit to page | Ctrl+0 | ⌘0 |
| Command palette | Ctrl+K | ⌘K |
| Pan sementara | Space + drag | Space + drag |
| Tool konektor | C | C |
| Tool pilih | V | V |
| Tool teks | T | T |
| Hapus | Delete | Delete |

### 4.14 Aksesibilitas

- Navigasi keyboard penuh untuk panel dan menu.
- Kontras warna minimal WCAG AA pada UI.
- Alt text untuk shape dan diagram (terbawa saat ekspor SVG/PDF).
- Ukuran UI bisa diperbesar (100%–150%).

## 5. Perancangan Layout UI

### 5.1 Layout utama (wireframe)

```
┌──────────────────────────────────────────────────────────────────────────┐
│ ☰ File Edit View Insert Arrange Help │ Judul.ffd ● │ ⌘K Cari │ ☼ │ ⤓ │ ← Title/Menu bar (40px)
├──────────────────────────────────────────────────────────────────────────┤
│ ↖ ▢ ◯ ⟶ T ✎ │ Font ▾ 14 ▾ B I U │ Fill ■ Line ▭ │ Align ▾ │ 100% ▾ │ ← Toolbar (44px)
├───────────┬───────────────────────────────────────────┬──────────────────┤
│ LIBRARY   │ ┌ruler────────────────────────────────┐   │ INSPECTOR        │
│ 🔍 Cari   │ │                                     │   │ [Style|Text|Arr] │
│ ▾ Umum    │ │          ┌────────┐                 │   │ Fill   ■ #4F46E5 │
│  ▢ ◯ ◇ ▭  │ │          │ Start  │                 │   │ Line   ▭ 2px     │
│ ▾ Flowchrt│ │          └───┬────┘                 │   │ Radius ──●─ 8    │
│  ▭ ◇ ⬭ ⬡  │ │              ▼                      │   │ Shadow ☐         │
│ ▾ UML     │ │          ◇ Valid? ──Ya──► ▭ Proses  │   │ Position X Y     │
│ ▾ Jaringan│ │              │Tidak                 │   │ Size W H  🔒     │
│ ▾ Cloud   │ │              ▼                      │   │ Rotate 0°        │
│ + Library │ │          ┌────────┐       ┌minimap┐ │   │ Connector ▾      │
│           │ │          │  End   │       │ ▫▫▫   │ │   │ Layers ▾         │
│ (240px)   │ └─────────────────────────────┴───────┘   │ (280px)          │
├───────────┴───────────────────────────────────────────┴──────────────────┤
│ Halaman 1 │ Halaman 2 │ + │        Zoom ─────●── 100%   Grid ⊞ Snap ⌗ │ ← Status bar (32px)
└──────────────────────────────────────────────────────────────────────────┘
```

### 5.2 Penjelasan area

| Area | Isi | Perilaku |
| --- | --- | --- |
| **Title/Menu bar** | Menu, nama file, indikator simpan (● belum tersimpan), command palette, toggle tema, ekspor cepat | Menu native di macOS |
| **Toolbar** | Tool (pilih, shape, konektor, teks, pena), format cepat, align, zoom | Kontekstual: opsi berubah sesuai seleksi |
| **Library panel (kiri)** | Pencarian, kategori shape, tab *Library / Layers / Pages* | Bisa dilipat (Ctrl+\\), lebar bisa digeser |
| **Kanvas (tengah)** | Ruler, grid, shape, konektor, minimap, zoom | Area utama; context menu klik kanan |
| **Inspector (kanan)** | Properti objek terpilih, tab Style/Text/Arrange/Data | Kosong = properti halaman (ukuran, grid, background) |
| **Status bar** | Tab halaman, zoom slider, toggle grid/snap, info seleksi (jumlah, ukuran) | Tab halaman bisa drag untuk reorder |

### 5.3 Floating UI di kanvas

- **Mini toolbar** melayang di atas seleksi: warna, bold, align, delete, tambah konektor.
- **Port & quick-create arrows** muncul saat hover shape (4 panah biru kecil di tepi).
- **Context menu** klik kanan: Cut/Copy/Paste, Duplicate, Group, Lock, Bring to front, Edit text, Edit data, Link.
- **Toast** notifikasi kecil di bawah (Tersimpan, Ekspor selesai).

### 5.4 Layar tambahan

1. **Welcome screen:** kartu *Blank*, *Template* (grid thumbnail), *Recent files*, tombol *Open*.
2. **Dialog ekspor:** pilih format, area (halaman/seleksi/semua), skala, background, preview.
3. **Pengaturan:** tema, bahasa (Indonesia/English), grid default, autosave, shortcut, library.
4. **Shape editor (Could):** kanvas kecil untuk menggambar shape custom + penempatan port.
5. **Manajer template/library.**

### 5.5 Responsif jendela

- Lebar < 1100 px: inspector menjadi drawer yang bisa dibuka/tutup.
- Lebar < 800 px: library juga menjadi drawer; toolbar menyusut ke ikon.
- Mendukung multi-monitor dan HiDPI (devicePixelRatio).

## 6. Design Style (Visual Language)

**Karakter:** bersih, modern, fokus pada kanvas, kontras lembut, mirip Figma/Linear. UI "menepi" supaya diagram jadi pusat perhatian.

### 6.1 Warna

| Token | Light | Dark | Penggunaan |
| --- | --- | --- | --- |
| `--bg-app` | #F7F8FA | #14161A | Latar aplikasi |
| `--bg-panel` | #FFFFFF | #1C1F24 | Panel kiri/kanan, toolbar |
| `--bg-canvas` | #EEF0F4 | #101216 | Area di luar halaman |
| `--page` | #FFFFFF | #1A1D22 | Halaman diagram |
| `--border` | #E3E6EC | #2B2F36 | Garis pemisah |
| `--text` | #1B1F27 | #E8EAEE | Teks utama |
| `--text-muted` | #6B7280 | #9AA1AE | Teks sekunder |
| `--primary` | #4F46E5 | #7C83FF | Aksi utama, seleksi |
| `--primary-soft` | #EEF0FF | #272A4A | Hover/aktif latar |
| `--accent` | #0EA5E9 | #38BDF8 | Port, guide konektor |
| `--success` | #16A34A | #4ADE80 | Sukses |
| `--warning` | #F59E0B | #FBBF24 | Peringatan |
| `--danger` | #DC2626 | #F87171 | Hapus/error |
| `--guide` | #F0447C | #FF6B9D | Smart guide |

**Palet shape default (diagram):** Indigo #4F46E5, Sky #0EA5E9, Emerald #10B981, Amber #F59E0B, Rose #F43F5E, Slate #64748B, Violet #8B5CF6, Teal #14B8A6 (dengan varian fill pastel 15% untuk latar shape).

### 6.2 Tipografi

- **UI:** Inter (fallback Segoe UI, SF Pro, system-ui)
- **Kode/ukuran:** JetBrains Mono (input angka, shortcut)
- **Ukuran UI:** 12 px (label kecil), 13 px (default), 14 px (judul panel), 16 px (dialog)
- **Font diagram default:** Inter 14 px; tersedia font sistem + Google Fonts yang dibundel (Roboto, Poppins, Caveat untuk gaya sketsa)

### 6.3 Spacing, radius, elevasi

- Basis spasi **4 px** (4, 8, 12, 16, 24, 32).
- Radius: 6 px (input/tombol), 10 px (kartu/popover), 14 px (dialog).
- Shadow: panel melayang `0 4px 16px rgba(0,0,0,.08)`; dialog `0 12px 40px rgba(0,0,0,.18)`.
- Tinggi kontrol: 28 px (kompak), 32 px (default).

### 6.4 Komponen UI

- **Tombol:** primary (solid indigo), secondary (outline), ghost (ikon di toolbar), destructive.
- **Ikon:** Lucide (stroke 1.5 px, 16/20 px) agar konsisten.
- **Input:** angka dengan scrub (drag label untuk mengubah nilai), slider, color picker (HSV + hex + palet dokumen + eyedropper).
- **Tab, accordion, tooltip (delay 500 ms), popover, context menu, toast.**
- **Seleksi di kanvas:** outline 1.5 px `--primary`, handle persegi putih 8 px berborder primary; port berupa lingkaran 8 px `--accent`.
- **Hover:** shape mendapat outline tipis; konektor menebal ringan.

### 6.5 Motion

- Durasi 120–180 ms, easing `cubic-bezier(.2,.8,.2,1)`.
- Zoom dan pan halus dengan inertia ringan.
- Hormati preferensi *reduced motion* OS.

### 6.6 Mode Tema

- Light, Dark, dan Ikuti sistem.
- Tema diagram independen dari tema UI (diagram tetap tampil benar saat ekspor).

## 7. Alur Pengguna Utama

1. **Buat diagram baru:** Welcome → Blank → seret shape *Start* → ketik teks → tarik dari panah biru untuk quick-create shape berikutnya → atur gaya → Ctrl+S.
2. **Menyambung shape:** hover shape → tarik dari port → lepas di port/shape target → konektor orthogonal otomatis → double-click garis untuk label.
3. **Merapikan:** pilih semua → Align/Distribute → *Auto layout: Hierarchical* → *Tidy connectors*.
4. **Ekspor:** File → Export → PDF/PNG/SVG → pilih halaman dan skala → simpan.

## 8. Requirement Non-Fungsional

| Kategori | Target |
| --- | --- |
| Performa | 60 FPS pada 2.000 shape + 3.000 konektor; waktu buka file 1 MB < 1 detik |
| Memori | < 400 MB untuk diagram 2.000 shape |
| Startup | < 2 detik di SSD |
| Ukuran installer | < 40 MB |
| Keandalan | Autosave + pemulihan crash; tidak ada kehilangan data saat daya mati |
| Keamanan | Offline-first, tidak ada telemetry tanpa persetujuan, sandbox WebView, CSP ketat |
| Kompatibilitas | Windows 10+, macOS 12+, Ubuntu 22.04+ |
| Lokalisasi | Indonesia dan Inggris sejak v1 (i18n via i18next) |
| Aksesibilitas | WCAG 2.1 AA pada UI |

## 9. Roadmap dan Milestone

| Fase | Durasi | Hasil |
| --- | --- | --- |
| **0. Riset & Desain** | 3 minggu | Wireframe, design system di Figma, prototipe klik |
| **1. Fondasi Engine** | 5 minggu | Scene graph, renderer, zoom/pan, seleksi, undo/redo, format file |
| **2. Shape & Konektor** | 6 minggu | Library dasar, port, konektor orthogonal/straight/curved, snap & guides |
| **3. Editor UI** | 4 minggu | Inspector, teks, styling, layer, multi-page |
| **4. Ekspor & File** | 3 minggu | PNG/SVG/PDF, autosave, recent files, print |
| **5. Beta tertutup** | 4 minggu | Template, performa, bug fixing, 30–50 penguji |
| **6. Rilis v1.0** | – | Installer 3 OS, auto-update, dokumentasi |
| **v1.x** | Lanjutan | Auto layout (ELK), container/swimlane, import Mermaid/.drawio, shape editor |
| **v2.0** | Lanjutan | Import .vsdx, kolaborasi Yjs, plugin, versi web |

**Estimasi tim ideal:** 1 PM/Product, 1 UI/UX designer, 2–3 frontend/engine engineer (TS/Canvas), 1 Rust engineer (part-time), 1 QA. Pengembang solo: perkirakan 7–9 bulan untuk MVP.

## 10. Metrik Keberhasilan

- Waktu rata-rata membuat flowchart 10 shape < 3 menit.
- Retensi minggu ke-4 > 30%.
- Crash-free sessions > 99,5%.
- Skor kepuasan (SUS) > 75.
- Minimal 80% pengguna beta berhasil mengekspor diagram pada sesi pertama.

## 11. Risiko dan Mitigasi

| Risiko | Dampak | Mitigasi |
| --- | --- | --- |
| Routing konektor kompleks dan lambat | Tinggi | Pakai libavoid WASM, routing di Web Worker, cache per konektor |
| Performa kanvas pada diagram besar | Tinggi | Viewport culling, dirty-rect rendering, opsi WebGL |
| Kompatibilitas WebView antar OS (Tauri) | Sedang | Uji di semua OS sejak awal; fallback Electron bila perlu |
| Impor .vsdx sulit | Sedang | Tunda ke v2, mulai dari draw.io/SVG/Mermaid |
| Scope creep | Tinggi | Disiplin MoSCoW, MVP ketat |
| Hak cipta ikon vendor (AWS, dll.) | Sedang | Gunakan set ikon berlisensi terbuka dan pastikan ketentuan brand |

## 12. Pertanyaan Terbuka

1. Model bisnis: gratis, freemium, atau lisensi sekali beli?
2. Apakah perlu impor `.vsdx` sejak v1?
3. Prioritas jenis diagram pertama: flowchart/UML, jaringan, atau BPMN?
4. Perlu fitur AI (misal teks → diagram) di roadmap?
5. Apakah tim lebih nyaman dengan Rust (Tauri) atau full JavaScript (Electron)?

---

*Dokumen ini siap dikembangkan lanjut: wireframe detail di Figma, spesifikasi API engine, dan backlog user story per epik.*
