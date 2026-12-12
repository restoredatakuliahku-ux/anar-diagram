# Protokol Beta Tertutup FlowForge v1.0

*Mengacu pada PRD Bagian 9 (Fase 5: Beta Tertutup) dan Bagian 10 (Metrik Keberhasilan).*

## 1. Profil Peserta (Target: 30–50 Penguji)

| Segmen Target | Kuota Penguji | Fokus Skenario Uji |
| :--- | :---: | :--- |
| **Software Engineer / Arsitek Sistem** | 12–15 | UML Class (inline editor + validasi), UML Sequence (activation bar), ERD Crow's Foot |
| **Business Analyst** | 8–12 | Flowchart 10 & 50 shape, Swimlane proses bisnis, Multi-page + Page Link |
| **Network Engineer** | 5–8 | Topologi jaringan, Subnet/VLAN container, label bandwidth, konektor jump/bridge |
| **Mahasiswa & Dosen** | 5–10 | Onboarding tanpa panduan, ekspor PNG/PDF untuk laporan/materi |
| **Tim Manajemen** | 3–5 | Org Chart, Mind Map, Kanban, Presentasi & Print |

## 2. Skenario Tugas Terukur (Usability Benchmark)

1. **Tugas T1 — Flowchart 10 Shape (Target: < 3 menit):**
   - Buat dokumen baru, susun 10 shape (Start, Process, Decision, Database, End) menggunakan drag-drop dan `Tab` / panah biru *quick-create*, tambahkan label `Ya`/`Tidak`, rapikan dengan Smart Guides.
2. **Tugas T2 — Diagram Menengah 50 Shape (Target: < 5 menit):**
   - Gunakan template atau duplikat cepat + container + konektor orthogonal untuk membangun diagram 50 shape, lalu aktifkan Minimap dan Command Palette (`Ctrl+K`).
3. **Tugas T3 — Ekspor Sesi Pertama (Target keberhasilan: ≥ 80%):**
   - Buka dialog Ekspor (`Ctrl+E`), verifikasi live preview, dan ekspor ke **SVG**, **PNG 2x**, serta **PDF Vektor** tanpa bantuan fasilitator.
4. **Tugas T4 — Keandalan & Pemulihan (Target crash-free: > 99,5%):**
   - Uji simpan `.ffd` (`Ctrl+S`), buka kembali (`Ctrl+O`), dan uji simulasi tutup paksa setelah autosave 30 detik untuk memastikan banner *Crash Recovery* memulihkan diagram utuh.

## 3. Matriks Kriteria Go/No-Go Rilis v1.0

| Metrik | Target PRD | Instrumen Pengukuran |
| :--- | :---: | :--- |
| Waktu rata-rata Flowchart 10 shape | **< 3 menit** | Stopwatch observasi sesi T1 |
| Waktu buat diagram 50 shape (pengguna baru) | **< 5 menit** | Stopwatch observasi sesi T2 |
| Keberhasilan ekspor pada sesi pertama | **≥ 80%** | Checklist penyelesaian T3 |
| Skor Kepuasan (SUS — System Usability Scale) | **> 75** | Kuesioner 10-butir SUS pasca sesi |
| Crash-free sessions | **> 99,5%** | Log crash lokal opt-in + ErrorBoundary counter |
| Performa 2.000 shape + 3.000 konektor | **60 FPS, RAM < 400 MB** | Benchmark otomatis + profil mesin referensi 3 OS |
