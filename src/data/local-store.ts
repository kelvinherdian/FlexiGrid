import type { Query, Row, Value } from '../types'
import { applyRowFormulas } from '../core/formula'
import { runLocalQuery, type LocalQueryResult } from '../core/query'
import { cloneRow, type NormalizedColumn } from '../core/schema'

export class LocalStore {
  private readonly rowsById = new Map<string, Row>()
  private readonly orderedIds: string[] = []
  private readonly columns: readonly NormalizedColumn[]
  private readonly columnMap: ReadonlyMap<string, NormalizedColumn>
  private readonly formulaOrder: readonly string[]

  constructor(
    initialRows: readonly Row[],
    columns: readonly NormalizedColumn[],
    columnMap: ReadonlyMap<string, NormalizedColumn>,
    formulaOrder: readonly string[],
  ) {
    this.columns = columns
    this.columnMap = columnMap
    this.formulaOrder = formulaOrder
    for (const row of initialRows) {
      const cloned = applyRowFormulas(cloneRow(row, columns), columnMap, formulaOrder)
      this.rowsById.set(cloned.id, cloned)
      this.orderedIds.push(cloned.id)
    }
  }

  getRow(id: string): Row | undefined {
    const row = this.rowsById.get(id)
    return row ? cloneRow(row, this.columns) : undefined
  }

  getAllRows(): Row[] {
    const list: Row[] = []
    for (const id of this.orderedIds) {
      const row = this.rowsById.get(id)
      if (row) {
        list.push(row)
      }
    }
    return list
  }

  query(
    q: Query,
    columnMap: ReadonlyMap<string, NormalizedColumn>,
    locale: string,
  ): LocalQueryResult {
    return runLocalQuery(this.getAllRows(), this.columns, columnMap, q, locale)
  }

  updateCell(id: string, field: string, value: Value): { previous: Value; row: Row } {
    const existing = this.rowsById.get(id)
    if (!existing) {
      throw new Error(`Row "${id}" not found.`)
    }
    const previous = existing[field] ?? null
    const updated = cloneRow(existing, this.columns)
    updated[field] = value
    applyRowFormulas(updated, this.columnMap, this.formulaOrder)
    this.rowsById.set(id, updated)
    return {
      previous,
      row: cloneRow(updated, this.columns),
    }
  }

  addRow(row: Row, prepend = true): Row {
    if (this.rowsById.has(row.id)) {
      throw new Error(`Duplicate row id "${row.id}".`)
    }
    const cloned = applyRowFormulas(cloneRow(row, this.columns), this.columnMap, this.formulaOrder)
    this.rowsById.set(cloned.id, cloned)
    if (prepend) {
      this.orderedIds.unshift(cloned.id)
    } else {
      this.orderedIds.push(cloned.id)
    }
    return cloneRow(cloned, this.columns)
  }

  deleteRow(id: string): Row {
    const existing = this.rowsById.get(id)
    if (!existing) {
      throw new Error(`Row "${id}" not found.`)
    }
    this.rowsById.delete(id)
    const idx = this.orderedIds.indexOf(id)
    if (idx >= 0) {
      this.orderedIds.splice(idx, 1)
    }
    return cloneRow(existing, this.columns)
  }

  hasId(id: string): boolean {
    return this.rowsById.has(id)
  }

  getDistinctValues(field: string): Value[] {
    const seen = new Set<Value>()
    for (const id of this.orderedIds) {
      const row = this.rowsById.get(id)
      if (!row) continue
      const val = row[field] ?? null
      seen.add(val)
    }
    return Array.from(seen)
  }
}
