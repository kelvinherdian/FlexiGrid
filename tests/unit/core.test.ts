import { describe, expect, it } from 'vitest'
import { formatCellValue } from '../../src/core/format'
import { DEFAULT_MESSAGES } from '../../src/core/messages'
import { runLocalQuery } from '../../src/core/query'
import { isValidCalendarDate, normalizeOptions } from '../../src/core/schema'
import { parseEditorInput, validateCellValue } from '../../src/core/validate'
import { CANONICAL_PRODUCTS, createSyntheticProducts, PRODUCT_COLUMNS } from '../fixtures/products'

describe('Core schema & security (T01)', () => {
  it('rejects forbidden field names and nested paths', () => {
    for (const badField of ['__proto__', 'prototype', 'constructor', 'a.b', 'items[0]', '']) {
      expect(() =>
        normalizeOptions({
          label: 'Daftar produk',
          columns: [{ field: badField, title: 'Bad', type: 'text' }],
          data: [],
        }),
      ).toThrow()
    }
  })

  it('rejects duplicate row IDs and empty IDs', () => {
    expect(() =>
      normalizeOptions({
        label: 'Daftar produk',
        columns: PRODUCT_COLUMNS,
        data: [
          { id: 'P-01', name: 'A', price: 1000, qty: 1, status: 'Tersedia', active: true },
          { id: 'P-01', name: 'B', price: 2000, qty: 2, status: 'Tersedia', active: true },
        ],
      }),
    ).toThrow(/Duplicate row id/)

    expect(() =>
      normalizeOptions({
        label: 'Daftar produk',
        columns: PRODUCT_COLUMNS,
        data: [{ id: '   ', name: 'A', price: 1000, qty: 1, status: 'Tersedia', active: true }],
      }),
    ).toThrow()
  })

  it('rejects ambiguous data + adapter or neither', () => {
    const adapter = {
      load: async () => ({ rows: [], total: 0 }),
      update: async () => ({ id: 'P-01', version: '1' }),
    }
    expect(() =>
      normalizeOptions({
        label: 'Daftar produk',
        columns: PRODUCT_COLUMNS,
        data: CANONICAL_PRODUCTS,
        adapter,
      }),
    ).toThrow(/exactly one/)

    expect(() =>
      normalizeOptions({
        label: 'Daftar produk',
        columns: PRODUCT_COLUMNS,
      }),
    ).toThrow(/exactly one/)
  })

  it('locks id and version columns even if editable: true is passed', () => {
    const normalized = normalizeOptions({
      label: 'Daftar produk',
      columns: [
        { field: 'id', title: 'Kode', type: 'text', editable: true },
        { field: 'version', title: 'Versi', type: 'text', editable: true },
      ],
      data: [{ id: 'P-01', version: '1' }],
    })
    expect(normalized.columnMap.get('id')?.editable).toBe(false)
    expect(normalized.columnMap.get('version')?.editable).toBe(false)
  })
})

describe('Core formatting & validation (T02, T04)', () => {
  it('formats IDR currency, zero, false, null, and dates accurately', () => {
    const normalized = normalizeOptions({
      label: 'Daftar produk',
      columns: [
        ...PRODUCT_COLUMNS,
        { field: 'restock', title: 'Restok', type: 'date', editable: true },
      ],
      data: [],
    })

    const priceCol = normalized.columnMap.get('price')
    const qtyCol = normalized.columnMap.get('qty')
    const activeCol = normalized.columnMap.get('active')
    const restockCol = normalized.columnMap.get('restock')

    expect(priceCol && formatCellValue(priceCol, 65000, 'id-ID', DEFAULT_MESSAGES)).toMatch(/Rp\s?65\.000/)
    expect(qtyCol && formatCellValue(qtyCol, 0, 'id-ID', DEFAULT_MESSAGES)).toBe('0')
    expect(activeCol && formatCellValue(activeCol, false, 'id-ID', DEFAULT_MESSAGES)).toBe('Tidak')
    expect(restockCol && formatCellValue(restockCol, null, 'id-ID', DEFAULT_MESSAGES)).toBe('-')
    expect(restockCol && formatCellValue(restockCol, '2024-02-29', 'id-ID', DEFAULT_MESSAGES)).toBe('2024-02-29')
  })

  it('validates leap years, min/max numbers, non-finite inputs, and illegal select options', () => {
    expect(isValidCalendarDate('2024-02-29')).toBe(true)
    expect(isValidCalendarDate('2025-02-29')).toBe(false)
    expect(isValidCalendarDate('2025-13-01')).toBe(false)

    const normalized = normalizeOptions({
      label: 'Daftar produk',
      columns: PRODUCT_COLUMNS,
      data: CANONICAL_PRODUCTS,
    })

    const qtyCol = normalized.columnMap.get('qty')
    const statusCol = normalized.columnMap.get('status')
    const row = normalized.initialRows[0]
    if (!qtyCol || !statusCol || !row) throw new Error('Missing fixture')

    expect(parseEditorInput(qtyCol, 'Infinity', DEFAULT_MESSAGES).ok).toBe(false)
    expect(parseEditorInput(qtyCol, 'NaN', DEFAULT_MESSAGES).ok).toBe(false)
    expect(parseEditorInput(qtyCol, '1.000.000', DEFAULT_MESSAGES).ok).toBe(false)

    expect(validateCellValue(qtyCol, -1, row, normalized.columns, DEFAULT_MESSAGES)).not.toBeNull()
    expect(validateCellValue(qtyCol, 12, row, normalized.columns, DEFAULT_MESSAGES)).toBeNull()
    expect(validateCellValue(statusCol, 'Ilegal', row, normalized.columns, DEFAULT_MESSAGES)).not.toBeNull()
    expect(validateCellValue(statusCol, 'Terbatas', row, normalized.columns, DEFAULT_MESSAGES)).toBeNull()
  })
})

describe('Core local query engine (T06)', () => {
  it('paginates 51 rows at pageSize 25 with 1 row on page 3 and stable sorts ties', () => {
    const rows = createSyntheticProducts(51)
    const normalized = normalizeOptions({
      label: 'Daftar produk',
      columns: PRODUCT_COLUMNS,
      data: rows,
    })

    const page3 = runLocalQuery(
      normalized.initialRows,
      normalized.columns,
      normalized.columnMap,
      { page: 3, pageSize: 25, search: '' },
      'id-ID',
    )
    expect(page3.total).toBe(51)
    expect(page3.totalPages).toBe(3)
    expect(page3.rows).toHaveLength(1)
    expect(page3.rows[0]?.id).toBe('P-0051')

    // Stable sort on tied price preserves original insertion order
    const sorted = runLocalQuery(
      normalized.initialRows,
      normalized.columns,
      normalized.columnMap,
      { page: 1, pageSize: 10, search: '', sort: { field: 'price', direction: 'asc' } },
      'id-ID',
    )
    expect(sorted.rows.slice(0, 5).map((r) => r.id)).toEqual([
      'P-0001',
      'P-0002',
      'P-0003',
      'P-0004',
      'P-0005',
    ])
  })
})
