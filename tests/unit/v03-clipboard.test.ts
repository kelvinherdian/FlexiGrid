import { afterEach, describe, expect, it } from 'vitest'
import { escapeCsvCell, parseTsvClipboard } from '../../src/core/clipboard'
import { FlexiGrid } from '../../src/index'
import { CANONICAL_PRODUCTS, PRODUCT_COLUMNS } from '../fixtures/products'

function createContainer(id: string): HTMLDivElement {
  const el = document.createElement('div')
  el.id = id
  document.body.append(el)
  return el
}

afterEach(() => {
  document.body.innerHTML = ''
})

describe('FlexiGrid 0.3 clipboard, range selection, and safe CSV export', () => {
  it('neutralizes spreadsheet formula injection in CSV export (SECURITY.md)', () => {
    expect(escapeCsvCell('=SUM(A1:A5)')).toBe("'=SUM(A1:A5)")
    expect(escapeCsvCell('+cmd|calc')).toBe("'+cmd|calc")
    expect(escapeCsvCell('-2+3')).toBe("'-2+3")
    expect(escapeCsvCell('@IMPORTXML')).toBe("'@IMPORTXML")
    expect(escapeCsvCell('Kertas, "A4"')).toBe('"Kertas, ""A4"""')
    expect(escapeCsvCell(65000)).toBe('65000')
    expect(escapeCsvCell(null)).toBe('')
  })

  it('parses TSV clipboard text, validates pasted cells, skips invalid/locked cells, and supports single-step batch Undo', () => {
    expect(parseTsvClipboard('A\t10\r\nB\t20\r\n')).toEqual([
      ['A', '10'],
      ['B', '20'],
    ])

    const el = createContainer('v03-paste')
    const grid = new FlexiGrid(el, {
      label: 'Produk 0.3',
      columns: PRODUCT_COLUMNS,
      data: CANONICAL_PRODUCTS,
      allowExport: true,
    })

    // Focus P-01 name cell via Shift+Click so paste starts at (row 0, col 1 = name)
    const nameCell = el.querySelector<HTMLTableCellElement>('td[data-fg-row-id="P-01"][data-fg-field="name"]')
    nameCell?.dispatchEvent(new MouseEvent('click', { bubbles: true, shiftKey: true }))

    // Paste 2 rows x 3 cols: second row has invalid negative qty (-5) which must be skipped!
    const result = grid.pasteTsv('Kertas F4\t72000\t18\nTinta warna\t145000\t-5')
    expect(result.applied).toBe(5)
    expect(result.skipped).toBe(1)

    const afterPaste = grid.getRows()
    expect(afterPaste[0]?.['name']).toBe('Kertas F4')
    expect(afterPaste[0]?.['price']).toBe(72000)
    expect(afterPaste[0]?.['qty']).toBe(18)
    expect(afterPaste[1]?.['name']).toBe('Tinta warna')
    expect(afterPaste[1]?.['price']).toBe(145000)
    expect(afterPaste[1]?.['qty']).toBe(4) // invalid -5 was rejected!

    // Single Ctrl+Z undoes the entire pasted batch
    const root = el.querySelector('.fg-grid')
    root?.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, bubbles: true }))
    expect(grid.getRows()[0]?.['name']).toBe('Kertas A4')
    expect(grid.getRows()[1]?.['name']).toBe('Tinta hitam')

    // Export CSV contains headers and rows
    const csv = grid.exportCsv()
    expect(csv).toContain('Kode,Nama produk,Harga satuan,Jumlah,Status,Aktif')
    expect(csv).toContain('P-01,Kertas A4,65000,10,Tersedia,true')

    grid.destroy()
  })
})
