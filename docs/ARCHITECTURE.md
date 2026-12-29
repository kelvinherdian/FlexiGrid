# Arsitektur dan keputusan teknis

Gunakan satu paket TypeScript strict dengan Vite library mode, DOM native dan CSS terpisah. Sediakan ESM, IIFE dan deklarasi tipe. Tidak perlu monorepo, backend bawaan atau framework UI untuk 0.1. Hindari akses window atau document saat modul ESM diimpor. Mount berlangsung di browser.

| Lokasi target | Tanggung jawab | Batas |
|---|---|---|
| src/index.ts | Ekspor publik dan façade FlexiGrid | Jangan ekspor store atau renderer internal |
| src/core/ | Schema, formatter, validator, query, transisi edit | Fungsi murni, tanpa DOM atau fetch |
| src/data/ | Salinan baris lokal, koordinasi adapter dan pembatalan | Tidak membuat elemen UI |
| src/dom/ | Render, fokus, keyboard, editor, pesan | Tidak memanggil endpoint langsung |
| src/styles/ | Token, tema, layout | CSS terbatas ke komponen |
| examples/ | Demo HTML, Blade dan mock HTTP | Tidak masuk bundle core |
| tests/ | Unit, kontrak, browser, fixture | Seluruh data sintetis |

## Jalur data

1. Normalisasikan opsi dan periksa field. Simpan salinan nilai primitif. Identitas sel selalu pasangan id dan field, tanpa ketergantungan pada posisi visual.
2. Mode lokal menyimpan Map berdasarkan ID dan urutan asli. Jalankan pencarian substring tanpa membedakan kapital pada field teks dan select, filter kesamaan nilai mentah, sort stabil, baru potong halaman. Null selalu terakhir, default urutan input. Reset ke halaman 1 ketika query berubah. Clamp halaman jika jumlah hasil menyusut.
3. Mode remote meneruskan Query utuh ke adapter. Batalkan load lama menggunakan AbortController dan naikkan nomor urut. Terapkan hanya hasil dengan nomor terkini pada instance aktif. Abaikan error pembatalan yang sudah usang. Debounce pencarian 250 ms.
4. Renderer membuat DOM hanya untuk halaman aktif. Gunakan event delegation di root. Pertahankan fokus berdasarkan ID setelah render. Simpan indeks sebelumnya hanya untuk fallback fokus.
5. Controller memisahkan nilai terkonfirmasi, draft dan versi awal. Commit memakai satu jalur untuk keyboard dan tombol. Selama update, cegah double submit dan batalkan load lama yang bisa menimpa hasil. Saat sukses, terapkan baris kanonik, emit change lalu hitung ulang query. Jika refresh gagal pertahankan status commit sukses dan beri aksi reload.

## Transisi editor

| Dari | Pemicu | Ke | Invarian |
|---|---|---|---|
| idle | Edit diizinkan | editing | Simpan nilai awal dan versi |
| editing | Escape | idle | Tidak ada penulisan |
| editing | Input gagal validasi | editing | Pertahankan draf dan pesan |
| editing | Commit lokal valid | idle | Perbarui salinan satu kali |
| editing | Commit API valid | saving | Maksimal satu PATCH aktif per grid |
| saving | 200 valid | idle | Gunakan versi baru dari server |
| saving | 422 | editing | Koreksi draf tanpa kehilangan input |
| saving | 409 | conflict | Simpan data server dan draf secara terpisah |
| saving | Hasil tidak pasti | uncertain | Verifikasi dahulu melalui load |
| conflict | Tinjau draf | editing | Gunakan versi baru sebagai dasar |
| conflict | Gunakan data server | idle | Buang draf secara eksplisit |
| semua | destroy | disposed | Abaikan seluruh callback terlambat |

Untuk 401, 403, 404 dan rekonsiliasi uncertain ikuti [integrasi](INTEGRATION.md). Status daftar loading, ready, empty dan failed terpisah dari status editor. Jangan menganggap kegagalan memuat daftar sebagai kegagalan commit.

## Pengembangan berikutnya

Tambahkan plugin hanya saat tersedia dua kebutuhan nyata dengan siklus hidup yang sama. Evaluasi TanStack Virtual setelah pengukuran, ExcelJS sebagai impor dinamis dan Zod pada adapter opsional. Jangan mengikat API publik ke tipe internal dependensi tersebut.
