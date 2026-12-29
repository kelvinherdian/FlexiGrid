import type { Query, Row, Value } from '../types'
import type { NormalizedColumn } from './schema'

export interface LocalQueryResult {
  rows: Row[]
  total: number
  page: number
  totalPages: number
}

const collatorCache = new Map<string, Intl.Collator>()

function getCollator(locale: string): Intl.Collator {
  let collator = collatorCache.get(locale)
  if (!collator) {
    collator = new Intl.Collator(locale, { sensitivity: 'base', numeric: true })
    collatorCache.set(locale, collator)
  }
  return collator
}

function compareNonNullValues(
  a: Exclude<Value, null>,
  b: Exclude<Value, null>,
  column: NormalizedColumn,
  collator: Intl.Collator,
): number {
  if (column.type === 'number' || column.type === 'currency') {
    return (a as number) - (b as number)
  }
  if (column.type === 'checkbox') {
    return Number(a as boolean) - Number(b as boolean)
  }
  if (column.type === 'date') {
    const sa = a as string
    const sb = b as string
    return sa < sb ? -1 : sa > sb ? 1 : 0
  }
  return collator.compare(String(a), String(b))
}

export function runLocalQuery(
  sourceRows: readonly Row[],
  columns: readonly NormalizedColumn[],
  columnMap: ReadonlyMap<string, NormalizedColumn>,
  query: Query,
  locale: string,
): LocalQueryResult {
  const searchableFields = columns
    .filter((c) => c.type === 'text' || c.type === 'select')
    .map((c) => c.field)

  const searchTerm = query.search.trim().toLowerCase()
  const filter = query.filter

  // Preserve original index for stable sorting
  const matched: Array<{ row: Row; index: number }> = []

  for (let i = 0; i < sourceRows.length; i++) {
    const row = sourceRows[i]
    if (!row) continue

    if (filter) {
      const cellVal = row[filter.field] ?? null
      if (cellVal !== filter.value) {
        continue
      }
    }

    if (searchTerm.length > 0) {
      let found = false
      for (let j = 0; j < searchableFields.length; j++) {
        const field = searchableFields[j]
        if (!field) continue
        const val = row[field]
        if (typeof val === 'string' && val.toLowerCase().includes(searchTerm)) {
          found = true
          break
        }
      }
      if (!found) {
        continue
      }
    }

    matched.push({ row, index: i })
  }

  if (query.sort) {
    const sortCol = columnMap.get(query.sort.field)
    if (sortCol) {
      const dir = query.sort.direction === 'desc' ? -1 : 1
      const collator = getCollator(locale)
      matched.sort((left, right) => {
        const a = left.row[sortCol.field] ?? null
        const b = right.row[sortCol.field] ?? null

        // Null is always last regardless of sort direction
        if (a === null && b === null) {
          return left.index - right.index
        }
        if (a === null) {
          return 1
        }
        if (b === null) {
          return -1
        }

        const cmp = compareNonNullValues(a, b, sortCol, collator)
        if (cmp !== 0) {
          return cmp * dir
        }
        return left.index - right.index
      })
    }
  }

  const total = matched.length
  const pageSize = query.pageSize
  const totalPages = Math.max(1, Math.ceil(total / pageSize))
  const page = Math.min(Math.max(1, query.page), totalPages)
  const start = (page - 1) * pageSize
  const end = Math.min(start + pageSize, total)

  const pageRows: Row[] = []
  for (let i = start; i < end; i++) {
    const item = matched[i]
    if (item) {
      pageRows.push(item.row)
    }
  }

  return {
    rows: pageRows,
    total,
    page,
    totalPages,
  }
}
