import type { Column, FromTableOptions, Options, Row } from '../types'
import { isValidFieldName } from '../core/schema'

function slugifyField(title: string, index: number, used: Set<string>): string {
  const cleaned = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
  let candidate = cleaned.length > 0 && /^[a-z]/.test(cleaned) ? cleaned : `col_${index + 1}`
  if (!isValidFieldName(candidate)) {
    candidate = `col_${index + 1}`
  }
  let suffix = 2
  while (used.has(candidate)) {
    candidate = `${cleaned || 'col'}_${suffix}`
    suffix += 1
  }
  used.add(candidate)
  return candidate
}

function assertNoSpans(cell: HTMLTableCellElement, context: string): void {
  if (cell.rowSpan > 1 || cell.colSpan > 1) {
    throw new Error(
      `FlexiGrid.fromTable rejected ambiguous table structure: ${context} uses rowspan=${cell.rowSpan}, colspan=${cell.colSpan}. Only flat single-header tables are supported.`,
    )
  }
}

export function parseHtmlTable(
  target: string | HTMLTableElement,
  options: FromTableOptions = {},
): { tableEl: HTMLTableElement; gridOptions: Options } {
  if (typeof document === 'undefined') {
    throw new Error('FlexiGrid.fromTable requires a browser DOM environment.')
  }

  let tableEl: HTMLTableElement | null = null
  if (typeof target === 'string') {
    const matches = document.querySelectorAll(target)
    if (matches.length !== 1 || !(matches[0] instanceof HTMLTableElement)) {
      throw new Error(`FlexiGrid.fromTable expected exactly one <table> for selector "${target}".`)
    }
    tableEl = matches[0]
  } else if (target instanceof HTMLTableElement) {
    tableEl = target
  } else {
    throw new Error('FlexiGrid.fromTable requires a selector string or HTMLTableElement.')
  }

  const thead = tableEl.tHead
  let headerRow: HTMLTableRowElement | null = null
  let bodyRows: HTMLTableRowElement[] = []

  if (thead) {
    if (thead.rows.length !== 1) {
      throw new Error(
        `FlexiGrid.fromTable requires a single header row in <thead>; found ${thead.rows.length}.`,
      )
    }
    headerRow = thead.rows[0] ?? null
    for (const body of Array.from(tableEl.tBodies)) {
      bodyRows.push(...Array.from(body.rows))
    }
  } else {
    const allRows = Array.from(tableEl.rows)
    if (allRows.length === 0) {
      throw new Error('FlexiGrid.fromTable cannot import an empty <table>.')
    }
    headerRow = allRows[0] ?? null
    bodyRows = allRows.slice(1)
  }

  if (!headerRow || headerRow.cells.length === 0) {
    throw new Error('FlexiGrid.fromTable requires at least one header cell.')
  }

  const headerCells = Array.from(headerRow.cells)
  const usedFields = new Set<string>(['id', 'version'])
  const columns: Column[] = []
  const editable = options.editable !== false

  const titles: string[] = []
  for (let i = 0; i < headerCells.length; i++) {
    const cell = headerCells[i]
    if (!cell) continue
    assertNoSpans(cell, `header cell ${i + 1}`)
    const title = (cell.textContent ?? '').trim()
    if (title.length === 0) {
      throw new Error(`FlexiGrid.fromTable header cell ${i + 1} is empty.`)
    }
    titles.push(title)
  }

  // Check if first column can serve as unique non-empty row IDs
  const rawMatrix: string[][] = []
  for (let r = 0; r < bodyRows.length; r++) {
    const tr = bodyRows[r]
    if (!tr) continue
    const cells = Array.from(tr.cells)
    if (cells.length !== headerCells.length) {
      throw new Error(
        `FlexiGrid.fromTable row ${r + 1} has ${cells.length} cells; expected ${headerCells.length}.`,
      )
    }
    const rowTexts: string[] = []
    for (let c = 0; c < cells.length; c++) {
      const td = cells[c]
      if (!td) continue
      assertNoSpans(td, `row ${r + 1} cell ${c + 1}`)
      rowTexts.push((td.textContent ?? '').trim())
    }
    rawMatrix.push(rowTexts)
  }

  const firstColIds = new Set<string>()
  let firstColIsUniqueId = rawMatrix.length > 0
  for (const rowTexts of rawMatrix) {
    const val = rowTexts[0] ?? ''
    if (val.length === 0 || firstColIds.has(val)) {
      firstColIsUniqueId = false
      break
    }
    firstColIds.add(val)
  }

  const fieldNames: string[] = []
  for (let i = 0; i < titles.length; i++) {
    const title = titles[i] ?? `Kolom ${i + 1}`
    if (i === 0 && firstColIsUniqueId) {
      fieldNames.push('id')
      columns.push({ field: 'id', title, type: 'text' })
    } else {
      const field = slugifyField(title, i, usedFields)
      fieldNames.push(field)
      columns.push({ field, title, type: 'text', editable })
    }
  }

  if (!firstColIsUniqueId) {
    columns.unshift({ field: 'id', title: 'ID', type: 'text' })
  }

  const data: Row[] = rawMatrix.map((rowTexts, rIdx) => {
    const row: Row = {
      id: firstColIsUniqueId ? (rowTexts[0] ?? `R-${rIdx + 1}`) : `R-${rIdx + 1}`,
    }
    for (let c = 0; c < fieldNames.length; c++) {
      const field = fieldNames[c]
      if (!field) continue
      if (field === 'id') continue
      row[field] = rowTexts[c] ?? ''
    }
    return row
  })

  const captionText = tableEl.caption?.textContent?.trim()
  const label = options.label ?? (captionText && captionText.length > 0 ? captionText : 'Tabel data')

  const gridOptions: Options = {
    label,
    columns,
    data,
    ...(options.locale !== undefined ? { locale: options.locale } : {}),
    ...(options.pageSize !== undefined ? { pageSize: options.pageSize } : {}),
    ...(options.theme !== undefined ? { theme: options.theme } : {}),
    ...(options.messages !== undefined ? { messages: options.messages } : {}),
    ...(options.allowAdd !== undefined ? { allowAdd: options.allowAdd } : {}),
    ...(options.allowDelete !== undefined ? { allowDelete: options.allowDelete } : {}),
  }

  return { tableEl, gridOptions }
}
