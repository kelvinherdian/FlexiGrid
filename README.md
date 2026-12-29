# FlexiGrid 0.1

**Status** — implementasi kandidat lokal 0.1 (private package, belum dipublikasikan). FlexiGrid adalah komponen tabel data yang dapat diedit per sel untuk HTML biasa dan Laravel Blade tanpa ketergantungan framework UI atau koneksi database langsung.

## Prasyarat runtime

- Node.js `v24.18.1` (atau Node 20+ LTS)
- npm `12.2.3`

## Instalasi dan perintah utama

```bash
npm ci
npm run typecheck
npm run lint
npm test
npm run build
npm run bench
npm run test:e2e
```

## Menjalankan demo lokal

1. Jalankan `npm run build` agar `dist/flexigrid.js`, `dist/flexigrid.iife.js`, `dist/flexigrid.css`, dan `dist/index.d.ts` tersedia.
2. Jalankan `npm run dev` (Vite berjalan di `http://127.0.0.1:4173`).
3. Buka salah satu halaman berikut di browser:
   - `http://127.0.0.1:4173/` — halaman indeks semua demo
   - `http://127.0.0.1:4173/examples/local.html` — demo mode lokal (ESM): edit langsung gaya Excel (klik lepas auto-save, `Tab`/`Enter`, `Ctrl+Z`/`Ctrl+Y`), dua instance independen, format IDR, tema terang/gelap, dan destroy/mount ulang
   - `http://127.0.0.1:4173/examples/iife.html` — demo script klasik (`window.FlexiGrid`) tanpa bundler atau CDN
   - `http://127.0.0.1:4173/examples/api.html` — demo mode API dengan server tiruan lokal (latensi, 422, 409 konflik, 403, 404, 500, dan timeout)
   - `http://127.0.0.1:4173/examples/v02.html` — demo 0.2: tambah/hapus baris dengan konfirmasi, drag urutan kolom, resize kolom, dan `FlexiGrid.fromTable()`
   - `http://127.0.0.1:4173/examples/v03.html` — demo 0.3: seleksi rentang (`Shift+Klik`/`Shift+Panah`), Copy/Paste TSV Excel dengan validasi & batch Undo, serta Ekspor CSV aman
   - `http://127.0.0.1:4173/examples/v04.html` — demo 0.4/0.5: formula berantai aman (`price * qty`, `ROUND`, `IF`, deteksi siklus), format kondisional, dan baris ringkasan Total live
4. Untuk integrasi Laravel penuh, lihat:
   - Frontend Blade: [examples/blade/products.blade.php](examples/blade/products.blade.php) & [examples/blade/products-grid.ts](examples/blade/products-grid.ts)
   - Backend Laravel (Migration, Model, Policy, Controller optimistic locking, Routes): [examples/laravel/](examples/laravel/)

## Peta dokumen

| Dokumen | Pertanyaan yang dijawab |
|---|---|
| [Arsitektur](docs/ARCHITECTURE.md) | Siapa pemilik data, state edit, dan DOM? |
| [API](docs/API.md) | Bagaimana aplikasi memanggil grid? |
| [Integrasi](docs/INTEGRATION.md) | Bagaimana Blade dan endpoint HTTP menangani perubahan? |
| [Keamanan](SECURITY.md) | Apa batas kepercayaan antara browser dan server? |
| [Pengujian](docs/TESTING.md) | Bukti apa yang harus dikumpulkan? |
| [Rencana lanjutan](docs/ROADMAP.md) | Kapan fitur spreadsheet dan plugin ditambahkan? |
| [Rilis](docs/RELEASE.md) | Bagaimana menguji paket sebelum dipublikasikan? |

Inspirasi produk berasal dari [EditableGrid](https://github.com/webismymind/editablegrid). Implementasi ditulis mandiri. Tidak ada janji kompatibilitas dengan konfigurasi atau berkas XML lama.
