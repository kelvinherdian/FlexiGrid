import type { Adapter, GridError, Patch, Query, RemoteRow } from '../src/types'

export type MockFaultMode =
  | 'none'
  | '401'
  | '403'
  | '404'
  | '422'
  | '409'
  | '500'
  | 'timeout-after-commit'
  | 'load-error'

export interface MockServerController {
  readonly adapter: Adapter
  setLatencyMs(ms: number): void
  setFaultMode(mode: MockFaultMode): void
  simulateSecondSessionUpdate(id: string, field: string, value: string | number | boolean | null): RemoteRow | null
  getServerSnapshot(): RemoteRow[]
  resetServer(): void
}

const INITIAL_ROWS: RemoteRow[] = [
  { id: 'P-01', version: '7', name: 'Kertas A4', price: 65000, qty: 10, status: 'Tersedia', active: true },
  { id: 'P-02', version: '7', name: 'Tinta hitam', price: 120000, qty: 4, status: 'Terbatas', active: true },
  { id: 'P-03', version: '7', name: 'Amplop cokelat', price: 25000, qty: 30, status: 'Tersedia', active: true },
  { id: 'P-04', version: '7', name: 'Pulpen gel biru', price: 18000, qty: 0, status: 'Terbatas', active: false },
]

function delay(ms: number, signal: AbortSignal): Promise<void> {
  if (ms <= 0) {
    return signal.aborted ? Promise.reject(new DOMException('Aborted', 'AbortError')) : Promise.resolve()
  }
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(new DOMException('Aborted', 'AbortError'))
      return
    }
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', onAbort)
      resolve()
    }, ms)
    const onAbort = (): void => {
      clearTimeout(timer)
      reject(new DOMException('Aborted', 'AbortError'))
    }
    signal.addEventListener('abort', onAbort, { once: true })
  })
}

export function createMockApiServer(): MockServerController {
  let rows: RemoteRow[] = INITIAL_ROWS.map((r) => ({ ...r }))
  let latencyMs = 150
  let faultMode: MockFaultMode = 'none'

  function findRow(id: string): RemoteRow | undefined {
    return rows.find((r) => r.id === id)
  }

  const adapter: Adapter = {
    async load(query: Query, signal: AbortSignal): Promise<{ rows: RemoteRow[]; total: number }> {
      await delay(latencyMs, signal)

      if (faultMode === 'load-error') {
        const err: GridError = { code: 'load', message: 'Gagal memuat data dari server tiruan.' }
        throw err
      }
      if (faultMode === '401' || faultMode === '403') {
        const err: GridError = {
          code: 'forbidden',
          message: 'Sesi tidak valid atau akses baca ditolak.',
        }
        throw err
      }

      const search = query.search.trim().toLowerCase()
      let filtered = rows.filter((row) => {
        if (query.filter) {
          const val = row[query.filter.field] ?? null
          if (val !== query.filter.value) return false
        }
        if (search.length > 0) {
          const hay = `${row['id'] ?? ''} ${row['name'] ?? ''} ${row['status'] ?? ''}`.toLowerCase()
          if (!hay.includes(search)) return false
        }
        return true
      })

      if (query.sort) {
        const { field, direction } = query.sort
        const dir = direction === 'desc' ? -1 : 1
        filtered = [...filtered].sort((a, b) => {
          const va = a[field] ?? null
          const vb = b[field] ?? null
          if (va === null && vb === null) return a.id.localeCompare(b.id)
          if (va === null) return 1
          if (vb === null) return -1
          if (typeof va === 'number' && typeof vb === 'number') {
            return va !== vb ? (va - vb) * dir : a.id.localeCompare(b.id)
          }
          const cmp = String(va).localeCompare(String(vb), 'id-ID')
          return cmp !== 0 ? cmp * dir : a.id.localeCompare(b.id)
        })
      }

      const total = filtered.length
      const start = (query.page - 1) * query.pageSize
      const pageRows = filtered.slice(start, start + query.pageSize).map((r) => ({ ...r }))
      return { rows: pageRows, total }
    },

    async update(patch: Patch, signal: AbortSignal): Promise<RemoteRow> {
      await delay(latencyMs, signal)

      if (faultMode === '401' || faultMode === '403') {
        const err: GridError = {
          code: 'forbidden',
          message: 'Akses edit ditolak oleh kebijakan server.',
        }
        throw err
      }
      if (faultMode === '404') {
        const err: GridError = {
          code: 'missing',
          message: 'Baris sudah dihapus dari server.',
        }
        throw err
      }
      if (faultMode === '422') {
        const err: GridError = {
          code: 'validation',
          message: 'Server menolak nilai: periksa aturan stok maksimum.',
        }
        throw err
      }
      if (faultMode === '500') {
        const err: GridError = {
          code: 'unknown',
          message: 'Terjadi kesalahan server (500).',
        }
        throw err
      }

      const existing = findRow(patch.id)
      if (!existing) {
        const err: GridError = { code: 'missing', message: 'Baris tidak ditemukan.' }
        throw err
      }

      if (faultMode === '409' || existing.version !== patch.version) {
        const currentRow: RemoteRow =
          faultMode === '409' && existing.version === patch.version
            ? {
                ...existing,
                version: String(Number(existing.version) + 1),
                qty: 15,
              }
            : { ...existing }
        // Persist simulated concurrent change so server state stays consistent
        rows = rows.map((r) => (r.id === currentRow.id ? { ...currentRow } : r))
        const err: GridError = {
          code: 'conflict',
          message: 'Baris sudah berubah.',
          current: currentRow,
        }
        throw err
      }

      const nextRow: RemoteRow = {
        ...existing,
        [patch.field]: patch.value,
        version: String(Number(existing.version) + 1),
      }
      rows = rows.map((r) => (r.id === nextRow.id ? nextRow : r))

      if (faultMode === 'timeout-after-commit') {
        // Server committed the change, but client timed out before receiving response
        faultMode = 'none'
        const err: GridError = {
          code: 'unknown',
          message: 'Koneksi timeout setelah mengirim permintaan.',
        }
        throw err
      }

      return { ...nextRow }
    },
  }

  return {
    adapter,
    setLatencyMs(ms: number) {
      latencyMs = Math.max(0, ms)
    },
    setFaultMode(mode: MockFaultMode) {
      faultMode = mode
    },
    simulateSecondSessionUpdate(id, field, value) {
      const existing = findRow(id)
      if (!existing) return null
      const updated: RemoteRow = {
        ...existing,
        [field]: value,
        version: String(Number(existing.version) + 1),
      }
      rows = rows.map((r) => (r.id === id ? updated : r))
      return { ...updated }
    },
    getServerSnapshot() {
      return rows.map((r) => ({ ...r }))
    },
    resetServer() {
      rows = INITIAL_ROWS.map((r) => ({ ...r }))
      faultMode = 'none'
    },
  }
}
