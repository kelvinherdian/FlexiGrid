# Keamanan dan integritas data

## Batas tanggung jawab

Grid menangani presentasi dan validasi awal. Server memutuskan akses baca, hak edit, versi dan aturan bisnis. Aplikasi pemilik mengelola sesi serta retensi audit. Perubahan atribut DOM tidak boleh memberikan akses baru.

| Risiko | Kontrol yang harus diterapkan | Bukti |
|---|---|---|
| Konten aktif dalam data | Gunakan textContent atau value untuk teks, label dan pesan. Tidak ada editor HTML mentah. | Markup uji tampil literal dan tidak menghasilkan node baru. |
| Field berbahaya | Terima hanya field terdaftar, milik objek sendiri. Tolak __proto__, prototype, constructor dan jalur bertingkat. | Konfigurasi ditolak sebelum mount. |
| Perubahan tanpa hak | Server memeriksa identitas, cakupan organisasi, ID dan daftar field. Gunakan parameter binding untuk nilai dan pemetaan tetap untuk sort. | Uji negatif mock menghasilkan 403 tanpa mutasi. |
| Data tertimpa | Bandingkan versi saat update atomik. Larang retry otomatis. | Dua draf dari versi sama menghasilkan satu sukses dan satu konflik. |
| Kebocoran data | Jangan simpan row, draf, token atau pesan server mentah ke log, URL diagnosis atau localStorage. | Periksa console, storage dan fixture. |
| Dependensi | Kunci versi lewat lockfile, periksa lisensi, skrip instalasi dan isi arsip npm. | Tinjauan paket sebelum rilis. |

Untuk sesi cookie, pertahankan proteksi CSRF aplikasi. Jangan menonaktifkan verifikasi TLS atau membuka CORS secara global untuk menyelesaikan masalah integrasi. Jika pencarian memuat data sensitif, aplikasi harus menyesuaikan transport dan kebijakan pencatatan URL.

Formula mendatang wajib menggunakan parser dengan daftar operasi terbatas, deteksi siklus dan batas evaluasi. Ekspor spreadsheet harus membedakan teks tak tepercaya dari formula yang sengaja dibuat. Jangan menjalankan kode dinamis dari isi sel.

## Pelaporan

Jika menemukan masalah, buat reproduksi minimal dengan data sintetis. Laporkan secara privat kepada pemilik repository. Sebelum publikasi, tetapkan kanal pelaporan yang benar dan jangan menaruh token atau data produksi dalam issue.
