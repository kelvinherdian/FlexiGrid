# Persiapan rilis lokal

1. Periksa nama paket, scope, pemilik, lisensi proyek dan dependensi. MIT merupakan usulan untuk kode orisinal. Tetap private sampai keputusan publikasi dibuat.
2. Jalankan instalasi bersih dari lockfile dan seluruh [pengujian](TESTING.md). Tulis catatan perubahan publik, batas kompatibilitas dan langkah migrasi jika diperlukan.
3. Pastikan dist berisi flexigrid.js untuk ESM, flexigrid.iife.js untuk script klasik, flexigrid.css dan index.d.ts. Pastikan metadata exports, types dan jalur CSS sesuai. Uji window.FlexiGrid sebagai konstruktor.
4. Jalankan npm pack --dry-run dan periksa daftar file. Batasi paket ke dist, README publik, lisensi yang dipilih dan catatan perubahan relevan. Singkirkan fixture privat, berkas lingkungan, kredensial dan dokumen kerja internal.
5. Jalankan npm pack di proyek lokal, pasang arsip di konsumen sementara, lalu uji contoh tanpa akses CDN. Periksa bahwa dua grid bisa dipasang serta dibongkar secara mandiri.
6. Catat versi, revisi, hash arsip, hasil tes dan batas yang diketahui. Simpan artefak versi sebelumnya untuk pemulihan. Berhenti sebelum push, tag remote, publikasi npm atau deployment kecuali pengguna memintanya.
