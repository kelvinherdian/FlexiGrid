import { afterEach, describe, expect, it } from 'vitest'
import { FlexiGrid } from '../../src/index'
import { createSyntheticProducts, PRODUCT_COLUMNS } from '../fixtures/products'

afterEach(() => {
  document.body.innerHTML = ''
})

describe('Local 10,000-row synthetic performance sanity (T11)', () => {
  it('mounts, sorts, and edits 10,000 rows locally within practical bounds', () => {
    const rows = createSyntheticProducts(10_000)
    const el = document.createElement('div')
    document.body.append(el)

    const t0 = performance.now()
    const grid = new FlexiGrid(el, {
      label: 'Uji 10k baris',
      columns: PRODUCT_COLUMNS,
      data: rows,
      pageSize: 25,
    })
    const mountMs = performance.now() - t0

    expect(grid.getRows()).toHaveLength(25)

    const t1 = performance.now()
    const sortBtn = el.querySelector<HTMLButtonElement>('button[data-fg-sort="price"]')
    sortBtn?.click()
    const sortMs = performance.now() - t1

    const firstRowId = grid.getRows()[0]?.id
    expect(firstRowId).toBeTruthy()

    const t2 = performance.now()
    const cell = el.querySelector<HTMLTableCellElement>(
      `td[data-fg-row-id="${firstRowId}"][data-fg-field="qty"]`,
    )
    cell?.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))
    const input = el.querySelector<HTMLInputElement>('.fg-editor-input')
    if (input) {
      input.value = '42'
      input.dispatchEvent(new Event('input', { bubbles: true }))
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    }
    const editMs = performance.now() - t2

    expect(grid.getRows()[0]?.['qty']).toBe(42)
    expect(mountMs).toBeLessThan(3000)
    expect(sortMs).toBeLessThan(2000)
    expect(editMs).toBeLessThan(2000)

    grid.destroy()
  })
})
