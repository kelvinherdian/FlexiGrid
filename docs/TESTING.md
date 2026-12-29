# Rencana uji 0.1

M0 harus menyediakan perintah berikut. Jalankan npm ci setelah lockfile tersedia. Gunakan npm run dev untuk demo, npm run typecheck untuk TypeScript, npm run lint untuk lint, npm test untuk Vitest sekali jalan, npm run build untuk artefak dan npm run test:e2e untuk Playwright. Siapkan browser Playwright sesuai versi yang terkunci. CI harus memulai server lokal dan menutupnya sesudah tes.

| ID | PRD | Langkah dan hasil yang wajib dibuktikan |
|---|---|---|
| T01 | F01 | Mount dua grid. Tolak ID duplikat, target ambigu, data plus adapter dan field terlarang tanpa mengubah DOM. |
| T02 | F02 | Render harga 65000 sebagai IDR. Uji 0, false, null, teks panjang dan tanggal. Perubahan hasil getRows tidak memengaruhi sumber atau grid. |
| T03 | F03 | Edit P-01 dari 10 ke 12, tekan Enter dua kali lalu blur. Tepat satu change. Escape dan nilai sama menghasilkan nol change. ID tidak bisa diedit. |
| T04 | F04 | Coba -1 pada qty, tanggal 2025-02-29, angka tak finite dan pilihan ilegal. Draf bertahan, pesan terkait dengan editor, nol PATCH. Terima 2024-02-29. |
| T05 | F08 | Navigasi dengan Tab, panah, F2, Enter, Escape, IME dan sentuh. Periksa fokus setelah commit dan keluar grid. Uji pembaca layar secara manual, kedua tema, lebar 360 px dan zoom 200%. |
| T06 | F05 | Buat 51 baris, ukuran 25. Uji halaman 3 berisi satu baris. Filter, sort harga kembar dan ubah qty hingga baris berpindah. Pastikan ID tepat dan posisi fokus masuk akal. |
| T07 | F06 | Mock 200 mengembalikan versi 8. Periksa satu PATCH, satu event dan versi 8 dipakai pada edit selanjutnya. Gagalkan refresh dan pastikan status commit tidak berubah. |
| T08 | F07 | Simulasikan 401, 403, 404, 422, 409, 500 dan timeout sesudah server menerima perubahan. Periksa setiap hasil pada tabel integrasi, termasuk tidak adanya retry otomatis. |
| T09 | F09 | Destroy dua kali, mount ulang lalu ulangi 50 kali. Pastikan tidak ada listener ganda, node tertinggal atau respons terlambat yang merender ulang. |
| T10 | F10 | Gunakan paket lokal di konsumen kosong. Periksa import tanpa DOM, tipe TypeScript, IIFE dan CSS tanpa CDN. |
| T11 | F05, F10 | Ukur build produksi sesuai protokol di bawah. Catat ukuran dan hasil mentah. |
| T12 | F01, F06, F07 | Balik urutan dua respons GET. Hanya query baru terlihat. Jalankan dua sesi versi 7, satu sukses dan satu konflik. Uji teks markup literal serta izin ditolak tanpa mutasi. |

## Protokol pengukuran

Target awal untuk Chromium desktop pada satu mesin referensi yang dicatat. Gunakan build produksi, data lokal deterministik 10.000 baris × 6 kolom, halaman 25 baris, tanpa jaringan. Siapkan data di luar interval ukur. Lakukan 5 pemanasan dan 30 pengulangan. Ukur dari pemanggilan operasi sampai frame setelah render. Laporkan median dan p95, OS, CPU, RAM, versi browser dan revisi.

- Mount hingga halaman pertama tampil, p95 ≤ 500 ms.
- Sort lokal hingga frame baru, p95 ≤ 200 ms.
- Konfirmasi edit lokal tanpa sort atau filter, p95 ≤ 100 ms.
- Core ESM minified gzip ≤ 60 KiB, CSS gzip ≤ 10 KiB. Laporkan terpisah.

Angka tersebut adalah sasaran awal. Investigasi dan catat selisih sebelum mengubah target. Jalankan tes fungsional di Chromium, Firefox dan WebKit. Hasil browser otomatis tidak menggantikan pemeriksaan pembaca layar. Catat “belum diuji” bila lingkungan tidak tersedia.
