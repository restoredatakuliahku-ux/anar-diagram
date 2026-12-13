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

## 3. Foto/Gambar, Custom Shape Studio & UX Cepat
- **Impor Foto & SVG Interaktif:** Gunakan tombol **Impor SVG/Gambar** di header, tarik file `PNG`/`JPG`/`WebP`/`SVG` langsung ke kanvas, atau tempel *screenshot* dari clipboard dengan **`Ctrl/Cmd+V`**. Atur mode fit (`Contain` / `Cover` / `Stretch`), bingkai (`Persegi` / `Membulat` / `Lingkaran`), rasio asli, dan caption di Inspector.
- **Label Konektor Multi-Baris:** *Double-click* garis konektor (atau tekan **`Enter` / `F2`**), lalu ketik label (`Shift+Enter` untuk baris baru, `Enter` untuk simpan). Saat konektor terpilih, gunakan **Mini-Toolbar Melayang** untuk cepat mengubah Label, Routing (`Lurus`/`Siku`/`Lengkung`), Solid/Dashed, atau membalik arah panah.
- **Custom Shape Studio v2:** Klik **`+ Baru`** pada bagian **Shape Kustom** di panel Library kiri untuk menggambar shape sendiri memakai alat **Edit Titik**, **Pen Poligon**, **Gambar Bebas (Freehand)**, **Port Koneksi**, atau impor `.svg`. Pilih cakupan simpan (**Project Ini**, **Aplikasi Global**, atau **Keduanya**) serta kelola Edit & Hapus langsung dari Library.
- **Inline Rename Cepat:** Klik judul dokumen di Title Bar untuk ubah nama dokumen, *double-click* tab halaman di Status Bar untuk ubah nama halaman, dan *double-click* header container/swimlane untuk ubah judulnya.

## 4. Penyimpanan (Save / Save As), Autosave & Ekspor
- **Save & Save As Bergaya Desktop (Visio/Word):**
  - **`Ctrl/Cmd+S` (Save):** saat pertama kali menyimpan project baru, dialog pemilihan lokasi & nama file OS akan muncul. Simpan berikutnya langsung menimpa (*overwrite*) file aktif tanpa *auto-download*.
  - **`Ctrl/Cmd+Shift+S` (Save As):** selalu membuka dialog untuk menyimpan ke lokasi/nama `.ffd` baru.
  - **`Ctrl/Cmd+O` (Open)** atau **Drag-and-Drop file `.ffd` / `.json`** langsung ke jendela aplikasi untuk membuka project.
- **Autosave & Crash Recovery:** FlowForge menyimpan sesi otomatis setiap **30 detik** ke database lokal. Jika aplikasi tertutup mendadak, banner pemulihan akan muncul saat dibuka kembali.
- **Riwayat Versi Lokal:** Buka menu **`⋯`** di kanan atas → **Riwayat Versi** untuk menyimpan snapshot berlabel dan memulihkan versi kapan saja.
- **Ekspor (`Ctrl/Cmd+E`):** Ekspor ke **SVG Vektor**, **PNG (1x/2x/4x, transparan)**, **JPG**, **PDF Vektor (1 halaman atau semua halaman)**, **JSON**, serta **Cetak Native (`Ctrl/Cmd+P`)**.

## 5. Pintasan Keyboard Utama
Tekan **`?`** atau **`F1`** kapan saja di dalam aplikasi untuk membuka lembar pintasan lengkap, atau tekan **`Ctrl/Cmd+K`** untuk membuka **Command Palette**.
