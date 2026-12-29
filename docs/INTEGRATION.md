# Integrasi HTTP dan Laravel Blade

Spesifikasi ini menggunakan endpoint contoh same-origin. Untuk demo, pasang handler tiruan lokal. Aplikasi pemilik memilih endpoint, autentikasi, pemetaan data dan penyimpanan. Grid hanya menerima [Adapter](API.md).

## Baca halaman

```http
GET /api/products?page=1&pageSize=25&search=kertas&sortField=qty&sortDirection=asc&filterField=active&filterValue=true
Accept: application/json
```

```json
{
  "rows": [
    {"id":"P-01","version":"7","name":"Kertas A4","price":65000,"qty":10,"status":"Tersedia","active":true}
  ],
  "total": 1
}
```

Gunakan URLSearchParams. Abaikan parameter opsional yang tidak ada. filterValue adalah JSON dari nilai primitif sebelum URL encoding. total menghitung semua hasil setelah filter sebelum pagination. Pakai urutan deterministik dengan ID sebagai kunci kedua di server. Terapkan batas akses sebelum menghitung total.

## Konfirmasi satu sel

```http
PATCH /api/products/P-01
Content-Type: application/json
Accept: application/json

{"field":"qty","value":12,"version":"7"}
```

Encode ID sebagai satu segmen URL. Server yang memakai sesi dan proteksi CSRF menerima token melalui mekanisme aplikasi. Respons 200 selalu berupa satu baris lengkap.

```json
{"id":"P-01","version":"8","name":"Kertas A4","price":65000,"qty":12,"status":"Tersedia","active":true}
```

Contoh respons alternatif 409 bila orang lain sudah mengubah jumlah menjadi 15.

```json
{
  "code":"conflict",
  "message":"Baris sudah berubah.",
  "current":{"id":"P-01","version":"8","name":"Kertas A4","price":65000,"qty":15,"status":"Tersedia","active":true}
}
```

| Respons update | Tindakan adapter dan UI |
|---|---|
| 200 | Periksa ID, versi baru dan tipe seluruh field. Respons rusak masuk unknown. |
| 401 / 403 | forbidden. Tutup editor, hapus draf dari tampilan dan beri tahu aplikasi untuk memeriksa sesi atau izin. Sembunyikan data jika akses baca dicabut. |
| 404 | missing. Tutup editor, beri pesan dan muat ulang daftar. Jangan membuat ulang baris. |
| 409 | conflict dengan current valid. Tawarkan pilihan sesuai DESIGN. Jangan menimpa otomatis. |
| 422 | validation. Petakan pesan field yang aman dan fokuskan editor. |
| Timeout, jaringan, 5xx atau respons tidak dikenali | unknown. Pertahankan draf di memori dan tampilkan “Status simpan belum diketahui”. |

Untuk unknown, tombol “Periksa status” memuat ulang query melalui jalur internal. Jika nilai server sama dengan draf, tampilkan “Nilai sesuai server” tanpa mengklaim siapa yang menyimpan atau memicu change ganda. Jika versi berubah dan nilainya berbeda, tampilkan konflik. Jika versi tetap, izinkan konfirmasi ulang secara manual. Bila baris keluar dari halaman, pertahankan peringatan dan tawarkan pencarian ulang oleh aplikasi atau pelepasan draf secara eksplisit. Jangan kirim PATCH dari proses verifikasi.

## Panduan implementasi Blade

1. Render elemen kosong dengan ID unik. Muat CSS dan entry aplikasi dari build lokal. Simpan URL endpoint pada konfigurasi aplikasi. Gunakan serialisasi JSON yang aman di Blade.
2. Dalam entry, gunakan konfigurasi kolom dari [contoh lokal](API.md), hilangkan data dan masukkan adapter. Teruskan signal ke fetch, periksa response.ok dan validasi bentuk JSON. Normalisasikan error menjadi GridError. Untuk GET gagal gunakan kode load dan tampilkan Coba lagi.
3. Terapkan policy per pengguna, baris dan field di server. Petakan field yang diizinkan ke kolom tetap. Validasi tipe dan domain. Gunakan transaksi dengan kondisi ID, lingkup akses dan versi lama, lalu naikkan versi secara atomik. Jika tidak ada baris cocok, periksa kembali keberadaan dan izin sebelum mengirim 409 beserta baris yang boleh dilihat.
4. Catat perubahan yang diterima sesuai kebijakan aplikasi. Saat komponen dilepas panggil destroy. Verifikasi menggunakan dua sesi tiruan yang memulai dari versi 7.
