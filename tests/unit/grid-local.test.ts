import { afterEach, describe, expect, it, vi } from 'vitest'
import { FlexiGrid } from '../../src/index'
import { CANONICAL_PRODUCTS, createSyntheticProducts, PRODUCT_COLUMNS } from '../fixtures/products'

function createContainer(id: string): HTMLDivElement {
  const el = document.createElement('div')
  el.id = id
  document.body.append(el)
  return el
}

afterEach(() => {
  document.body.innerHTML = ''
})

describe('FlexiGrid local DOM integration (T01, T02, T03, T04, T05, T06, T09, T12)', () => {
  it('T01: mounts two independent grids and rejects invalid targets without mutating DOM', () => {
    const el1 = createContainer('g1')
    const el2 = createContainer('g2')

    const grid1 = new FlexiGrid('#g1', {
      label: 'Grid 1',
      columns: PRODUCT_COLUMNS,
      data: CANONICAL_PRODUCTS,
    })
    const grid2 = new FlexiGrid('#g2', {
      label: 'Grid 2',
      columns: PRODUCT_COLUMNS,
      data: CANONICAL_PRODUCTS,
    })

    expect(el1.querySelectorAll('tbody tr')).toHaveLength(2)
    expect(el2.querySelectorAll('tbody tr')).toHaveLength(2)

    // Ambiguous selector rejected without mutating DOM
    const dupA = document.createElement('div')
    dupA.className = 'ambiguous'
    const dupB = document.createElement('div')
    dupB.className = 'ambiguous'
    document.body.append(dupA, dupB)
    expect(() =>
      new FlexiGrid('.ambiguous', {
        label: 'Bad',
        columns: PRODUCT_COLUMNS,
        data: CANONICAL_PRODUCTS,
      }),
    ).toThrow()
    expect(dupA.childNodes).toHaveLength(0)
    expect(dupB.childNodes).toHaveLength(0)

    // Non-empty target rejected without mutating DOM
    const nonEmpty = createContainer('non-empty')
    nonEmpty.textContent = 'existing'
    expect(() =>
      new FlexiGrid('#non-empty', {
        label: 'Bad',
        columns: PRODUCT_COLUMNS,
        data: CANONICAL_PRODUCTS,
      }),
    ).toThrow()
    expect(nonEmpty.textContent).toBe('existing')

    grid1.destroy()
    grid2.destroy()
  })

  it('T02: renders formatted values and isolates getRows() copies from source and grid', () => {
    const el = createContainer('g-t02')
    const source = CANONICAL_PRODUCTS.map((r) => ({ ...r }))
    const grid = new FlexiGrid(el, {
      label: 'Daftar produk',
      columns: PRODUCT_COLUMNS,
      data: source,
    })

    const priceCell = el.querySelector('td[data-fg-row-id="P-01"][data-fg-field="price"]')
    expect(priceCell?.textContent).toMatch(/Rp\s?65\.000/)

    const copy = grid.getRows()
    if (copy[0]) {
      copy[0]['qty'] = 999
    }
    expect(grid.getRows()[0]?.['qty']).toBe(10)
    expect(source[0]?.['qty']).toBe(10)

    grid.destroy()
  })

  it('T03: edits qty 10 -> 12 with double Enter + blur producing exactly 1 change; Escape/no-op/locked id produce 0 changes', () => {
    const el = createContainer('g-t03')
    const grid = new FlexiGrid(el, {
      label: 'Daftar produk',
      columns: PRODUCT_COLUMNS,
      data: CANONICAL_PRODUCTS,
    })
    const onChange = vi.fn()
    grid.on('change', onChange)

    // Locked ID cell cannot open editor
    const idCell = el.querySelector<HTMLTableCellElement>('td[data-fg-row-id="P-01"][data-fg-field="id"]')
    idCell?.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))
    expect(el.querySelector('.fg-editor')).toBeNull()

    // Open qty cell editor via dblclick
    const qtyCell = el.querySelector<HTMLTableCellElement>('td[data-fg-row-id="P-01"][data-fg-field="qty"]')
    qtyCell?.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))
    const input = el.querySelector<HTMLInputElement>('.fg-editor-input')
    expect(input).not.toBeNull()
    if (!input) throw new Error('Expected editor input')

    input.value = '12'
    input.dispatchEvent(new Event('input', { bubbles: true }))
    // Press Enter twice + blur
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    input.dispatchEvent(new FocusEvent('blur', { bubbles: true }))

    expect(onChange).toHaveBeenCalledTimes(1)
    expect(onChange).toHaveBeenCalledWith({
      id: 'P-01',
      field: 'qty',
      previous: 10,
      value: 12,
    })
    expect(grid.getRows()[0]?.['qty']).toBe(12)

    // Escape discards draft with 0 changes
    const qtyCell2 = el.querySelector<HTMLTableCellElement>('td[data-fg-row-id="P-01"][data-fg-field="qty"]')
    qtyCell2?.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))
    const input2 = el.querySelector<HTMLInputElement>('.fg-editor-input')
    if (input2) {
      input2.value = '99'
      input2.dispatchEvent(new Event('input', { bubbles: true }))
      input2.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    }
    expect(onChange).toHaveBeenCalledTimes(1)
    expect(grid.getRows()[0]?.['qty']).toBe(12)

    // Unchanged value produces 0 changes
    const qtyCell3 = el.querySelector<HTMLTableCellElement>('td[data-fg-row-id="P-01"][data-fg-field="qty"]')
    qtyCell3?.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))
    const input3 = el.querySelector<HTMLInputElement>('.fg-editor-input')
    input3?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    expect(onChange).toHaveBeenCalledTimes(1)

    grid.destroy()
  })

  it('T04: preserves invalid draft with aria-invalid/aria-describedby and accepts leap date 2024-02-29', () => {
    const el = createContainer('g-t04')
    const grid = new FlexiGrid(el, {
      label: 'Produk tanggal',
      columns: [
        { field: 'id', title: 'Kode', type: 'text' },
        { field: 'qty', title: 'Jumlah', type: 'number', editable: true, min: 0, required: true },
        { field: 'restock', title: 'Restok', type: 'date', editable: true },
      ],
      data: [{ id: 'D-01', qty: 5, restock: null }],
    })
    const onChange = vi.fn()
    grid.on('change', onChange)

    // Invalid negative qty
    const qtyCell = el.querySelector<HTMLTableCellElement>('td[data-fg-row-id="D-01"][data-fg-field="qty"]')
    qtyCell?.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))
    let input = el.querySelector<HTMLInputElement>('.fg-editor-input')
    if (!input) throw new Error('Expected input')
    input.value = '-1'
    input.dispatchEvent(new Event('input', { bubbles: true }))
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))

    input = el.querySelector<HTMLInputElement>('.fg-editor-input')
    expect(input?.value).toBe('-1')
    expect(input?.getAttribute('aria-invalid')).toBe('true')
    const errId = input?.getAttribute('aria-describedby')
    expect(errId).toBeTruthy()
    expect(el.querySelector(`#${errId}`)?.textContent).toContain('0')
    expect(onChange).toHaveBeenCalledTimes(0)

    // Cancel and test invalid date 2025-02-29 then valid 2024-02-29
    input?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    const dateCell = el.querySelector<HTMLTableCellElement>('td[data-fg-row-id="D-01"][data-fg-field="restock"]')
    dateCell?.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))
    let dateInput = el.querySelector<HTMLInputElement>('.fg-editor-input')
    if (!dateInput) throw new Error('Expected date input')
    dateInput.value = '2025-02-29'
    dateInput.dispatchEvent(new Event('input', { bubbles: true }))
    dateInput.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))

    dateInput = el.querySelector<HTMLInputElement>('.fg-editor-input')
    expect(dateInput?.value).toBe('2025-02-29')
    expect(dateInput?.getAttribute('aria-invalid')).toBe('true')
    expect(onChange).toHaveBeenCalledTimes(0)

    if (dateInput) {
      dateInput.value = '2024-02-29'
      dateInput.dispatchEvent(new Event('input', { bubbles: true }))
      dateInput.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    }
    expect(onChange).toHaveBeenCalledTimes(1)
    expect(grid.getRows()[0]?.['restock']).toBe('2024-02-29')

    grid.destroy()
  })

  it('T05: supports keyboard navigation (arrows, Home, End, F2) and ignores Enter during IME composition', () => {
    const el = createContainer('g-t05')
    const grid = new FlexiGrid(el, {
      label: 'Daftar produk',
      columns: PRODUCT_COLUMNS,
      data: CANONICAL_PRODUCTS,
    })

    const firstCell = el.querySelector<HTMLTableCellElement>('td[data-fg-row-id="P-01"][data-fg-field="id"]')
    firstCell?.focus()
    firstCell?.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }))

    const nameCell = el.querySelector<HTMLTableCellElement>('td[data-fg-row-id="P-01"][data-fg-field="name"]')
    expect(nameCell?.tabIndex).toBe(0)

    // Open editor via F2
    nameCell?.dispatchEvent(new KeyboardEvent('keydown', { key: 'F2', bubbles: true }))
    const input = el.querySelector<HTMLInputElement>('.fg-editor-input')
    expect(input).not.toBeNull()

    // IME composition should NOT commit on Enter
    input?.dispatchEvent(new Event('compositionstart', { bubbles: true }))
    if (input) {
      input.value = 'Kertas A4 Baru'
      input.dispatchEvent(new Event('input', { bubbles: true }))
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    }
    // Still in editor!
    expect(el.querySelector('.fg-editor')).not.toBeNull()
    input?.dispatchEvent(new Event('compositionend', { bubbles: true }))
    input?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    expect(el.querySelector('.fg-editor')).toBeNull()
    expect(grid.getRows()[0]?.['name']).toBe('Kertas A4 Baru')

    // Excel-style direct click and commit-on-blur (click away saves automatically)
    const qtyCell = el.querySelector<HTMLTableCellElement>('td[data-fg-row-id="P-01"][data-fg-field="qty"]')
    qtyCell?.click()
    const directInput = el.querySelector<HTMLInputElement>('.fg-editor-input')
    expect(directInput).not.toBeNull()
    expect(el.querySelector('[data-fg-action="save"]')).toBeNull()
    expect(el.querySelector('[data-fg-action="cancel"]')).toBeNull()
    if (directInput) {
      directInput.value = '18'
      directInput.dispatchEvent(new Event('input', { bubbles: true }))
      directInput.dispatchEvent(new FocusEvent('focusout', { bubbles: true, relatedTarget: null }))
    }
    expect(grid.getRows()[0]?.['qty']).toBe(18)

    // Type-to-edit on focused cell starts editing immediately with typed key
    const focusedQty = el.querySelector<HTMLTableCellElement>('td[data-fg-row-id="P-01"][data-fg-field="qty"]')
    focusedQty?.dispatchEvent(new KeyboardEvent('keydown', { key: '7', bubbles: true }))
    const typedInput = el.querySelector<HTMLInputElement>('.fg-editor-input')
    expect(typedInput?.value).toBe('7')
    typedInput?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    expect(grid.getRows()[0]?.['qty']).toBe(7)

    // Ctrl+Z undoes last local edit (7 -> 18) and Ctrl+Y redoes (18 -> 7)
    const root = el.querySelector('.fg-grid')
    root?.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, bubbles: true }))
    expect(grid.getRows()[0]?.['qty']).toBe(18)
    root?.dispatchEvent(new KeyboardEvent('keydown', { key: 'y', ctrlKey: true, bubbles: true }))
    expect(grid.getRows()[0]?.['qty']).toBe(7)

    grid.destroy()
  })

  it('T06: handles 51 rows, pagination, sort, and editing a row that changes sort position', () => {
    const el = createContainer('g-t06')
    const grid = new FlexiGrid(el, {
      label: 'Daftar produk',
      columns: PRODUCT_COLUMNS,
      data: createSyntheticProducts(51),
      pageSize: 25,
    })

    expect(grid.getRows()).toHaveLength(25)
    const nextBtn = Array.from(el.querySelectorAll('button')).find((b) => b.textContent === 'Berikutnya')
    nextBtn?.click()
    nextBtn?.click()
    expect(grid.getRows()).toHaveLength(1)
    expect(grid.getRows()[0]?.id).toBe('P-0051')

    // Sort by qty asc -> returns to page 1
    const qtySortBtn = el.querySelector<HTMLButtonElement>('button[data-fg-sort="qty"]')
    qtySortBtn?.click()
    const firstRowId = grid.getRows()[0]?.id
    expect(firstRowId).toBeTruthy()
    if (!firstRowId) throw new Error('Expected row')

    // Edit qty to 999 so row moves off page 1
    const cell = el.querySelector<HTMLTableCellElement>(`td[data-fg-row-id="${firstRowId}"][data-fg-field="qty"]`)
    cell?.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))
    const input = el.querySelector<HTMLInputElement>('.fg-editor-input')
    if (input) {
      input.value = '999'
      input.dispatchEvent(new Event('input', { bubbles: true }))
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    }
    // Row moved off page 1, and active cell focus falls back sensibly on page 1
    expect(grid.getRows().some((r) => r.id === firstRowId)).toBe(false)
    expect(el.querySelector('td[tabindex="0"]')).not.toBeNull()

    grid.destroy()
  })

  it('T09: destroy twice and remount 50 times without leftover DOM or duplicate listeners', () => {
    const el = createContainer('g-t09')
    for (let i = 0; i < 50; i++) {
      const grid = new FlexiGrid(el, {
        label: 'Daftar produk',
        columns: PRODUCT_COLUMNS,
        data: CANONICAL_PRODUCTS,
      })
      grid.destroy()
      grid.destroy() // idempotent second call
      expect(() => grid.getRows()).toThrow()
      expect(el.childNodes).toHaveLength(0)
    }
  })

  it('T12: renders HTML markup literally without injecting DOM nodes', () => {
    const el = createContainer('g-t12-xss')
    const payload = '<img src=x onerror=alert(1)><b>bold</b>'
    const grid = new FlexiGrid(el, {
      label: 'Uji XSS',
      columns: PRODUCT_COLUMNS,
      data: [{ id: 'X-01', name: payload, price: 1000, qty: 1, status: 'Tersedia', active: true }],
    })

    expect(el.querySelector('img')).toBeNull()
    expect(el.querySelector('b')).toBeNull()
    const nameCell = el.querySelector('td[data-fg-row-id="X-01"][data-fg-field="name"]')
    expect(nameCell?.textContent).toBe(payload)

    grid.destroy()
  })
})
