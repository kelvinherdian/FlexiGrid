# Roadmap berbasis dependensi

Urutan ini adalah usulan. Seluruh fitur setelah 0.1 berada di luar backlog awal.

| Tahap | Hasil | Syarat sebelum masuk |
|---|---|---|
| 0.1 | Edit per sel lokal dan REST, demo HTML dan Blade | T01–T12 dan paket lokal terverifikasi |
| 0.2 | Tambah dan hapus baris, konfirmasi hapus, impor tabel HTML sederhana, resize, pindah dan pin kolom | Kontrak ID baru, versi, hak hapus dan pemulihan fokus disepakati |
| 0.3 | Seleksi rentang, paste dari Excel, undo/redo, bulk update | Definisikan transaksi, pratinjau, batas ukuran, kegagalan parsial dan pembatalan perubahan yang sudah disimpan |
| 0.4 | Virtual scrolling, editor kustom, plugin ekspor dan impor XLSX | Benchmark membuktikan kebutuhan, fokus saat scroll teruji, plugin dapat dilepas tanpa kebocoran |
| 0.5 | Formula terbatas, format kondisional dan audit | Parser aman, deteksi siklus, presisi dan otoritas perhitungan server disepakati |
| 1.0 | API stabil, dokumentasi VitePress, contoh integrasi framework | Uji kompatibilitas, panduan migrasi dan kebijakan versi selesai |

## Keputusan yang perlu diuji

- Import HTML pertama hanya menangani header tunggal dan teks datar. Tolak rowspan, colspan atau struktur ambigu dengan diagnostik.
- Bandingkan pagination dan virtualisasi pada perangkat target. Uji TanStack Virtual sebagai modul terpisah. Untuk XLSX, ukur ExcelJS melalui impor dinamis dengan berkas besar dan data tidak valid.
- Kolaborasi langsung baru dievaluasi setelah konflik versi per baris teruji. Tetapkan kebutuhan server untuk otorisasi kanal, pemulihan koneksi dan urutan event.
- Editor lanjutan seperti autocomplete, multiselect, lampiran dan gambar memerlukan kontrak data baru. Wrapper React atau Vue harus menggunakan lifecycle core yang sama.
