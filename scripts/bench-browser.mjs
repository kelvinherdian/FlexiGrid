import os from 'node:os'
import { chromium } from '@playwright/test'

function stats(samples) {
  const sorted = [...samples].sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  const median = sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid]
  const p95Idx = Math.min(sorted.length - 1, Math.ceil(sorted.length * 0.95) - 1)
  return {
    median: Number(median.toFixed(2)),
    p95: Number(sorted[p95Idx].toFixed(2)),
  }
}

const browser = await chromium.launch()
const browserVersion = browser.version()
const page = await browser.newPage()

await page.goto('http://127.0.0.1:4173/examples/local.html')

const results = await page.evaluate(async () => {
  const { FlexiGrid } = await import('/dist/flexigrid.js')

  const columns = [
    { field: 'id', title: 'Kode', type: 'text' },
    { field: 'name', title: 'Nama produk', type: 'text', editable: true, required: true },
    { field: 'price', title: 'Harga satuan', type: 'currency', currency: 'IDR', editable: true, min: 0 },
    { field: 'qty', title: 'Jumlah', type: 'number', editable: true, min: 0, required: true },
    { field: 'status', title: 'Status', type: 'select', editable: true, options: ['Tersedia', 'Terbatas'] },
    { field: 'active', title: 'Aktif', type: 'checkbox', editable: true, required: true },
  ]

  const rows = []
  for (let i = 1; i <= 10000; i++) {
    rows.push({
      id: `P-${String(i).padStart(5, '0')}`,
      name: `Produk ${i}`,
      price: (Math.floor((i - 1) / 5) + 1) * 10000,
      qty: i % 50,
      status: i % 2 === 0 ? 'Terbatas' : 'Tersedia',
      active: i % 3 !== 0,
    })
  }

  const host = document.createElement('div')
  host.id = 'bench-host'
  document.body.append(host)

  const nextFrame = () =>
    new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))

  const WARMUP = 5
  const RUNS = 30

  // 1. Mount 10,000 rows
  const mountSamples = []
  for (let i = 0; i < WARMUP + RUNS; i++) {
    const t0 = performance.now()
    const grid = new FlexiGrid(host, {
      label: 'Benchmark 10k',
      columns,
      data: rows,
      pageSize: 25,
    })
    await nextFrame()
    const dt = performance.now() - t0
    if (i >= WARMUP) mountSamples.push(dt)
    grid.destroy()
  }

  // Mount once for sort & edit benchmarks
  const grid = new FlexiGrid(host, {
    label: 'Benchmark 10k',
    columns,
    data: rows,
    pageSize: 25,
  })
  await nextFrame()

  // 2. Local sort
  const sortSamples = []
  for (let i = 0; i < WARMUP + RUNS; i++) {
    const sortBtn = host.querySelector('button[data-fg-sort="price"]')
    const t0 = performance.now()
    sortBtn.click()
    await nextFrame()
    const dt = performance.now() - t0
    if (i >= WARMUP) sortSamples.push(dt)
  }

  // Reset sort before local edit benchmark (edit without sort/filter)
  const resetBtn = Array.from(host.querySelectorAll('button')).find((b) => b.textContent === 'Reset')
  resetBtn.click()
  await nextFrame()

  // 3. Local edit without sort/filter
  const editSamples = []
  for (let i = 0; i < WARMUP + RUNS; i++) {
    const cell = host.querySelector('td[data-fg-row-id="P-00001"][data-fg-field="qty"]')
    cell.click()
    const input = host.querySelector('.fg-editor-input')
    input.value = String(i + 100)
    input.dispatchEvent(new Event('input', { bubbles: true }))
    const t0 = performance.now()
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    await nextFrame()
    const dt = performance.now() - t0
    if (i >= WARMUP) editSamples.push(dt)
  }

  grid.destroy()
  host.remove()

  return { mountSamples, sortSamples, editSamples }
})

await browser.close()

const mount = stats(results.mountSamples)
const sort = stats(results.sortSamples)
const edit = stats(results.editSamples)

console.log('=== FlexiGrid 0.1 Browser Benchmark (T11: 10,000 rows x 6 cols, 5 warmup + 30 runs) ===')
console.log(`OS: ${os.type()} ${os.release()} (${os.arch()})`)
console.log(`CPU: ${os.cpus()[0]?.model ?? 'unknown'} (${os.cpus().length} cores)`)
console.log(`RAM: ${(os.totalmem() / 1024 / 1024 / 1024).toFixed(1)} GiB`)
console.log(`Browser: Chromium ${browserVersion}`)
console.log(`Mount 10k rows:      median ${mount.median} ms | p95 ${mount.p95} ms (target p95 <= 500 ms)`)
console.log(`Local sort 10k rows: median ${sort.median} ms | p95 ${sort.p95} ms (target p95 <= 200 ms)`)
console.log(`Local edit commit:   median ${edit.median} ms | p95 ${edit.p95} ms (target p95 <= 100 ms)`)
