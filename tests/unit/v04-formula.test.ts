import { afterEach, describe, expect, it } from 'vitest'
import { evaluateFormula } from '../../src/core/formula'
import { FlexiGrid } from '../../src/index'

function createContainer(id: string): HTMLDivElement {
  const el = document.createElement('div')
  el.id = id
  document.body.append(el)
  return el
}

afterEach(() => {
  document.body.innerHTML = ''
})

describe('Safe formula engine, conditional formatting, and summary footer', () => {
  it('evaluates arithmetic, parentheses, and whitelisted functions without eval, and handles divide-by-zero', () => {
    const row = { id: 'R-1', price: 65000, qty: 3, zero: 0 }
    expect(evaluateFormula('price * qty', row)).toBe(195000)
    expect(evaluateFormula('ROUND(price * qty * 0.11, 0)', row)).toBe(21450)
    expect(evaluateFormula('IF(qty > 2, 100, 0)', row)).toBe(100)
    expect(evaluateFormula('MIN(10, qty, 5)', row)).toBe(3)
    expect(evaluateFormula('MAX(10, qty, 5)', row)).toBe(10)
    expect(evaluateFormula('ABS(-42)', row)).toBe(42)
    expect(evaluateFormula('price / zero', row)).toBeNull()
    expect(() => evaluateFormula('ALERT(1)', row)).toThrow(/Unsupported formula function/)
  })

  it('rejects circular formula dependencies before mounting DOM', () => {
    const el = createContainer('formula-cycle')
    expect(() =>
      new FlexiGrid(el, {
        label: 'Siklus',
        columns: [
          { field: 'id', title: 'Kode', type: 'text' },
          { field: 'a', title: 'A', type: 'number', formula: 'b + 1' },
          { field: 'b', title: 'B', type: 'number', formula: 'a + 1' },
        ],
        data: [{ id: '1' }],
      }),
    ).toThrow(/Circular formula dependency/)
    expect(el.childNodes).toHaveLength(0)
  })

  it('recalculates chained formulas, conditional highlights, and live summary footer on edit', () => {
    const el = createContainer('formula-live')
    const grid = new FlexiGrid(el, {
      label: 'Rekap',
      columns: [
        { field: 'id', title: 'Kode', type: 'text' },
        { field: 'price', title: 'Harga', type: 'currency', currency: 'IDR', editable: true, min: 0 },
        {
          field: 'qty',
          title: 'Qty',
          type: 'number',
          editable: true,
          min: 0,
          summary: 'sum',
          highlight: (v) => (typeof v === 'number' && v <= 5 ? 'warning' : 'success'),
        },
        { field: 'subtotal', title: 'Subtotal', type: 'currency', currency: 'IDR', formula: 'price * qty', summary: 'sum' },
        { field: 'tax', title: 'PPN', type: 'currency', currency: 'IDR', formula: 'ROUND(subtotal * 0.11, 0)', summary: 'sum' },
      ],
      data: [
        { id: 'P-01', price: 10000, qty: 2 },
        { id: 'P-02', price: 50000, qty: 10 },
      ],
    })

    // Initial computed values
    expect(grid.getRows()[0]?.['subtotal']).toBe(20000)
    expect(grid.getRows()[0]?.['tax']).toBe(2200)
    expect(el.querySelector('td[data-fg-row-id="P-01"][data-fg-field="qty"]')?.classList.contains('fg-tone-warning')).toBe(true)
    expect(el.querySelector('td[data-fg-summary-field="qty"]')?.textContent).toBe('12')

    // Edit P-01 qty: 2 -> 10 => subtotal 100000, tax 11000, tone changes to success, summary qty = 20
    const qtyCell = el.querySelector<HTMLTableCellElement>('td[data-fg-row-id="P-01"][data-fg-field="qty"]')
    qtyCell?.click()
    const input = el.querySelector<HTMLInputElement>('.fg-editor-input')
    if (input) {
      input.value = '10'
      input.dispatchEvent(new Event('input', { bubbles: true }))
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    }

    expect(grid.getRows()[0]?.['subtotal']).toBe(100000)
    expect(grid.getRows()[0]?.['tax']).toBe(11000)
    expect(el.querySelector('td[data-fg-row-id="P-01"][data-fg-field="qty"]')?.classList.contains('fg-tone-success')).toBe(true)
    expect(el.querySelector('td[data-fg-summary-field="qty"]')?.textContent).toBe('20')

    grid.destroy()
  })

  it('computes formula columns automatically in remote/API mode (F1 regression)', async () => {
    const el = createContainer('formula-remote')
    const grid = new FlexiGrid(el, {
      label: 'Remote Formula',
      columns: [
        { field: 'id', title: 'Kode', type: 'text' },
        { field: 'price', title: 'Harga', type: 'currency', currency: 'IDR', editable: true },
        { field: 'qty', title: 'Qty', type: 'number', editable: true },
        { field: 'subtotal', title: 'Subtotal', type: 'currency', currency: 'IDR', formula: 'price * qty' },
      ],
      adapter: {
        async load() {
          return {
            rows: [{ id: 'R-1', version: '1', price: 25000, qty: 4 }],
            total: 1,
          }
        },
        async update() {
          return { id: 'R-1', version: '2', price: 25000, qty: 5 }
        },
      },
    })

    await new Promise((r) => setTimeout(r, 0))
    expect(grid.getRows()[0]?.['subtotal']).toBe(100000)

    grid.destroy()
  })
})
