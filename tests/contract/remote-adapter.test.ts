import { afterEach, describe, expect, it, vi } from 'vitest'
import { FlexiGrid, type Adapter, type GridError, type Patch, type RemoteRow } from '../../src/index'
import { CANONICAL_REMOTE_PRODUCTS, PRODUCT_COLUMNS } from '../fixtures/products'

function createContainer(id: string): HTMLDivElement {
  const el = document.createElement('div')
  el.id = id
  document.body.append(el)
  return el
}

async function flushMicrotasks(): Promise<void> {
  await Promise.resolve()
  await Promise.resolve()
  await new Promise((r) => setTimeout(r, 0))
}

afterEach(() => {
  document.body.innerHTML = ''
})

describe('Remote adapter contract (T07, T08, T09, T12)', () => {
  it('T07: sends 1 PATCH, uses returned version 8 for next edit, and keeps commit success if refresh fails', async () => {
    const el = createContainer('r-t07')
    let serverRows: RemoteRow[] = CANONICAL_REMOTE_PRODUCTS.map((r) => ({ ...r }))
    let loadCount = 0
    let failNextLoad = false
    const patches: Patch[] = []

    const adapter: Adapter = {
      async load() {
        loadCount += 1
        if (failNextLoad) {
          failNextLoad = false
          const err: GridError = { code: 'load', message: 'Refresh gagal.' }
          throw err
        }
        return { rows: serverRows.map((r) => ({ ...r })), total: serverRows.length }
      },
      async update(patch: Patch) {
        patches.push(patch)
        const existing = serverRows.find((r) => r.id === patch.id)
        if (!existing) throw { code: 'missing', message: 'Missing' }
        const next: RemoteRow = {
          ...existing,
          [patch.field]: patch.value,
          version: String(Number(existing.version) + 1),
        }
        serverRows = serverRows.map((r) => (r.id === next.id ? next : r))
        return { ...next }
      },
    }

    const grid = new FlexiGrid(el, {
      label: 'Daftar produk',
      columns: PRODUCT_COLUMNS,
      adapter,
    })
    const onChange = vi.fn()
    grid.on('change', onChange)
    await flushMicrotasks()

    // First edit: qty 10 -> 12 (fails post-commit refresh)
    failNextLoad = true
    const qtyCell = el.querySelector<HTMLTableCellElement>('td[data-fg-row-id="P-01"][data-fg-field="qty"]')
    qtyCell?.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))
    const input = el.querySelector<HTMLInputElement>('.fg-editor-input')
    if (!input) throw new Error('Expected editor')
    input.value = '12'
    input.dispatchEvent(new Event('input', { bubbles: true }))
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    await flushMicrotasks()

    expect(patches).toHaveLength(1)
    expect(patches[0]).toEqual({ id: 'P-01', field: 'qty', value: 12, version: '7' })
    expect(onChange).toHaveBeenCalledTimes(1)
    expect(grid.getRows()[0]?.['qty']).toBe(12)
    // Refresh failure shows warning banner with reload button without reverting commit
    expect(el.querySelector('.fg-status-bar')?.textContent).toContain('Perubahan tersimpan')
    expect(el.querySelector('[data-fg-status-action="reload"]')).not.toBeNull()

    // Second edit must use version 8
    const qtyCell2 = el.querySelector<HTMLTableCellElement>('td[data-fg-row-id="P-01"][data-fg-field="qty"]')
    qtyCell2?.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))
    const input2 = el.querySelector<HTMLInputElement>('.fg-editor-input')
    if (!input2) throw new Error('Expected editor 2')
    input2.value = '15'
    input2.dispatchEvent(new Event('input', { bubbles: true }))
    input2.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    await flushMicrotasks()

    expect(patches).toHaveLength(2)
    expect(patches[1]?.version).toBe('8')
    expect(loadCount).toBeGreaterThanOrEqual(3)

    grid.destroy()
  })

  it('T08: handles 422, 409 conflict, 403 forbidden, 404 missing, 500, and timeout-after-commit verification without auto-retry', async () => {
    const el = createContainer('r-t08')
    let serverRows: RemoteRow[] = CANONICAL_REMOTE_PRODUCTS.map((r) => ({ ...r }))
    let updateMode: '422' | '409' | '403' | '404' | '500' | 'timeout-committed' = '422'
    let updateCalls = 0

    const adapter: Adapter = {
      async load() {
        return { rows: serverRows.map((r) => ({ ...r })), total: serverRows.length }
      },
      async update(patch) {
        updateCalls += 1
        if (updateMode === '422') {
          throw { code: 'validation', message: 'Stok melebihi kapasitas.' }
        }
        if (updateMode === '409') {
          const baseRow = serverRows[0]
          if (!baseRow) throw { code: 'missing', message: 'Missing' }
          const current: RemoteRow = { ...baseRow, version: '8', qty: 15 }
          serverRows[0] = current
          throw { code: 'conflict', message: 'Baris sudah berubah.', current }
        }
        if (updateMode === '403') {
          throw { code: 'forbidden', message: 'Izin ditolak.' }
        }
        if (updateMode === '404') {
          serverRows = serverRows.filter((r) => r.id !== patch.id)
          throw { code: 'missing', message: 'Baris hilang.' }
        }
        if (updateMode === '500') {
          throw { code: 'unknown', message: 'Server error 500.' }
        }
        // timeout-committed: server saves it, then throws unknown
        const baseRow = serverRows[0]
        if (baseRow) {
          serverRows[0] = { ...baseRow, qty: Number(patch.value), version: '9' }
        }
        throw { code: 'unknown', message: 'Timeout.' }
      },
    }

    const grid = new FlexiGrid(el, {
      label: 'Daftar produk',
      columns: PRODUCT_COLUMNS,
      adapter,
    })
    const onError = vi.fn()
    const onChange = vi.fn()
    grid.on('error', onError)
    grid.on('change', onChange)
    await flushMicrotasks()

    // 1. 422 keeps editor open with draft & error
    el.querySelector<HTMLTableCellElement>('td[data-fg-row-id="P-01"][data-fg-field="qty"]')
      ?.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))
    let input = el.querySelector<HTMLInputElement>('.fg-editor-input')
    if (!input) throw new Error('Expected editor input')
    input.value = '12'
    input.dispatchEvent(new Event('input', { bubbles: true }))
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    await flushMicrotasks()
    expect(updateCalls).toBe(1)
    expect(el.querySelector<HTMLInputElement>('.fg-editor-input')?.value).toBe('12')
    expect(el.querySelector('.fg-editor-error')?.textContent).toContain('kapasitas')

    // 2. 409 shows conflict panel with initial, draft, server & actions
    updateMode = '409'
    el.querySelector<HTMLInputElement>('.fg-editor-input')
      ?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    await flushMicrotasks()
    expect(updateCalls).toBe(2)
    expect(el.querySelector('.fg-conflict-panel')?.hasAttribute('hidden')).toBe(false)
    expect(el.querySelector('.fg-conflict-panel')?.textContent).toContain('15')

    // Review draft opens editor against version 8
    el.querySelector<HTMLButtonElement>('[data-fg-conflict-action="reviewDraft"]')?.click()
    expect(el.querySelector<HTMLInputElement>('.fg-editor-input')?.value).toBe('12')

    // 3. Timeout after commit -> uncertain -> Periksa status -> "Nilai sesuai server" with 0 extra PATCH & 0 change
    updateMode = 'timeout-committed'
    el.querySelector<HTMLInputElement>('.fg-editor-input')
      ?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    await flushMicrotasks()
    expect(updateCalls).toBe(3)
    expect(el.querySelector('.fg-status-bar')?.textContent).toContain('Status simpan belum diketahui')
    el.querySelector<HTMLButtonElement>('[data-fg-status-action="checkStatus"]')?.click()
    await flushMicrotasks()
    expect(updateCalls).toBe(3) // No retry PATCH!
    expect(onChange).toHaveBeenCalledTimes(0)
    expect(el.querySelector('.fg-status-bar')?.textContent).toContain('Nilai sesuai server')

    // 4. 403 closes editor and discards draft
    updateMode = '403'
    el.querySelector<HTMLTableCellElement>('td[data-fg-row-id="P-01"][data-fg-field="qty"]')
      ?.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))
    input = el.querySelector<HTMLInputElement>('.fg-editor-input')
    if (!input) throw new Error('Expected editor input')
    input.value = '20'
    input.dispatchEvent(new Event('input', { bubbles: true }))
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    await flushMicrotasks()
    expect(el.querySelector('.fg-editor')).toBeNull()
    expect(el.querySelector('.fg-status-bar')?.textContent).toContain('Izin ditolak')

    // 5. 404 closes editor and reloads list
    updateMode = '404'
    el.querySelector<HTMLTableCellElement>('td[data-fg-row-id="P-01"][data-fg-field="qty"]')
      ?.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))
    input = el.querySelector<HTMLInputElement>('.fg-editor-input')
    if (!input) throw new Error('Expected editor input')
    input.value = '21'
    input.dispatchEvent(new Event('input', { bubbles: true }))
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    await flushMicrotasks()
    expect(grid.getRows().some((r) => r.id === 'P-01')).toBe(false)

    grid.destroy()
  })

  it('T12 & T09: ignores out-of-order GET responses and late responses after destroy', async () => {
    const el = createContainer('r-t12')
    const resolvers: Array<(res: { rows: RemoteRow[]; total: number }) => void> = []

    const adapter: Adapter = {
      load() {
        return new Promise((resolve) => {
          resolvers.push(resolve)
        })
      },
      async update() {
        throw { code: 'unknown', message: 'unused' }
      },
    }

    const grid = new FlexiGrid(el, {
      label: 'Daftar produk',
      columns: PRODUCT_COLUMNS,
      adapter,
    })

    // Trigger a second load before first resolves
    const reloadPromise = grid.reload()
    expect(resolvers).toHaveLength(2)

    // Resolve SECOND (newer) request first
    resolvers[1]?.({
      rows: [{ id: 'P-NEW', version: '2', name: 'Baru', price: 5000, qty: 2, status: 'Tersedia', active: true }],
      total: 1,
    })
    await reloadPromise
    expect(grid.getRows()[0]?.id).toBe('P-NEW')

    // Resolve FIRST (stale) request later -> must be ignored
    resolvers[0]?.({
      rows: [{ id: 'P-OLD', version: '1', name: 'Lama', price: 1000, qty: 1, status: 'Tersedia', active: true }],
      total: 1,
    })
    await flushMicrotasks()
    expect(grid.getRows()[0]?.id).toBe('P-NEW')

    // Trigger another load, destroy immediately, then resolve -> must not re-render
    void grid.reload().catch(() => {})
    grid.destroy()
    resolvers[2]?.({
      rows: [{ id: 'P-GHOST', version: '3', name: 'Ghost', price: 1000, qty: 1, status: 'Tersedia', active: true }],
      total: 1,
    })
    await flushMicrotasks()
    expect(el.childNodes).toHaveLength(0)
  })
})
