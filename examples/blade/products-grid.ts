import { FlexiGrid, type Adapter, type GridError, type Patch, type Query, type RemoteRow } from '../../src/index'

function getCsrfToken(): string {
  const meta = document.querySelector<HTMLMetaElement>('meta[name="csrf-token"]')
  return meta?.content ?? ''
}

function buildLoadUrl(endpoint: string, query: Query): string {
  const params = new URLSearchParams()
  params.set('page', String(query.page))
  params.set('pageSize', String(query.pageSize))
  if (query.search.trim().length > 0) {
    params.set('search', query.search.trim())
  }
  if (query.sort) {
    params.set('sortField', query.sort.field)
    params.set('sortDirection', query.sort.direction)
  }
  if (query.filter) {
    params.set('filterField', query.filter.field)
    params.set('filterValue', JSON.stringify(query.filter.value))
  }
  return `${endpoint}?${params.toString()}`
}

async function safeJson(response: Response): Promise<unknown> {
  try {
    return await response.json()
  } catch {
    return null
  }
}

export function createBladeAdapter(endpoint: string): Adapter {
  return {
    async load(query: Query, signal: AbortSignal): Promise<{ rows: RemoteRow[]; total: number }> {
      const response = await fetch(buildLoadUrl(endpoint, query), {
        method: 'GET',
        headers: { Accept: 'application/json' },
        credentials: 'same-origin',
        signal,
      })

      if (response.status === 401 || response.status === 403) {
        const err: GridError = {
          code: 'forbidden',
          message: 'Sesi berakhir atau akses baca ditolak.',
        }
        throw err
      }

      if (!response.ok) {
        const err: GridError = {
          code: 'load',
          message: 'Gagal memuat daftar produk.',
        }
        throw err
      }

      const body = (await safeJson(response)) as { rows?: unknown; total?: unknown } | null
      if (!body || !Array.isArray(body.rows) || typeof body.total !== 'number') {
        const err: GridError = {
          code: 'load',
          message: 'Format respons daftar tidak valid.',
        }
        throw err
      }

      return { rows: body.rows as RemoteRow[], total: body.total }
    },

    async update(patch: Patch, signal: AbortSignal): Promise<RemoteRow> {
      const url = `${endpoint}/${encodeURIComponent(patch.id)}`
      const response = await fetch(url, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          'X-CSRF-TOKEN': getCsrfToken(),
        },
        credentials: 'same-origin',
        body: JSON.stringify({
          field: patch.field,
          value: patch.value,
          version: patch.version,
        }),
        signal,
      })

      const body = (await safeJson(response)) as Record<string, unknown> | null

      if (response.status === 200 && body && typeof body['id'] === 'string') {
        return body as RemoteRow
      }
      if (response.status === 401 || response.status === 403) {
        const err: GridError = {
          code: 'forbidden',
          message: 'Sesi berakhir atau Anda tidak memiliki izin edit.',
        }
        throw err
      }
      if (response.status === 404) {
        const err: GridError = {
          code: 'missing',
          message: 'Produk sudah tidak ditemukan.',
        }
        throw err
      }
      if (response.status === 409 && body && typeof body['current'] === 'object' && body['current'] !== null) {
        const err: GridError = {
          code: 'conflict',
          message: typeof body['message'] === 'string' ? body['message'] : 'Baris sudah berubah.',
          current: body['current'] as RemoteRow,
        }
        throw err
      }
      if (response.status === 422) {
        const err: GridError = {
          code: 'validation',
          message: typeof body?.['message'] === 'string' ? body['message'] : 'Input ditolak oleh server.',
        }
        throw err
      }

      const err: GridError = {
        code: 'unknown',
        message: 'Status simpan belum diketahui.',
      }
      throw err
    },

    async create(row, signal: AbortSignal): Promise<RemoteRow> {
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          'X-CSRF-TOKEN': getCsrfToken(),
        },
        credentials: 'same-origin',
        body: JSON.stringify(row),
        signal,
      })

      const body = (await safeJson(response)) as Record<string, unknown> | null
      if ((response.status === 200 || response.status === 201) && body && typeof body['id'] === 'string') {
        return body as RemoteRow
      }
      if (response.status === 401 || response.status === 403) {
        const err: GridError = { code: 'forbidden', message: 'Anda tidak memiliki izin menambah produk.' }
        throw err
      }
      if (response.status === 422) {
        const err: GridError = {
          code: 'validation',
          message: typeof body?.['message'] === 'string' ? body['message'] : 'Data baris baru ditolak server.',
        }
        throw err
      }
      const err: GridError = { code: 'unknown', message: 'Gagal menambahkan baris.' }
      throw err
    },

    async remove(id: string, version: string, signal: AbortSignal): Promise<void> {
      const url = `${endpoint}/${encodeURIComponent(id)}`
      const response = await fetch(url, {
        method: 'DELETE',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          'X-CSRF-TOKEN': getCsrfToken(),
        },
        credentials: 'same-origin',
        body: JSON.stringify({ version }),
        signal,
      })

      if (response.status === 204 || response.status === 200) {
        return
      }
      const body = (await safeJson(response)) as Record<string, unknown> | null
      if (response.status === 401 || response.status === 403) {
        const err: GridError = { code: 'forbidden', message: 'Anda tidak memiliki izin menghapus produk.' }
        throw err
      }
      if (response.status === 404) {
        const err: GridError = { code: 'missing', message: 'Produk sudah tidak ditemukan.' }
        throw err
      }
      if (response.status === 409 && body && typeof body['current'] === 'object' && body['current'] !== null) {
        const err: GridError = {
          code: 'conflict',
          message: typeof body['message'] === 'string' ? body['message'] : 'Baris sudah berubah.',
          current: body['current'] as RemoteRow,
        }
        throw err
      }
      const err: GridError = { code: 'unknown', message: 'Gagal menghapus baris.' }
      throw err
    },
  }
}

export function mountProductsGrid(): FlexiGrid | null {
  const container = document.getElementById('products-grid')
  if (!container) return null

  const endpoint = container.dataset['endpoint'] ?? '/api/products'
  const locale = container.dataset['locale'] ?? 'id-ID'

  const grid = new FlexiGrid(container, {
    label: 'Daftar produk',
    locale,
    columns: [
      { field: 'id', title: 'Kode', type: 'text' },
      { field: 'name', title: 'Nama produk', type: 'text', editable: true, required: true },
      { field: 'price', title: 'Harga satuan', type: 'currency', currency: 'IDR', editable: true, min: 0 },
      { field: 'qty', title: 'Jumlah', type: 'number', editable: true, min: 0, required: true },
      { field: 'status', title: 'Status', type: 'select', editable: true, options: ['Tersedia', 'Terbatas'] },
      { field: 'active', title: 'Aktif', type: 'checkbox', editable: true, required: true },
    ],
    adapter: createBladeAdapter(endpoint),
  })

  window.addEventListener('pagehide', () => {
    grid.destroy()
  })

  return grid
}
