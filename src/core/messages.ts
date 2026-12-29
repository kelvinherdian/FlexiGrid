export interface MessageCatalog {
  edit: string
  save: string
  cancel: string
  saving: string
  saved: string
  localChanged: string
  empty: string
  noResults: string
  retry: string
  conflict: string
  invalid: string
  localModeSubtitle: string
  apiModeSubtitle: string
  searchLabel: string
  searchPlaceholder: string
  filterColumnLabel: string
  filterAllColumns: string
  filterValueLabel: string
  filterAllValues: string
  reset: string
  loading: string
  loadError: string
  refreshError: string
  reload: string
  prevPage: string
  nextPage: string
  pageSizeLabel: string
  rangeSummary: string
  rangeEmpty: string
  booleanTrue: string
  booleanFalse: string
  emptyValue: string
  finishEditHint: string
  useServerData: string
  reviewDraft: string
  conflictInitial: string
  conflictDraft: string
  conflictServer: string
  unknownStatus: string
  checkStatus: string
  discardDraft: string
  valueMatchesServer: string
  forbidden: string
  missing: string
  required: string
  invalidNumber: string
  minValue: string
  maxValue: string
  invalidDate: string
  invalidOption: string
  invalidBoolean: string
  sortAscending: string
  sortDescending: string
  editorLabel: string
  pageInfo: string
  missingFromPageHint: string
  addRow: string
  deleteRow: string
  confirmDelete: string
  actionsColumn: string
  rowAdded: string
  rowDeleted: string
  exportCsv: string
  copiedCells: string
  pastedSummary: string
  pasteLimitExceeded: string
}

export const DEFAULT_MESSAGES: Readonly<MessageCatalog> = Object.freeze({
  edit: 'Edit',
  save: 'Simpan',
  cancel: 'Batal',
  saving: 'Menyimpan…',
  saved: 'Tersimpan',
  localChanged: 'Diubah di halaman ini',
  empty: 'Belum ada produk',
  noResults: 'Tidak ada hasil',
  retry: 'Coba lagi',
  conflict: 'Baris sudah berubah di server.',
  invalid: 'Nilai tidak valid.',
  localModeSubtitle: 'Mode lokal · Perubahan hanya berlaku di halaman ini',
  apiModeSubtitle: 'Mode API · Simpan saat dikonfirmasi',
  searchLabel: 'Cari',
  searchPlaceholder: 'Cari produk…',
  filterColumnLabel: 'Kolom filter',
  filterAllColumns: 'Semua kolom',
  filterValueLabel: 'Nilai filter',
  filterAllValues: 'Semua nilai',
  reset: 'Reset',
  loading: 'Memuat data…',
  loadError: 'Gagal memuat data.',
  refreshError: 'Perubahan tersimpan, tetapi daftar belum berhasil diperbarui.',
  reload: 'Muat ulang',
  prevPage: 'Sebelumnya',
  nextPage: 'Berikutnya',
  pageSizeLabel: 'Baris per halaman',
  rangeSummary: 'Menampilkan {start}-{end} dari {total}',
  rangeEmpty: 'Menampilkan 0 dari 0',
  booleanTrue: 'Ya',
  booleanFalse: 'Tidak',
  emptyValue: '-',
  finishEditHint: 'Simpan atau batalkan perubahan aktif terlebih dahulu.',
  useServerData: 'Gunakan data server',
  reviewDraft: 'Tinjau draf',
  conflictInitial: 'Nilai awal',
  conflictDraft: 'Draf Anda',
  conflictServer: 'Versi server',
  unknownStatus: 'Status simpan belum diketahui.',
  checkStatus: 'Periksa status',
  discardDraft: 'Lepas draf',
  valueMatchesServer: 'Nilai sesuai server',
  forbidden: 'Sesi berakhir atau Anda tidak memiliki izin untuk aksi ini.',
  missing: 'Baris tidak ditemukan.',
  required: 'Wajib diisi.',
  invalidNumber: 'Masukkan angka yang valid.',
  minValue: 'Nilai minimal {min}.',
  maxValue: 'Nilai maksimal {max}.',
  invalidDate: 'Gunakan tanggal kalender valid (YYYY-MM-DD).',
  invalidOption: 'Pilih salah satu opsi yang tersedia.',
  invalidBoolean: 'Pilih Ya atau Tidak.',
  sortAscending: 'Urutkan naik',
  sortDescending: 'Urutkan turun',
  editorLabel: '{column} untuk baris {id}',
  pageInfo: 'Halaman {page} dari {totalPages}',
  missingFromPageHint: 'Baris tidak tampil di halaman ini. Muat ulang atau lepas draf.',
  addRow: '+ Tambah baris',
  deleteRow: 'Hapus',
  confirmDelete: 'Yakin?',
  actionsColumn: 'Aksi',
  rowAdded: 'Baris baru ditambahkan',
  rowDeleted: 'Baris dihapus',
  exportCsv: 'Ekspor CSV',
  copiedCells: '{count} sel disalin',
  pastedSummary: '{applied} sel ditempel ({skipped} dilewati)',
  pasteLimitExceeded: 'Batas tempel maksimal {max} sel dalam sekali aksi.',
})

export function resolveMessages(
  overrides?: Readonly<Record<string, string>>,
): MessageCatalog {
  const result: MessageCatalog = { ...DEFAULT_MESSAGES }
  if (!overrides) {
    return result
  }
  for (const key of Object.keys(DEFAULT_MESSAGES) as Array<keyof MessageCatalog>) {
    if (Object.prototype.hasOwnProperty.call(overrides, key)) {
      const val = overrides[key]
      if (typeof val === 'string') {
        result[key] = val
      }
    }
  }
  return result
}

export function interpolateMessage(
  template: string,
  vars: Record<string, string | number>,
): string {
  return template.replace(/\{(\w+)\}/g, (_match, key: string) => {
    return Object.prototype.hasOwnProperty.call(vars, key) ? String(vars[key]) : `{${key}}`
  })
}
