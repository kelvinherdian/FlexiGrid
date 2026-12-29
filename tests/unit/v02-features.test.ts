import { afterEach, describe, expect, it, vi } from 'vitest'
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

describe('FlexiGrid 0.2 features (addRow, deleteRow, moveColumn, fromTable)', () => {
  it('adds a new row with toolbar button and deletes with confirmation + focus recovery', async () => {
    const el = createContainer('v02-crud')
    const grid = new FlexiGrid(el, {
      label: 'Produk 0.2',
      columns: PRODUCT_COLUMNS,
      data: CANONICAL_PRODUCTS,
      allowAdd: true,
      allowDelete: true,
    })

    const onAdd = vi.fn()
    const onDelete = vi.fn()
    grid.on('add', onAdd)
    grid.on('delete', onDelete)

    // Add row via programmatic API
    const created = await grid.addRow()
    expect(onAdd).toHaveBeenCalledTimes(1)
    expect(grid.getRows()).toHaveLength(3)
    expect(grid.getRows()[0]?.id).toBe(created.id)

    // Cancel active edit on newly added row before deleting
    el.querySelector<HTMLInputElement>('.fg-editor-input')
      ?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))

    // Click Hapus -> shows inline confirmation ("Yakin?") without deleting yet
    const askBtn = el.querySelector<HTMLButtonElement>(
      `button[data-fg-delete-action="ask"][data-fg-row-id="${created.id}"]`,
    )
    askBtn?.click()
    expect(grid.getRows()).toHaveLength(3)

    // Confirm delete
    const confirmBtn = el.querySelector<HTMLButtonElement>(
      `button[data-fg-delete-action="confirm"][data-fg-row-id="${created.id}"]`,
    )
    confirmBtn?.click()
    await Promise.resolve()

    expect(onDelete).toHaveBeenCalledTimes(1)
    expect(grid.getRows()).toHaveLength(2)
    expect(el.querySelector('td[tabindex="0"]')).not.toBeNull()

    // F2 regression: editing then deleting a row, then pressing Ctrl+Z must not throw
    const qtyCell = el.querySelector<HTMLTableCellElement>('td[data-fg-row-id="P-01"][data-fg-field="qty"]')
    qtyCell?.click()
    const input = el.querySelector<HTMLInputElement>('.fg-editor-input')
    if (input) {
      input.value = '55'
      input.dispatchEvent(new Event('input', { bubbles: true }))
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    }
    await grid.deleteRow('P-01')
    expect(() => {
      el.querySelector('.fg-grid')?.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, bubbles: true }),
      )
    }).not.toThrow()

    grid.destroy()
  })

  it('reorders columns cleanly while preserving cell identity by (id, field)', () => {
    const el = createContainer('v02-reorder')
    const grid = new FlexiGrid(el, {
      label: 'Produk',
      columns: PRODUCT_COLUMNS,
      data: CANONICAL_PRODUCTS,
    })

    grid.moveColumn('qty', 'name')
    const headers = Array.from(el.querySelectorAll('thead th button[data-fg-sort]')).map(
      (b) => (b as HTMLButtonElement).dataset['fgSort'],
    )
    expect(headers[1]).toBe('qty')
    expect(headers[2]).toBe('name')

    // Editing moved qty column still updates qty on P-01
    const qtyCell = el.querySelector<HTMLTableCellElement>('td[data-fg-row-id="P-01"][data-fg-field="qty"]')
    qtyCell?.click()
    const input = el.querySelector<HTMLInputElement>('.fg-editor-input')
    if (input) {
      input.value = '25'
      input.dispatchEvent(new Event('input', { bubbles: true }))
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    }
    expect(grid.getRows()[0]?.['qty']).toBe(25)

    grid.destroy()
  })

  it('imports a flat HTML <table> via FlexiGrid.fromTable and rejects colspan/rowspan tables', () => {
    const table = document.createElement('table')
    table.id = 'legacy-tbl'
    table.innerHTML = `
      <caption>Gudang</caption>
      <thead><tr><th>Kode</th><th>Kota</th></tr></thead>
      <tbody>
        <tr><td>G-1</td><td>Jakarta</td></tr>
        <tr><td>G-2</td><td>Bandung</td></tr>
      </tbody>
    `
    document.body.append(table)

    const grid = FlexiGrid.fromTable('#legacy-tbl')
    expect(document.getElementById('legacy-tbl')).toBeNull()
    expect(grid.getRows()).toEqual([
      { id: 'G-1', kota: 'Jakarta' },
      { id: 'G-2', kota: 'Bandung' },
    ])
    grid.destroy()

    // Reject colspan table with clear diagnostic
    const badTable = document.createElement('table')
    badTable.id = 'bad-tbl'
    badTable.innerHTML = `
      <thead><tr><th colspan="2">Gabungan</th></tr></thead>
      <tbody><tr><td>A</td><td>B</td></tr></tbody>
    `
    document.body.append(badTable)
    expect(() => FlexiGrid.fromTable(badTable)).toThrow(/colspan=2/)
  })
})
