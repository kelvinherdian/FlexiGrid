# Kontrak publik 0.1

Rancangan ini menetapkan tipe yang harus didukung implementasi. Contoh memakai hasil build ESM lokal. Contoh IIFE mengekspos konstruktor yang sama sebagai window.FlexiGrid.

## Contoh minimal

```html
<link rel="stylesheet" href="./dist/flexigrid.css">
<div id="products"></div>
<script type="module">
  import { FlexiGrid } from './dist/flexigrid.js'
  const grid = new FlexiGrid('#products', {
    label: 'Daftar produk',
    columns: [
      { field: 'id', title: 'Kode', type: 'text' },
      { field: 'name', title: 'Nama produk', type: 'text', editable: true, required: true },
      { field: 'price', title: 'Harga satuan', type: 'currency', currency: 'IDR', editable: true, min: 0 },
      { field: 'qty', title: 'Jumlah', type: 'number', editable: true, min: 0, required: true },
      { field: 'status', title: 'Status', type: 'select', editable: true, options: ['Tersedia','Terbatas'] },
      { field: 'active', title: 'Aktif', type: 'checkbox', editable: true, required: true }
    ],
    data: [
      { id: 'P-01', name: 'Kertas A4', price: 65000, qty: 10, status: 'Tersedia', active: true },
      { id: 'P-02', name: 'Tinta hitam', price: 120000, qty: 4, status: 'Terbatas', active: true }
    ]
  })
  const unsubscribe = grid.on('change', ({ id, field }) => {
    console.info('Perubahan demo', id, field)
  })
  // Saat halaman dibongkar, panggil unsubscribe() lalu grid.destroy().
</script>
```

## Definisi target TypeScript

```ts
export type Value = string | number | boolean | null
export type Row = { id: string; version?: string } & Record<string, Value | undefined>
export type RemoteRow = Row & { version: string }
export type CellTone = 'warning' | 'danger' | 'success' | null
export type SummaryType = 'sum' | 'avg' | 'min' | 'max' | 'count'
export type Column = {
  field: string; title: string; editable?: boolean; required?: boolean
  validate?: (value: Value, row: Readonly<Row>) => string | null
  highlight?: (value: Value, row: Readonly<Row>) => CellTone
  summary?: SummaryType
} & (
  | { type: 'text' | 'date' | 'checkbox'; formula?: never }
  | { type: 'number'; min?: number; max?: number; formula?: string }
  | { type: 'currency'; currency: string; min?: number; max?: number; formula?: string }
  | { type: 'select'; options: readonly string[]; formula?: never }
)
export type Query = {
  page: number; pageSize: number; search: string
  sort?: { field: string; direction: 'asc' | 'desc' }
  filter?: { field: string; value: Value }
}
export type Change = { id: string; field: string; previous: Value; value: Value }
export type Patch = Pick<Change, 'id' | 'field' | 'value'> & { version: string }
export type Adapter = {
  load(query: Query, signal: AbortSignal): Promise<{ rows: RemoteRow[]; total: number }>
  update(patch: Patch, signal: AbortSignal): Promise<RemoteRow>
  create?: (row: Row, signal: AbortSignal) => Promise<RemoteRow>
  remove?: (id: string, version: string, signal: AbortSignal) => Promise<void>
}
export type Options = {
  label: string; columns: readonly Column[]; locale?: string
  pageSize?: number; theme?: 'light' | 'dark' | 'auto'
  messages?: Readonly<Record<string, string>>
  allowAdd?: boolean; allowDelete?: boolean; allowExport?: boolean
  createRow?: () => Row
} & ({ data: readonly Row[]; adapter?: never } | { adapter: Adapter; data?: never })
export type GridError = {
  code: 'validation' | 'conflict' | 'forbidden' | 'missing' | 'unknown' | 'load'
  message: string; current?: RemoteRow
}
export type Events = {
  change: Change; add: { row: Row }; delete: { id: string; row: Row }
  error: GridError; loaded: { total: number }
}
export declare class FlexiGrid {
  constructor(target: string | HTMLElement, options: Options)
  static fromTable(target: string | HTMLTableElement, options?: FromTableOptions): FlexiGrid
  getRows(): Row[]
  addRow(row?: Row): Promise<Row>
  deleteRow(id: string): Promise<void>
  moveColumn(sourceField: string, targetField: string): void
  exportCsv(filename?: string): string
  pasteTsv(tsvText: string): { applied: number; skipped: number }
  reload(): Promise<void>
  on<K extends keyof Events>(event: K, handler: (payload: Events[K]) => void): () => void
  destroy(): void
}
```

## Perilaku kontrak

1. Target harus unik, kosong dan belum dimiliki grid. Validasi sebelum mount. Gunakan tepat satu sumber. Default locale id-ID, tema auto, halaman 1, ukuran 25 dalam rentang integer 1–100. Label wajib. Kunci pesan awal meliputi edit, save, cancel, saving, saved, localChanged, empty, noResults, retry, conflict dan invalid. Lengkapi katalog untuk seluruh teks UI.
2. Field unik, berupa nama properti datar. Tolak kunci berbahaya sesuai [SECURITY](../SECURITY.md). ID string unik dan tidak kosong. id dan version selalu terkunci. Setiap field kolom harus ada di row. Version wajib untuk data remote. Periksa hasil adapter saat runtime.
3. Null hanya untuk kolom opsional. Teks wajib tidak boleh kosong setelah trim. Input angka menggunakan nilai numerik finite, tanpa pemisah ribuan. IDR demo berupa rupiah bulat yang aman direpresentasikan sebagai integer. Tanggal berbentuk YYYY-MM-DD valid tanpa konversi zona waktu. Select memakai string dalam opsi, checkbox menerima true atau false. Jalankan validate setelah validasi dasar, null berarti lulus.
4. getRows mengembalikan salinan baris terkonfirmasi pada halaman terlihat. reload mengulang query aktif atau menghitung ulang data lokal. Tolak reload publik saat ada draf atau penyimpanan aktif. Kegagalan reload memicu error dan menolak Promise. Tangani kegagalan pemuatan awal secara internal.
5. change dipicu satu kali setelah commit dengan nilai akhir dari server atau lokal. Draf yang sama dengan nilai awal tidak mengirim request maupun event. loaded dipicu setelah hasil query terbaru dirender. Handler tidak boleh mengubah state internal melalui payload.
6. destroy membatalkan request lokal, melepas listener, membersihkan DOM milik grid dan membuang draf. Pemanggilan berulang aman. Metode lain sesudah destroy melempar error instance tidak aktif. Pembatalan browser tidak memastikan penulisan server batal.
