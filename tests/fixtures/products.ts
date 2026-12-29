import type { Column, RemoteRow, Row } from '../../src/types'

export const PRODUCT_COLUMNS: readonly Column[] = [
  { field: 'id', title: 'Kode', type: 'text' },
  { field: 'name', title: 'Nama produk', type: 'text', editable: true, required: true },
  { field: 'price', title: 'Harga satuan', type: 'currency', currency: 'IDR', editable: true, min: 0 },
  { field: 'qty', title: 'Jumlah', type: 'number', editable: true, min: 0, required: true },
  { field: 'status', title: 'Status', type: 'select', editable: true, options: ['Tersedia', 'Terbatas'] },
  { field: 'active', title: 'Aktif', type: 'checkbox', editable: true, required: true },
]

export const CANONICAL_PRODUCTS: readonly Row[] = [
  { id: 'P-01', name: 'Kertas A4', price: 65000, qty: 10, status: 'Tersedia', active: true },
  { id: 'P-02', name: 'Tinta hitam', price: 120000, qty: 4, status: 'Terbatas', active: true },
]

export const CANONICAL_REMOTE_PRODUCTS: readonly RemoteRow[] = [
  { id: 'P-01', version: '7', name: 'Kertas A4', price: 65000, qty: 10, status: 'Tersedia', active: true },
  { id: 'P-02', version: '7', name: 'Tinta hitam', price: 120000, qty: 4, status: 'Terbatas', active: true },
]

export function createSyntheticProducts(count: number): Row[] {
  const rows: Row[] = []
  for (let i = 1; i <= count; i++) {
    const id = `P-${String(i).padStart(4, '0')}`
    rows.push({
      id,
      name: `Produk ${i}`,
      // Deliberate tied prices every 5 rows to test stable sort
      price: (Math.floor((i - 1) / 5) + 1) * 10000,
      qty: i % 20,
      status: i % 2 === 0 ? 'Terbatas' : 'Tersedia',
      active: i % 3 !== 0,
    })
  }
  return rows
}
