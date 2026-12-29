import type { Row, Value } from '../types'
import type { NormalizedColumn } from './schema'

const FORMULA_PREFIX = /^[=+\-@\t\r]/

export interface CellRange {
  readonly startRow: number
  readonly endRow: number
  readonly startCol: number
  readonly endCol: number
}

export function normalizeRange(
  r1: number,
  c1: number,
  r2: number,
  c2: number,
): CellRange {
  return {
    startRow: Math.min(r1, r2),
    endRow: Math.max(r1, r2),
    startCol: Math.min(c1, c2),
    endCol: Math.max(c1, c2),
  }
}

export function isCellInRange(rowIdx: number, colIdx: number, range: CellRange | null): boolean {
  if (!range) return false
  return (
    rowIdx >= range.startRow &&
    rowIdx <= range.endRow &&
    colIdx >= range.startCol &&
    colIdx <= range.endCol
  )
}

export function serializeRangeToTsv(
  rows: readonly Row[],
  columns: readonly NormalizedColumn[],
  range: CellRange,
): string {
  const lines: string[] = []
  for (let r = range.startRow; r <= range.endRow; r++) {
    const row = rows[r]
    if (!row) continue
    const cells: string[] = []
    for (let c = range.startCol; c <= range.endCol; c++) {
      const col = columns[c]
      if (!col) continue
      const val: Value = row[col.field] ?? null
      if (val === null) {
        cells.push('')
      } else {
        cells.push(String(val).replace(/\t/g, ' ').replace(/\r?\n/g, ' '))
      }
    }
    lines.push(cells.join('\t'))
  }
  return lines.join('\n')
}

export function parseTsvClipboard(text: string): string[][] {
  const normalized = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n')
  const trimmed = normalized.endsWith('\n') ? normalized.slice(0, -1) : normalized
  if (trimmed.length === 0) return []
  return trimmed.split('\n').map((line) => line.split('\t'))
}

export function escapeCsvCell(raw: Value): string {
  if (raw === null) return ''
  let str = String(raw)
  // Neutralize spreadsheet formula injection on untrusted text values (SECURITY.md)
  if (typeof raw === 'string' && FORMULA_PREFIX.test(str)) {
    str = `'${str}`
  }
  if (str.includes(',') || str.includes('"') || str.includes('\n') || str.includes('\r')) {
    return `"${str.replace(/"/g, '""')}"`
  }
  return str
}

export function exportRowsToCsv(
  rows: readonly Row[],
  columns: readonly NormalizedColumn[],
): string {
  const header = columns.map((col) => escapeCsvCell(col.title)).join(',')
  const body = rows.map((row) =>
    columns.map((col) => escapeCsvCell(row[col.field] ?? null)).join(','),
  )
  return [header, ...body].join('\r\n')
}
