# Panduan Pengguna FlowForge v1.0

FlowForge adalah aplikasi desktop diagram profesional yang cepat, ringan, dan bekerja **100% offline** di Windows 10+, macOS 12+, dan Ubuntu 22.04+.

## 1. Mulai Cepat (< 3 Menit)
1. **Pilih Template atau Kanvas Kosong:** Klik ikon **Beranda** di pojok kanan atas untuk membuka *Welcome Screen* (tersedia 10 template bawaan: Flowchart, Swimlane, ERD, UML Class, UML Sequence, Topologi Jaringan, Cloud VPC, Org Chart, Mind Map, dan Kanban).
2. **Menambahkan Shape:**
   - **Drag & Drop** shape dari panel **Library** kiri ke kanvas,
   - **Klik** shape lalu klik lokasi di kanvas, atau
   - **Double-Click** item library untuk meletakkan langsung di tengah viewport.
3. **Menyambung Konektor Cerdas:**
   - Hover shape hingga muncul titik port biru, lalu tarik garis ke port/shape tujuan.
   - Klik salah satu dari **4 panah biru** di tepi shape atau tekan **`Tab`** untuk *quick-create* shape berikutnya yang langsung terhubung otomatis.
   - Tekan **`C`** untuk mengaktifkan tool Konektor.
4. **Edit Teks & Styling:**
   - **Double-click** shape atau garis konektor untuk mengedit teks secara inline (`Shift+Enter` untuk baris baru, `- ` untuk bullet list).
   - Gunakan **Inspector 4 tab** di sebelah kanan (`Style | Text | Arrange | Data`) untuk warna, gradient, shadow, mode sketsa, font, layer, Alt Text, dan **Page Link** antar halaman.

## 2. Diagram Khusus MVP
- **Mode Diagram:** Pilih mode (`Flowchart`, `UML Class`, `UML Sequence`, `UML Use Case`, `ERD`, `Jaringan`) di bar judul agar kategori library dan preset konektor otomatis menyesuaikan — seluruh shape tetap bisa dicampur dalam satu halaman.
- **UML Class:** Klik shape kelas untuk mengedit stereotype (`«interface»`, `«abstract»`, `«enum»`), atribut, dan metode langsung di Inspector (`Enter` menambah baris baru, format `+ nama: Tipe` diparsing otomatis). Relasi yang melanggar aturan UML akan disorot merah.
- **UML Sequence:** Tarik garis antar Lifeline; urutan pesan otomatis mengikuti posisi vertikal `Y`, **activation bar** menyesuaikan secara dinamis, dan batang lifeline memanjang otomatis.
- **ERD (Crow's Foot & Chen):** Edit kolom tabel dengan badge `PK`/`FK` dan pilih preset relasi `1:1`, `1:N`, `0..1:0..N`, atau `N:M`.
- **Container:** Seret shape ke dalam `UML Package`, `System Boundary`, `Sequence Fragment`, atau `Subnet/VLAN`; memindahkan container otomatis memindahkan seluruh isinya.

## 3. Penyimpanan, Autosave & Ekspor
- **Simpan & Buka `.ffd`:** `Ctrl/Cmd+S` menyimpan arsip `.ffd` lokal (ZIP berisi `document.json` + aset). `Ctrl/Cmd+O` membuka file `.ffd` atau `.json`.
- **Autosave & Crash Recovery:** FlowForge menyimpan sesi otomatis setiap **30 detik** ke database lokal. Jika aplikasi tertutup mendadak, banner pemulihan akan muncul saat dibuka kembali.
- **Riwayat Versi Lokal:** Klik ikon **Riwayat Versi** untuk menyimpan snapshot berlabel dan memulihkan versi kapan saja.
- **Ekspor (`Ctrl/Cmd+E`):** Ekspor ke **SVG Vektor**, **PNG (1x/2x/4x, transparan)**, **JPG**, **PDF Vektor (1 halaman atau semua halaman)**, **JSON**, serta **Cetak Native (`Ctrl/Cmd+P`)**.

## 4. Pintasan Keyboard Utama
Tekan **`?`** atau **`F1`** kapan saja di dalam aplikasi untuk membuka lembar pintasan lengkap, atau tekan **`Ctrl/Cmd+K`** untuk membuka **Command Palette**.
