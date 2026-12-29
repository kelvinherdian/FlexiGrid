import type { Events, GridError, Query, RemoteRow, Row, Value } from '../types'
import {
  exportRowsToCsv,
  isCellInRange,
  normalizeRange,
  parseTsvClipboard,
  serializeRangeToTsv,
  type CellRange,
} from '../core/clipboard'
import { formatCellValue, formatEditorValue } from '../core/format'
import { computeSummaryValue } from '../core/formula'
import { interpolateMessage } from '../core/messages'
import { cloneRow, normalizeOptions, sanitizeAndCloneRow, type NormalizedColumn, type NormalizedOptions } from '../core/schema'
import type { EditorState, FocusTarget, ListStatus, StatusBanner } from '../core/state'
import { parseEditorInput, validateCellValue } from '../core/validate'
import { LocalStore } from '../data/local-store'
import { RemoteCoordinator } from '../data/remote-coordinator'

const mountedContainers = new WeakSet<HTMLElement>()
let instanceCounter = 0

type EventHandlerMap = {
  change: Set<(payload: Events['change']) => void>
  add: Set<(payload: Events['add']) => void>
  delete: Set<(payload: Events['delete']) => void>
  error: Set<(payload: Events['error']) => void>
  loaded: Set<(payload: Events['loaded']) => void>
}

function resolveTarget(target: unknown): HTMLElement {
  if (typeof document === 'undefined') {
    throw new Error('FlexiGrid requires a browser DOM environment to mount.')
  }

  let el: HTMLElement | null = null
  if (typeof target === 'string') {
    const trimmed = target.trim()
    if (trimmed.length === 0) {
      throw new Error('Target selector must be a non-empty string.')
    }
    const matches = document.querySelectorAll(trimmed)
    if (matches.length === 0) {
      throw new Error(`Target element not found for selector "${target}".`)
    }
    if (matches.length > 1) {
      throw new Error(`Target selector "${target}" matched ${matches.length} elements; expected exactly 1.`)
    }
    const first = matches[0]
    if (!(first instanceof HTMLElement)) {
      throw new Error(`Target selector "${target}" did not resolve to an HTMLElement.`)
    }
    el = first
  } else if (target instanceof HTMLElement) {
    el = target
  } else {
    throw new Error('Target must be a CSS selector string or an HTMLElement.')
  }

  if (mountedContainers.has(el)) {
    throw new Error('Target element already hosts an active FlexiGrid instance.')
  }

  if (el.children.length > 0 || (el.textContent !== null && el.textContent.trim().length > 0)) {
    throw new Error('Target element must be empty before mounting FlexiGrid.')
  }

  return el
}

function isNumericColumn(col: NormalizedColumn): boolean {
  return col.type === 'number' || col.type === 'currency'
}

export class GridController {
  private readonly container: HTMLElement
  private readonly options: NormalizedOptions
  private readonly instanceId: string
  private readonly localStore: LocalStore | null
  private readonly remote: RemoteCoordinator | null

  private readonly listeners: EventHandlerMap = {
    change: new Set(),
    add: new Set(),
    delete: new Set(),
    error: new Set(),
    loaded: new Set(),
  }

  private columns: NormalizedColumn[]
  private query: Query
  private visibleRows: Row[] = []
  private total = 0
  private totalPages = 1
  private listStatus: ListStatus = 'ready'
  private editor: EditorState = { status: 'idle' }
  private focusTarget: FocusTarget | null = null
  private banner: StatusBanner | null = null
  private disposed = false
  private isComposing = false
  private searchTimer: ReturnType<typeof setTimeout> | null = null
  private filterColumnField = ''
  private pendingCellToOpen: { id: string; field: string } | null = null
  private suppressFocusOut = false
  private readonly undoStack: Array<Array<{ id: string; field: string; previous: Value; value: Value }>> = []
  private readonly redoStack: Array<Array<{ id: string; field: string; previous: Value; value: Value }>> = []
  private readonly colWidths = new Map<string, number>()
  private readonly rowHeights = new Map<string, number>()
  private resizeState: { field: string; startX: number; startWidth: number } | null = null
  private rowResizeState: { rowId: string; startY: number; startHeight: number } | null = null
  private dragSourceField: string | null = null
  private pendingDeleteId: string | null = null
  private autoRowCounter = 1
  private selectionAnchor: { rowIdx: number; colIdx: number } | null = null
  private selectionRange: CellRange | null = null

  // DOM references
  private readonly root: HTMLDivElement
  private readonly searchInput: HTMLInputElement
  private readonly filterColSelect: HTMLSelectElement
  private readonly filterValSelect: HTMLSelectElement
  private readonly resetBtn: HTMLButtonElement
  private readonly addRowBtn: HTMLButtonElement | null
  private readonly exportBtn: HTMLButtonElement | null
  private readonly statusBar: HTMLDivElement
  private readonly conflictPanel: HTMLDivElement
  private readonly liveRegion: HTMLDivElement
  private readonly table: HTMLTableElement
  private readonly theadRow: HTMLTableRowElement
  private readonly tbody: HTMLTableSectionElement
  private readonly tfoot: HTMLTableSectionElement
  private readonly rangeEl: HTMLSpanElement
  private readonly pageSizeSelect: HTMLSelectElement
  private readonly prevBtn: HTMLButtonElement
  private readonly pageInfoEl: HTMLSpanElement
  private readonly nextBtn: HTMLButtonElement

  constructor(target: unknown, rawOptions: unknown) {
    // Validate options and target before mutating any DOM
    const normalized = normalizeOptions(rawOptions)
    const container = resolveTarget(target)

    this.container = container
    this.options = normalized
    this.columns = [...normalized.columns]
    instanceCounter += 1
    this.instanceId = `fg-${instanceCounter}`
    this.query = {
      page: 1,
      pageSize: normalized.pageSize,
      search: '',
    }

    if (normalized.mode === 'local') {
      this.localStore = new LocalStore(
        normalized.initialRows,
        normalized.columns,
        normalized.columnMap,
        normalized.formulaOrder,
      )
      this.remote = null
    } else {
      this.localStore = null
      this.remote = new RemoteCoordinator(
        normalized.adapter as NonNullable<NormalizedOptions['adapter']>,
        normalized.columns,
        normalized.columnMap,
        normalized.formulaOrder,
        normalized.messages,
      )
    }

    mountedContainers.add(container)

    // Build static shell
    this.root = document.createElement('div')
    this.root.className = 'fg-grid'
    this.root.setAttribute('data-fg-theme', normalized.theme)
    this.root.setAttribute('data-fg-instance', this.instanceId)

    // Header
    const head = document.createElement('div')
    head.className = 'fg-head'
    const titleEl = document.createElement('h2')
    titleEl.className = 'fg-title'
    titleEl.id = `${this.instanceId}-title`
    titleEl.textContent = normalized.label
    const subtitleEl = document.createElement('p')
    subtitleEl.className = 'fg-subtitle'
    subtitleEl.textContent =
      normalized.mode === 'local'
        ? normalized.messages.localModeSubtitle
        : normalized.messages.apiModeSubtitle
    head.append(titleEl, subtitleEl)

    // Toolbar
    const toolbar = document.createElement('div')
    toolbar.className = 'fg-toolbar'

    const searchWrap = document.createElement('div')
    searchWrap.className = 'fg-field fg-field-search'
    const searchLabel = document.createElement('label')
    searchLabel.className = 'fg-field-label'
    searchLabel.htmlFor = `${this.instanceId}-search`
    searchLabel.textContent = normalized.messages.searchLabel
    this.searchInput = document.createElement('input')
    this.searchInput.type = 'search'
    this.searchInput.id = `${this.instanceId}-search`
    this.searchInput.className = 'fg-input'
    this.searchInput.placeholder = normalized.messages.searchPlaceholder
    this.searchInput.autocomplete = 'off'
    searchWrap.append(searchLabel, this.searchInput)

    const filterColWrap = document.createElement('div')
    filterColWrap.className = 'fg-field'
    const filterColLabel = document.createElement('label')
    filterColLabel.className = 'fg-field-label'
    filterColLabel.htmlFor = `${this.instanceId}-filter-col`
    filterColLabel.textContent = normalized.messages.filterColumnLabel
    this.filterColSelect = document.createElement('select')
    this.filterColSelect.id = `${this.instanceId}-filter-col`
    this.filterColSelect.className = 'fg-select'
    const allColOpt = document.createElement('option')
    allColOpt.value = ''
    allColOpt.textContent = normalized.messages.filterAllColumns
    this.filterColSelect.append(allColOpt)
    for (const col of normalized.columns) {
      const opt = document.createElement('option')
      opt.value = col.field
      opt.textContent = col.title
      this.filterColSelect.append(opt)
    }
    filterColWrap.append(filterColLabel, this.filterColSelect)

    const filterValWrap = document.createElement('div')
    filterValWrap.className = 'fg-field'
    const filterValLabel = document.createElement('label')
    filterValLabel.className = 'fg-field-label'
    filterValLabel.htmlFor = `${this.instanceId}-filter-val`
    filterValLabel.textContent = normalized.messages.filterValueLabel
    this.filterValSelect = document.createElement('select')
    this.filterValSelect.id = `${this.instanceId}-filter-val`
    this.filterValSelect.className = 'fg-select'
    this.filterValSelect.disabled = true
    filterValWrap.append(filterValLabel, this.filterValSelect)

    this.resetBtn = document.createElement('button')
    this.resetBtn.type = 'button'
    this.resetBtn.className = 'fg-btn'
    this.resetBtn.textContent = normalized.messages.reset

    toolbar.append(searchWrap, filterColWrap, filterValWrap, this.resetBtn)

    if (normalized.allowAdd) {
      this.addRowBtn = document.createElement('button')
      this.addRowBtn.type = 'button'
      this.addRowBtn.className = 'fg-btn fg-btn-primary'
      this.addRowBtn.dataset['fgAddRow'] = 'true'
      this.addRowBtn.textContent = normalized.messages.addRow
      toolbar.append(this.addRowBtn)
    } else {
      this.addRowBtn = null
    }

    if (normalized.allowExport) {
      this.exportBtn = document.createElement('button')
      this.exportBtn.type = 'button'
      this.exportBtn.className = 'fg-btn'
      this.exportBtn.dataset['fgExportCsv'] = 'true'
      this.exportBtn.textContent = normalized.messages.exportCsv
      toolbar.append(this.exportBtn)
    } else {
      this.exportBtn = null
    }

    // Status bar & conflict panel & SR live region
    this.statusBar = document.createElement('div')
    this.statusBar.className = 'fg-status-bar'
    this.statusBar.hidden = true

    this.conflictPanel = document.createElement('div')
    this.conflictPanel.className = 'fg-conflict-panel'
    this.conflictPanel.hidden = true

    this.liveRegion = document.createElement('div')
    this.liveRegion.className = 'fg-sr-only'
    this.liveRegion.setAttribute('role', 'status')
    this.liveRegion.setAttribute('aria-live', 'polite')
    this.liveRegion.setAttribute('aria-atomic', 'true')

    // Table
    const tableWrap = document.createElement('div')
    tableWrap.className = 'fg-table-wrap'
    this.table = document.createElement('table')
    this.table.className = 'fg-table'
    this.table.setAttribute('role', 'grid')
    this.table.setAttribute('aria-labelledby', titleEl.id)

    const thead = document.createElement('thead')
    thead.className = 'fg-thead'
    this.theadRow = document.createElement('tr')
    this.theadRow.setAttribute('role', 'row')
    thead.append(this.theadRow)

    this.tbody = document.createElement('tbody')
    this.tbody.className = 'fg-tbody'

    this.tfoot = document.createElement('tfoot')
    this.tfoot.className = 'fg-tfoot'

    this.table.append(thead, this.tbody, this.tfoot)
    tableWrap.append(this.table)

    // Footer
    const footer = document.createElement('div')
    footer.className = 'fg-footer'

    this.rangeEl = document.createElement('span')
    this.rangeEl.className = 'fg-footer-range'

    const footerControls = document.createElement('div')
    footerControls.className = 'fg-footer-controls'

    const pageSizeWrap = document.createElement('div')
    pageSizeWrap.className = 'fg-pagesize-wrap'
    const pageSizeLabel = document.createElement('label')
    pageSizeLabel.className = 'fg-field-label'
    pageSizeLabel.htmlFor = `${this.instanceId}-pagesize`
    pageSizeLabel.textContent = normalized.messages.pageSizeLabel
    this.pageSizeSelect = document.createElement('select')
    this.pageSizeSelect.id = `${this.instanceId}-pagesize`
    this.pageSizeSelect.className = 'fg-select fg-pagesize-select'
    const pageSizes = Array.from(new Set([10, 25, 50, 100, normalized.pageSize])).sort((a, b) => a - b)
    for (const size of pageSizes) {
      const opt = document.createElement('option')
      opt.value = String(size)
      opt.textContent = String(size)
      if (size === normalized.pageSize) {
        opt.selected = true
      }
      this.pageSizeSelect.append(opt)
    }
    pageSizeWrap.append(pageSizeLabel, this.pageSizeSelect)

    const pager = document.createElement('div')
    pager.className = 'fg-pager'
    this.prevBtn = document.createElement('button')
    this.prevBtn.type = 'button'
    this.prevBtn.className = 'fg-btn'
    this.prevBtn.textContent = normalized.messages.prevPage

    this.pageInfoEl = document.createElement('span')
    this.pageInfoEl.className = 'fg-page-info'

    this.nextBtn = document.createElement('button')
    this.nextBtn.type = 'button'
    this.nextBtn.className = 'fg-btn'
    this.nextBtn.textContent = normalized.messages.nextPage

    pager.append(this.prevBtn, this.pageInfoEl, this.nextBtn)
    footerControls.append(pageSizeWrap, pager)
    footer.append(this.rangeEl, footerControls)

    this.root.append(
      head,
      toolbar,
      this.statusBar,
      this.conflictPanel,
      this.liveRegion,
      tableWrap,
      footer,
    )

    this.bindEvents()
    this.container.append(this.root)
    this.rebuildFilterValues()

    if (normalized.mode === 'local') {
      this.refreshLocal(true)
    } else {
      // Initial remote load handles its own errors internally per API.md
      void this.loadRemoteInternal(false)
    }
  }

  private assertActive(): void {
    if (this.disposed) {
      throw new Error('FlexiGrid instance has been destroyed.')
    }
  }

  getRows(): Row[] {
    this.assertActive()
    return this.visibleRows.map((row) => cloneRow(row, this.options.columns))
  }

  async reload(): Promise<void> {
    this.assertActive()
    if (this.editor.status !== 'idle') {
      throw new Error('Cannot reload while an edit, save, conflict, or verification is active.')
    }
    if (this.options.mode === 'local') {
      this.refreshLocal(true)
      return
    }
    await this.loadRemoteInternal(true)
  }

  on<K extends keyof Events>(event: K, handler: (payload: Events[K]) => void): () => void {
    this.assertActive()
    const set = this.listeners[event] as Set<(payload: Events[K]) => void>
    set.add(handler)
    return () => {
      set.delete(handler)
    }
  }

  destroy(): void {
    if (this.disposed) {
      return
    }
    this.disposed = true
    this.editor = { status: 'disposed' }
    if (this.searchTimer !== null) {
      clearTimeout(this.searchTimer)
      this.searchTimer = null
    }
    if (this.remote) {
      this.remote.dispose()
    }
    this.unbindEvents()
    this.stopColumnResize()
    this.listeners.change.clear()
    this.listeners.add.clear()
    this.listeners.delete.clear()
    this.listeners.error.clear()
    this.listeners.loaded.clear()
    this.root.remove()
    mountedContainers.delete(this.container)
  }

  async addRow(rowInput?: Row): Promise<Row> {
    this.assertActive()
    if (this.editor.status !== 'idle') {
      throw new Error('Cannot add a row while an edit or save is active.')
    }

    const candidate = rowInput ?? this.buildDefaultRow()
    const sanitized = sanitizeAndCloneRow(candidate, this.options.columns, false)

    if (this.options.mode === 'local' && this.localStore) {
      const added = this.localStore.addRow(sanitized, true)
      this.pendingDeleteId = null
      this.query = { ...this.query, page: 1 }
      this.rebuildFilterValues()
      this.refreshLocal(false)
      this.setBanner({ kind: 'success', text: this.options.messages.rowAdded })
      this.emit('add', { row: added })

      const firstEditable = this.columns.find((c) => c.editable && c.type !== 'checkbox')
      if (firstEditable && this.visibleRows.some((r) => r.id === added.id)) {
        this.startEditing(added.id, firstEditable.field)
      }
      return added
    }

    if (!this.remote) {
      throw new Error('Remote adapter is not configured.')
    }
    const created = await this.remote.create(sanitized)
    if (this.disposed) return created
    this.setBanner({ kind: 'success', text: this.options.messages.rowAdded })
    this.emit('add', { row: created })
    await this.loadRemoteInternal(false)
    return created
  }

  async deleteRow(id: string): Promise<void> {
    this.assertActive()
    if (this.editor.status !== 'idle') {
      throw new Error('Cannot delete a row while an edit or save is active.')
    }

    const rowIdx = this.visibleRows.findIndex((r) => r.id === id)
    if (this.options.mode === 'local' && this.localStore) {
      const removed = this.localStore.deleteRow(id)
      this.pendingDeleteId = null
      this.rowHeights.delete(id)
      // Remove stale undo/redo entries referencing the deleted row (F2)
      for (let i = this.undoStack.length - 1; i >= 0; i--) {
        const filtered = this.undoStack[i]?.filter((e) => e.id !== id) ?? []
        if (filtered.length === 0) this.undoStack.splice(i, 1)
        else this.undoStack[i] = filtered
      }
      for (let i = this.redoStack.length - 1; i >= 0; i--) {
        const filtered = this.redoStack[i]?.filter((e) => e.id !== id) ?? []
        if (filtered.length === 0) this.redoStack.splice(i, 1)
        else this.redoStack[i] = filtered
      }
      if (rowIdx >= 0) {
        const firstField = this.columns[0]?.field ?? 'id'
        this.focusTarget = { id, field: firstField, fallbackRowIndex: rowIdx }
      }
      this.rebuildFilterValues()
      this.refreshLocal(false)
      this.reconcileFocusAfterRender(true)
      this.setBanner({ kind: 'info', text: this.options.messages.rowDeleted })
      this.emit('delete', { id, row: removed })
      return
    }

    if (!this.remote) {
      throw new Error('Remote adapter is not configured.')
    }
    const targetRow = this.visibleRows.find((r) => r.id === id)
    if (!targetRow || !targetRow.version) {
      throw new Error(`Row "${id}" is not available or missing version.`)
    }
    await this.remote.remove(id, targetRow.version)
    if (this.disposed) return
    this.pendingDeleteId = null
    this.rowHeights.delete(id)
    this.setBanner({ kind: 'info', text: this.options.messages.rowDeleted })
    this.emit('delete', { id, row: cloneRow(targetRow, this.options.columns) })
    await this.loadRemoteInternal(false)
  }

  private buildDefaultRow(): Row {
    if (this.options.createRow) {
      return this.options.createRow()
    }
    let nextId = `ROW-${String(this.autoRowCounter).padStart(3, '0')}`
    while (this.localStore?.hasId(nextId) || this.visibleRows.some((r) => r.id === nextId)) {
      this.autoRowCounter += 1
      nextId = `ROW-${String(this.autoRowCounter).padStart(3, '0')}`
    }
    this.autoRowCounter += 1

    const row: Row = { id: nextId }
    for (const col of this.options.columns) {
      if (col.field === 'id') continue
      if (!col.required) {
        row[col.field] = null
        continue
      }
      switch (col.type) {
        case 'text':
          row[col.field] = 'Baru'
          break
        case 'number':
        case 'currency':
          row[col.field] = col.min !== undefined ? col.min : 0
          break
        case 'date':
          row[col.field] = new Date().toISOString().slice(0, 10)
          break
        case 'select':
          row[col.field] = col.options[0] ?? ''
          break
        case 'checkbox':
          row[col.field] = false
          break
      }
    }
    return row
  }

  exportCsv(filename?: string): string {
    this.assertActive()
    const rowsToExport =
      this.options.mode === 'local' && this.localStore
        ? this.localStore.query(
            { ...this.query, page: 1, pageSize: Math.max(1, this.total) },
            this.options.columnMap,
            this.options.locale,
          ).rows
        : this.visibleRows
    const csv = exportRowsToCsv(rowsToExport, this.columns)
    if (filename && typeof Blob !== 'undefined' && typeof URL !== 'undefined') {
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' })
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = filename
      link.click()
      URL.revokeObjectURL(url)
    }
    return csv
  }

  pasteTsv(tsvText: string): { applied: number; skipped: number } {
    this.assertActive()
    if (this.options.mode !== 'local' || !this.localStore) {
      return { applied: 0, skipped: 0 }
    }
    const matrix = parseTsvClipboard(tsvText)
    if (matrix.length === 0) return { applied: 0, skipped: 0 }

    const MAX_PASTE_CELLS = 500
    const totalIncoming = matrix.reduce((acc, row) => acc + row.length, 0)
    if (totalIncoming > MAX_PASTE_CELLS) {
      this.setBanner({
        kind: 'warning',
        text: interpolateMessage(this.options.messages.pasteLimitExceeded, {
          max: MAX_PASTE_CELLS,
        }),
      })
      return { applied: 0, skipped: totalIncoming }
    }

    const startRowIdx = this.selectionRange
      ? this.selectionRange.startRow
      : this.focusTarget
        ? Math.max(0, this.visibleRows.findIndex((r) => r.id === this.focusTarget?.id))
        : 0
    const startColIdx = this.selectionRange
      ? this.selectionRange.startCol
      : this.focusTarget
        ? Math.max(0, this.columns.findIndex((c) => c.field === this.focusTarget?.field))
        : 0

    const batchChanges: Array<{ id: string; field: string; previous: Value; value: Value }> = []
    let skipped = 0

    for (let rOff = 0; rOff < matrix.length; rOff++) {
      const targetRow = this.visibleRows[startRowIdx + rOff]
      const incomingRow = matrix[rOff]
      if (!targetRow || !incomingRow) {
        skipped += incomingRow?.length ?? 0
        continue
      }
      for (let cOff = 0; cOff < incomingRow.length; cOff++) {
        const targetCol = this.columns[startColIdx + cOff]
        const rawCell = incomingRow[cOff]
        if (!targetCol || !targetCol.editable || rawCell === undefined) {
          skipped += 1
          continue
        }
        const parsed = parseEditorInput(targetCol, rawCell, this.options.messages)
        if (!parsed.ok) {
          skipped += 1
          continue
        }
        const err = validateCellValue(
          targetCol,
          parsed.value,
          targetRow,
          this.options.columns,
          this.options.messages,
        )
        if (err !== null) {
          skipped += 1
          continue
        }
        const prevVal = targetRow[targetCol.field] ?? null
        if (parsed.value === prevVal) {
          continue
        }
        const { previous } = this.localStore.updateCell(targetRow.id, targetCol.field, parsed.value)
        batchChanges.push({
          id: targetRow.id,
          field: targetCol.field,
          previous,
          value: parsed.value,
        })
      }
    }

    if (batchChanges.length > 0) {
      this.undoStack.push(batchChanges)
      if (this.undoStack.length > 100) {
        this.undoStack.shift()
      }
      this.redoStack.length = 0
      this.rebuildFilterValues()
      this.refreshLocal(false)
      for (const ch of batchChanges) {
        this.emit('change', ch)
      }
    }

    this.setBanner({
      kind: skipped > 0 ? 'warning' : 'success',
      text: interpolateMessage(this.options.messages.pastedSummary, {
        applied: batchChanges.length,
        skipped,
      }),
    })

    return { applied: batchChanges.length, skipped }
  }

  private emit<K extends keyof Events>(event: K, payload: Events[K]): void {
    if (this.disposed) return
    const set = this.listeners[event] as Set<(p: Events[K]) => void>
    const handlers = Array.from(set)
    for (const fn of handlers) {
      let safePayload: Events[K]
      if (event === 'change') {
        safePayload = { ...(payload as Events['change']) } as Events[K]
      } else if (event === 'add') {
        const p = payload as Events['add']
        safePayload = { row: cloneRow(p.row, this.options.columns) } as Events[K]
      } else if (event === 'delete') {
        const p = payload as Events['delete']
        safePayload = { id: p.id, row: cloneRow(p.row, this.options.columns) } as Events[K]
      } else if (event === 'error') {
        const err = payload as GridError
        safePayload = {
          code: err.code,
          message: err.message,
          ...(err.current ? { current: cloneRow(err.current, this.options.columns) as RemoteRow } : {}),
        } as Events[K]
      } else {
        safePayload = { ...(payload as Events['loaded']) } as Events[K]
      }
      fn(safePayload)
    }
  }

  private announce(message: string): void {
    this.liveRegion.textContent = ''
    // Reassign text so screen readers announce repeated identical statuses
    this.liveRegion.textContent = message
  }

  private setBanner(banner: StatusBanner | null, announceText?: string): void {
    this.banner = banner
    this.renderStatusBar()
    if (announceText) {
      this.announce(announceText)
    } else if (banner) {
      this.announce(banner.text)
    }
  }

  private isQueryLocked(): boolean {
    return (
      this.editor.status === 'saving' ||
      this.editor.status === 'conflict' ||
      this.editor.status === 'uncertain'
    )
  }

  private guardEditBeforeNavigation(): boolean {
    if (this.editor.status === 'editing') {
      this.setBanner({ kind: 'warning', text: this.options.messages.finishEditHint })
      this.focusActiveEditorInput()
      return false
    }
    if (this.isQueryLocked()) {
      return false
    }
    return true
  }

  // --- Event binding (single delegated set on root + toolbar/footer controls) ---

  private readonly handleRootMouseDown = (e: MouseEvent): void => {
    if (this.disposed) return
    const target = e.target
    if (!(target instanceof HTMLElement)) return

    // Column width resize drag handle
    const resizer = target.closest<HTMLElement>('[data-fg-resize]')
    if (resizer) {
      const field = resizer.dataset['fgResize']
      const th = resizer.closest<HTMLTableCellElement>('th')
      if (field && th) {
        e.preventDefault()
        e.stopPropagation()
        this.resizeState = {
          field,
          startX: e.clientX,
          startWidth: th.getBoundingClientRect().width,
        }
        window.addEventListener('mousemove', this.handleResizeMove)
        window.addEventListener('mouseup', this.handleResizeEnd)
      }
      return
    }

    // Row height resize drag handle
    const rowResizer = target.closest<HTMLElement>('[data-fg-row-resize]')
    if (rowResizer) {
      const rowId = rowResizer.dataset['fgRowResize']
      const tr = rowResizer.closest<HTMLTableRowElement>('tr')
      if (rowId && tr) {
        e.preventDefault()
        e.stopPropagation()
        this.rowResizeState = {
          rowId,
          startY: e.clientY,
          startHeight: tr.getBoundingClientRect().height,
        }
        window.addEventListener('mousemove', this.handleResizeMove)
        window.addEventListener('mouseup', this.handleResizeEnd)
      }
      return
    }

    if (target.closest('.fg-editor')) return

    const cell = target.closest<HTMLTableCellElement>('td[data-fg-row-id]')
    if (!cell) {
      this.pendingCellToOpen = null
      return
    }
    const id = cell.dataset['fgRowId']
    const field = cell.dataset['fgField']
    if (id && field && this.editor.status === 'editing') {
      if (this.editor.id !== id || this.editor.field !== field) {
        this.pendingCellToOpen = { id, field }
      }
    }
  }

  private readonly handleRootFocusOut = (e: FocusEvent): void => {
    if (this.disposed || this.suppressFocusOut) return
    if (this.editor.status !== 'editing') return
    const target = e.target
    if (!(target instanceof HTMLElement) || !target.closest('.fg-editor')) return

    const next = e.relatedTarget
    if (next instanceof HTMLElement && next.closest('.fg-editor')) {
      return
    }

    const pending = this.pendingCellToOpen
    this.pendingCellToOpen = null

    void this.commitActiveEdit(false).then((committed) => {
      if (this.disposed || !committed || !pending) return
      const col = this.options.columnMap.get(pending.field)
      if (!col) return
      if (col.editable) {
        if (col.type === 'checkbox') {
          void this.toggleCheckboxCell(pending.id, pending.field)
        } else {
          this.startEditing(pending.id, pending.field)
        }
      } else {
        const idx = this.visibleRows.findIndex((r) => r.id === pending.id)
        this.setFocusTarget(pending.id, pending.field, idx >= 0 ? idx : 0, true)
      }
    })
  }

  private readonly handleRootClick = (e: MouseEvent): void => {
    if (this.disposed) return
    const target = e.target
    if (!(target instanceof HTMLElement)) return

    // Status bar action button
    const statusActionBtn = target.closest<HTMLButtonElement>('[data-fg-status-action]')
    if (statusActionBtn) {
      const action = statusActionBtn.dataset['fgStatusAction']
      if (action === 'retry' || action === 'reload') {
        if (this.editor.status === 'idle') {
          if (this.options.mode === 'remote') {
            void this.loadRemoteInternal(false)
          } else {
            this.refreshLocal(true)
          }
        }
      } else if (action === 'checkStatus') {
        void this.verifyUncertainStatus()
      } else if (action === 'discardDraft') {
        this.discardDraft()
      }
      return
    }

    // Conflict actions
    const conflictBtn = target.closest<HTMLButtonElement>('[data-fg-conflict-action]')
    if (conflictBtn) {
      const action = conflictBtn.dataset['fgConflictAction']
      if (action === 'useServer') {
        this.resolveConflictUseServer()
      } else if (action === 'reviewDraft') {
        this.resolveConflictReviewDraft()
      }
      return
    }

    // Export CSV button
    if (target.closest('[data-fg-export-csv]')) {
      const safeName = `${this.options.label.toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'flexigrid'}.csv`
      this.exportCsv(safeName)
      return
    }

    // Add row button
    if (target.closest('[data-fg-add-row]')) {
      void this.addRow().catch((err: unknown) => {
        this.setBanner({
          kind: 'error',
          text: err instanceof Error ? err.message : this.options.messages.invalid,
        })
      })
      return
    }

    // Delete row workflow (request -> confirm / cancel)
    const delBtn = target.closest<HTMLButtonElement>('[data-fg-delete-action]')
    if (delBtn) {
      const action = delBtn.dataset['fgDeleteAction']
      const rowId = delBtn.dataset['fgRowId']
      if (action === 'ask' && rowId) {
        this.pendingDeleteId = rowId
        this.renderBody()
      } else if (action === 'cancel') {
        this.pendingDeleteId = null
        this.renderBody()
      } else if (action === 'confirm' && rowId) {
        void this.deleteRow(rowId).catch((err: unknown) => {
          this.setBanner({
            kind: 'error',
            text: err instanceof Error ? err.message : this.options.messages.loadError,
          })
        })
      }
      return
    }

    // Reset button inside empty state
    const inlineResetBtn = target.closest<HTMLButtonElement>('[data-fg-inline-reset]')
    if (inlineResetBtn) {
      this.handleReset()
      return
    }

    // Sort header button
    const sortBtn = target.closest<HTMLButtonElement>('[data-fg-sort]')
    if (sortBtn) {
      const field = sortBtn.dataset['fgSort']
      if (field) {
        this.handleSort(field)
      }
      return
    }

    // Editor action buttons
    const actionBtn = target.closest<HTMLButtonElement>('[data-fg-action]')
    if (actionBtn) {
      const action = actionBtn.dataset['fgAction']
      if (action === 'edit') {
        const cell = actionBtn.closest<HTMLTableCellElement>('td[data-fg-row-id]')
        if (cell) {
          const id = cell.dataset['fgRowId']
          const field = cell.dataset['fgField']
          if (id && field) {
            this.startEditing(id, field)
          }
        }
      } else if (action === 'save') {
        void this.commitActiveEdit()
      } else if (action === 'cancel') {
        this.cancelActiveEdit()
      }
      return
    }

    // Click inside active editor should not trigger cell switch
    if (target.closest('.fg-editor')) {
      return
    }

    // Click on a grid cell
    const cell = target.closest<HTMLTableCellElement>('td[data-fg-row-id]')
    if (cell) {
      const id = cell.dataset['fgRowId']
      const field = cell.dataset['fgField']
      if (!id || !field) return

      if (this.editor.status === 'editing') {
        if (this.editor.id === id && this.editor.field === field) {
          return
        }
        return
      }
      if (this.isQueryLocked()) {
        return
      }

      const rowIndex = this.visibleRows.findIndex((r) => r.id === id)
      const colIndex = this.columns.findIndex((c) => c.field === field)

      // Shift+Click extends Excel range selection without opening editor
      if (e.shiftKey && rowIndex >= 0 && colIndex >= 0) {
        const anchor = this.selectionAnchor ?? { rowIdx: rowIndex, colIdx: colIndex }
        this.selectionAnchor = anchor
        this.selectionRange = normalizeRange(anchor.rowIdx, anchor.colIdx, rowIndex, colIndex)
        this.focusTarget = { id, field, fallbackRowIndex: rowIndex }
        this.renderBody()
        this.focusActiveCell()
        return
      }

      this.selectionAnchor = rowIndex >= 0 && colIndex >= 0 ? { rowIdx: rowIndex, colIdx: colIndex } : null
      this.selectionRange = null

      const col = this.options.columnMap.get(field)
      if (col && col.editable) {
        if (col.type === 'checkbox') {
          void this.toggleCheckboxCell(id, field)
        } else {
          this.startEditing(id, field)
        }
      } else {
        this.setFocusTarget(id, field, rowIndex >= 0 ? rowIndex : 0, true)
      }
    }
  }

  private readonly handleRootDblClick = (e: MouseEvent): void => {
    if (this.disposed) return
    const target = e.target
    if (!(target instanceof HTMLElement)) return
    if (target.closest('.fg-editor')) return

    const cell = target.closest<HTMLTableCellElement>('td[data-fg-row-id]')
    if (!cell) return
    const id = cell.dataset['fgRowId']
    const field = cell.dataset['fgField']
    if (!id || !field) return

    if (this.editor.status === 'editing') {
      if (this.editor.id !== id || this.editor.field !== field) {
        this.setBanner({ kind: 'warning', text: this.options.messages.finishEditHint })
        this.focusActiveEditorInput()
      }
      return
    }
    if (this.isQueryLocked()) return

    this.startEditing(id, field)
  }

  private readonly handleResizeMove = (e: MouseEvent): void => {
    if (this.disposed) return
    if (this.resizeState) {
      const delta = e.clientX - this.resizeState.startX
      const nextWidth = Math.max(72, Math.round(this.resizeState.startWidth + delta))
      this.colWidths.set(this.resizeState.field, nextWidth)
      const ths = this.theadRow.querySelectorAll<HTMLTableCellElement>('th')
      const colIdx = this.columns.findIndex((c) => c.field === this.resizeState?.field)
      const th = colIdx >= 0 ? ths[colIdx] : undefined
      if (th) {
        th.style.width = `${nextWidth}px`
      }
      return
    }
    if (this.rowResizeState) {
      const delta = e.clientY - this.rowResizeState.startY
      const nextHeight = Math.min(300, Math.max(36, Math.round(this.rowResizeState.startHeight + delta)))
      this.rowHeights.set(this.rowResizeState.rowId, nextHeight)
      const trs = this.tbody.querySelectorAll<HTMLTableRowElement>('tr[data-fg-row-id]')
      for (const tr of trs) {
        if (tr.dataset['fgRowId'] === this.rowResizeState.rowId) {
          tr.style.height = `${nextHeight}px`
          tr.classList.toggle('fg-tr-tall', nextHeight > 48)
          break
        }
      }
    }
  }

  private readonly handleResizeEnd = (): void => {
    this.stopColumnResize()
  }

  private stopColumnResize(): void {
    this.resizeState = null
    this.rowResizeState = null
    window.removeEventListener('mousemove', this.handleResizeMove)
    window.removeEventListener('mouseup', this.handleResizeEnd)
  }

  private findAdjacentEditableCell(
    id: string,
    field: string,
    step: 1 | -1,
  ): { id: string; field: string } | null {
    const rowIdx = this.visibleRows.findIndex((r) => r.id === id)
    const colIdx = this.options.columns.findIndex((c) => c.field === field)
    if (rowIdx < 0 || colIdx < 0) return null

    const totalCols = this.columns.length
    let linear = rowIdx * totalCols + colIdx + step
    const maxLinear = this.visibleRows.length * totalCols

    while (linear >= 0 && linear < maxLinear) {
      const r = Math.floor(linear / totalCols)
      const c = linear % totalCols
      const row = this.visibleRows[r]
      const col = this.columns[c]
      if (row && col && col.editable && col.type !== 'checkbox') {
        return { id: row.id, field: col.field }
      }
      linear += step
    }
    return null
  }

  private readonly handleRootKeyDown = (e: KeyboardEvent): void => {
    if (this.disposed) return
    const target = e.target
    if (!(target instanceof HTMLElement)) return

    // Local mode Undo / Redo (Ctrl+Z / Ctrl+Y / Ctrl+Shift+Z)
    if (
      this.options.mode === 'local' &&
      this.editor.status === 'idle' &&
      (e.ctrlKey || e.metaKey) &&
      !e.altKey
    ) {
      const key = e.key.toLowerCase()
      if (key === 'z' && !e.shiftKey) {
        e.preventDefault()
        this.performUndo()
        return
      }
      if (key === 'y' || (key === 'z' && e.shiftKey)) {
        e.preventDefault()
        this.performRedo()
        return
      }
    }

    // Handle keyboard inside active editor
    if (target.closest('.fg-editor')) {
      if (this.editor.status === 'saving') {
        if (e.key !== 'Tab') {
          e.preventDefault()
        }
        return
      }
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        this.cancelActiveEdit()
        return
      }
      if (e.key === 'Tab') {
        if (this.editor.status === 'editing') {
          const nextCell = this.findAdjacentEditableCell(
            this.editor.id,
            this.editor.field,
            e.shiftKey ? -1 : 1,
          )
          if (nextCell) {
            e.preventDefault()
            e.stopPropagation()
            void this.commitActiveEdit(false).then((ok) => {
              if (!this.disposed && ok) {
                this.startEditing(nextCell.id, nextCell.field)
              }
            })
            return
          }
        }
        // At start/end of table: let native Tab exit the grid cleanly (focusout commits)
        return
      }
      if (e.key === 'Enter') {
        // Never commit during IME composition
        if (this.isComposing || e.isComposing) {
          return
        }
        // Let buttons handle their own Enter via click
        if (target instanceof HTMLButtonElement) {
          return
        }
        e.preventDefault()
        e.stopPropagation()
        const currentId = this.editor.status === 'editing' ? this.editor.id : null
        const currentField = this.editor.status === 'editing' ? this.editor.field : null
        const currentRowIdx = currentId
          ? this.visibleRows.findIndex((r) => r.id === currentId)
          : -1
        const nextRowDown =
          currentRowIdx >= 0 && currentRowIdx + 1 < this.visibleRows.length
            ? this.visibleRows[currentRowIdx + 1]
            : undefined

        void this.commitActiveEdit(true).then((ok) => {
          if (!this.disposed && ok && nextRowDown && currentField) {
            const idx = this.visibleRows.findIndex((r) => r.id === nextRowDown.id)
            if (idx >= 0) {
              this.setFocusTarget(nextRowDown.id, currentField, idx, true)
            }
          }
        })
        return
      }
      // Let native editor controls handle arrows, space, Tab, etc.
      if (
        e.key === 'ArrowLeft' ||
        e.key === 'ArrowRight' ||
        e.key === 'ArrowUp' ||
        e.key === 'ArrowDown' ||
        e.key === 'Home' ||
        e.key === 'End' ||
        e.key === ' '
      ) {
        e.stopPropagation()
      }
      return
    }

    // Handle keyboard on grid cells in navigation mode
    const cell = target.closest<HTMLTableCellElement>('td[data-fg-row-id]')
    if (!cell) return
    if (target instanceof HTMLButtonElement) return

    const id = cell.dataset['fgRowId']
    const field = cell.dataset['fgField']
    if (!id || !field) return

    const rowIdx = this.visibleRows.findIndex((r) => r.id === id)
    const colIdx = this.columns.findIndex((c) => c.field === field)
    if (rowIdx < 0 || colIdx < 0) return

    switch (e.key) {
      case 'ArrowRight':
      case 'ArrowLeft':
      case 'ArrowDown':
      case 'ArrowUp':
      case 'Home':
      case 'End': {
        e.preventDefault()
        let nextRowIdx = rowIdx
        let nextColIdx = colIdx
        if (e.key === 'ArrowRight') nextColIdx = Math.min(this.columns.length - 1, colIdx + 1)
        if (e.key === 'ArrowLeft') nextColIdx = Math.max(0, colIdx - 1)
        if (e.key === 'ArrowDown') nextRowIdx = Math.min(this.visibleRows.length - 1, rowIdx + 1)
        if (e.key === 'ArrowUp') nextRowIdx = Math.max(0, rowIdx - 1)
        if (e.key === 'Home') nextColIdx = 0
        if (e.key === 'End') nextColIdx = this.columns.length - 1

        const targetRow = this.visibleRows[nextRowIdx]
        const targetCol = this.columns[nextColIdx]
        if (!targetRow || !targetCol) break

        if (e.shiftKey) {
          const anchor = this.selectionAnchor ?? { rowIdx, colIdx }
          this.selectionAnchor = anchor
          this.selectionRange = normalizeRange(anchor.rowIdx, anchor.colIdx, nextRowIdx, nextColIdx)
          this.focusTarget = { id: targetRow.id, field: targetCol.field, fallbackRowIndex: nextRowIdx }
          this.renderBody()
          this.focusActiveCell()
        } else {
          const hadRange = this.selectionRange !== null
          this.selectionAnchor = { rowIdx: nextRowIdx, colIdx: nextColIdx }
          this.selectionRange = null
          if (hadRange) {
            this.focusTarget = { id: targetRow.id, field: targetCol.field, fallbackRowIndex: nextRowIdx }
            this.renderBody()
            this.focusActiveCell()
          } else {
            this.setFocusTarget(targetRow.id, targetCol.field, nextRowIdx, true)
          }
        }
        break
      }
      case 'Enter':
      case 'F2': {
        e.preventDefault()
        this.startEditing(id, field)
        break
      }
      case 'Backspace':
      case 'Delete': {
        const col = this.options.columnMap.get(field)
        if (col && col.editable && col.type !== 'checkbox' && col.type !== 'select') {
          e.preventDefault()
          this.startEditing(id, field, '')
        }
        break
      }
      case ' ': {
        const col = this.options.columnMap.get(field)
        if (col && col.editable && col.type === 'checkbox') {
          e.preventDefault()
          void this.toggleCheckboxCell(id, field)
        }
        break
      }
      default: {
        // Excel-style type-to-edit: typing any printable character opens editor immediately
        if (
          e.key.length === 1 &&
          !e.ctrlKey &&
          !e.metaKey &&
          !e.altKey
        ) {
          const col = this.options.columnMap.get(field)
          if (col && col.editable && col.type !== 'checkbox' && col.type !== 'select') {
            e.preventDefault()
            this.startEditing(id, field, e.key)
          }
        }
        break
      }
    }
  }

  private readonly handleRootInput = (e: Event): void => {
    if (this.disposed) return
    const target = e.target
    if (!(target instanceof HTMLElement)) return
    if (!target.closest('.fg-editor')) return
    if (this.editor.status !== 'editing') return

    const col = this.options.columnMap.get(this.editor.field)
    if (!col) return

    let rawInput: string | boolean = ''
    if (target instanceof HTMLInputElement && target.type === 'checkbox') {
      rawInput = target.checked
    } else if (target instanceof HTMLInputElement || target instanceof HTMLSelectElement) {
      rawInput = target.value
    }

    this.editor = {
      ...this.editor,
      rawInput,
    }

    // Select dropdown commits immediately on option change like Excel
    if (e.type === 'change' && col.type === 'select') {
      void this.commitActiveEdit(true)
    }
  }

  private readonly handleCompositionStart = (): void => {
    this.isComposing = true
  }

  private readonly handleCompositionEnd = (): void => {
    this.isComposing = false
  }

  private readonly handleSearchInput = (): void => {
    if (this.disposed) return
    if (!this.guardEditBeforeNavigation()) {
      this.searchInput.value = this.query.search
      return
    }
    const nextSearch = this.searchInput.value
    if (this.options.mode === 'remote') {
      if (this.searchTimer !== null) {
        clearTimeout(this.searchTimer)
      }
      this.searchTimer = setTimeout(() => {
        this.searchTimer = null
        if (this.disposed) return
        this.query = { ...this.query, search: nextSearch, page: 1 }
        void this.loadRemoteInternal(false)
      }, 250)
    } else {
      this.query = { ...this.query, search: nextSearch, page: 1 }
      this.refreshLocal(true)
    }
  }

  private readonly handleFilterColChange = (): void => {
    if (this.disposed) return
    if (!this.guardEditBeforeNavigation()) {
      this.filterColSelect.value = this.filterColumnField
      return
    }
    this.filterColumnField = this.filterColSelect.value
    this.rebuildFilterValues()
    if (this.query.filter) {
      const { filter: _removed, ...rest } = this.query
      void _removed
      this.query = { ...rest, page: 1 }
      this.triggerQueryReload()
    }
  }

  private readonly handleFilterValChange = (): void => {
    if (this.disposed) return
    if (!this.guardEditBeforeNavigation()) {
      this.syncFilterValSelect()
      return
    }
    const raw = this.filterValSelect.value
    if (raw === '' || this.filterColumnField === '') {
      const { filter: _removed, ...rest } = this.query
      void _removed
      this.query = { ...rest, page: 1 }
    } else {
      const parsedVal = JSON.parse(raw) as Value
      this.query = {
        ...this.query,
        filter: { field: this.filterColumnField, value: parsedVal },
        page: 1,
      }
    }
    this.triggerQueryReload()
  }

  private readonly handleReset = (): void => {
    if (this.disposed) return
    if (!this.guardEditBeforeNavigation()) return
    if (this.searchTimer !== null) {
      clearTimeout(this.searchTimer)
      this.searchTimer = null
    }
    this.filterColumnField = ''
    this.searchInput.value = ''
    this.filterColSelect.value = ''
    this.rebuildFilterValues()
    this.query = {
      page: 1,
      pageSize: this.query.pageSize,
      search: '',
    }
    this.triggerQueryReload()
  }

  private readonly handlePageSizeChange = (): void => {
    if (this.disposed) return
    if (!this.guardEditBeforeNavigation()) {
      this.pageSizeSelect.value = String(this.query.pageSize)
      return
    }
    const nextSize = Number(this.pageSizeSelect.value)
    if (Number.isInteger(nextSize) && nextSize >= 1 && nextSize <= 100) {
      this.query = { ...this.query, pageSize: nextSize, page: 1 }
      this.triggerQueryReload()
    }
  }

  private readonly handlePrevPage = (): void => {
    if (this.disposed) return
    if (!this.guardEditBeforeNavigation()) return
    if (this.query.page > 1) {
      this.query = { ...this.query, page: this.query.page - 1 }
      this.triggerQueryReload()
    }
  }

  private readonly handleNextPage = (): void => {
    if (this.disposed) return
    if (!this.guardEditBeforeNavigation()) return
    if (this.query.page < this.totalPages) {
      this.query = { ...this.query, page: this.query.page + 1 }
      this.triggerQueryReload()
    }
  }

  private readonly handleHeaderDragStart = (e: DragEvent): void => {
    if (this.disposed || this.resizeState) {
      e.preventDefault()
      return
    }
    const target = e.target
    if (!(target instanceof HTMLElement)) return
    const th = target.closest<HTMLTableCellElement>('th[data-fg-col-field]')
    const field = th?.dataset['fgColField']
    if (!field) return
    this.dragSourceField = field
    if (e.dataTransfer) {
      e.dataTransfer.effectAllowed = 'move'
      e.dataTransfer.setData('text/plain', field)
    }
  }

  private readonly handleHeaderDragOver = (e: DragEvent): void => {
    if (!this.dragSourceField) return
    const target = e.target
    if (!(target instanceof HTMLElement)) return
    const th = target.closest<HTMLTableCellElement>('th[data-fg-col-field]')
    if (th) {
      e.preventDefault()
      if (e.dataTransfer) {
        e.dataTransfer.dropEffect = 'move'
      }
    }
  }

  private readonly handleHeaderDrop = (e: DragEvent): void => {
    if (!this.dragSourceField) return
    const target = e.target
    if (!(target instanceof HTMLElement)) return
    const th = target.closest<HTMLTableCellElement>('th[data-fg-col-field]')
    const targetField = th?.dataset['fgColField']
    const sourceField = this.dragSourceField
    this.dragSourceField = null
    if (!targetField || targetField === sourceField) return
    e.preventDefault()
    this.moveColumn(sourceField, targetField)
  }

  private readonly handleHeaderDragEnd = (): void => {
    this.dragSourceField = null
  }

  moveColumn(sourceField: string, targetField: string): void {
    this.assertActive()
    const fromIdx = this.columns.findIndex((c) => c.field === sourceField)
    const toIdx = this.columns.findIndex((c) => c.field === targetField)
    if (fromIdx < 0 || toIdx < 0 || fromIdx === toIdx) return
    const [moved] = this.columns.splice(fromIdx, 1)
    if (!moved) return
    this.columns.splice(toIdx, 0, moved)
    this.renderHeader()
    this.renderBody()
  }

  private readonly handleRootCopy = (e: ClipboardEvent): void => {
    if (this.disposed || this.editor.status !== 'idle') return
    const target = e.target
    if (!(target instanceof HTMLElement) || !target.closest('td[data-fg-row-id]')) return

    let range = this.selectionRange
    if (!range && this.focusTarget) {
      const rIdx = this.visibleRows.findIndex((r) => r.id === this.focusTarget?.id)
      const cIdx = this.columns.findIndex((c) => c.field === this.focusTarget?.field)
      if (rIdx >= 0 && cIdx >= 0) {
        range = normalizeRange(rIdx, cIdx, rIdx, cIdx)
      }
    }
    if (!range) return

    const tsv = serializeRangeToTsv(this.visibleRows, this.columns, range)
    e.preventDefault()
    e.clipboardData?.setData('text/plain', tsv)
    const count = (range.endRow - range.startRow + 1) * (range.endCol - range.startCol + 1)
    this.setBanner({
      kind: 'info',
      text: interpolateMessage(this.options.messages.copiedCells, { count }),
    })
  }

  private readonly handleRootPaste = (e: ClipboardEvent): void => {
    if (this.disposed || this.editor.status !== 'idle') return
    const target = e.target
    if (!(target instanceof HTMLElement) || !target.closest('td[data-fg-row-id]')) return
    const text = e.clipboardData?.getData('text/plain')
    if (!text) return
    e.preventDefault()
    this.pasteTsv(text)
  }

  private bindEvents(): void {
    this.root.addEventListener('mousedown', this.handleRootMouseDown)
    this.root.addEventListener('focusout', this.handleRootFocusOut)
    this.root.addEventListener('click', this.handleRootClick)
    this.root.addEventListener('dblclick', this.handleRootDblClick)
    this.root.addEventListener('keydown', this.handleRootKeyDown)
    this.root.addEventListener('copy', this.handleRootCopy)
    this.root.addEventListener('paste', this.handleRootPaste)
    this.root.addEventListener('input', this.handleRootInput)
    this.root.addEventListener('change', this.handleRootInput)
    this.root.addEventListener('compositionstart', this.handleCompositionStart)
    this.root.addEventListener('compositionend', this.handleCompositionEnd)
    this.theadRow.addEventListener('dragstart', this.handleHeaderDragStart)
    this.theadRow.addEventListener('dragover', this.handleHeaderDragOver)
    this.theadRow.addEventListener('drop', this.handleHeaderDrop)
    this.theadRow.addEventListener('dragend', this.handleHeaderDragEnd)
    this.searchInput.addEventListener('input', this.handleSearchInput)
    this.filterColSelect.addEventListener('change', this.handleFilterColChange)
    this.filterValSelect.addEventListener('change', this.handleFilterValChange)
    this.resetBtn.addEventListener('click', this.handleReset)
    this.pageSizeSelect.addEventListener('change', this.handlePageSizeChange)
    this.prevBtn.addEventListener('click', this.handlePrevPage)
    this.nextBtn.addEventListener('click', this.handleNextPage)
  }

  private unbindEvents(): void {
    this.root.removeEventListener('mousedown', this.handleRootMouseDown)
    this.root.removeEventListener('focusout', this.handleRootFocusOut)
    this.root.removeEventListener('click', this.handleRootClick)
    this.root.removeEventListener('dblclick', this.handleRootDblClick)
    this.root.removeEventListener('keydown', this.handleRootKeyDown)
    this.root.removeEventListener('copy', this.handleRootCopy)
    this.root.removeEventListener('paste', this.handleRootPaste)
    this.root.removeEventListener('input', this.handleRootInput)
    this.root.removeEventListener('change', this.handleRootInput)
    this.root.removeEventListener('compositionstart', this.handleCompositionStart)
    this.root.removeEventListener('compositionend', this.handleCompositionEnd)
    this.theadRow.removeEventListener('dragstart', this.handleHeaderDragStart)
    this.theadRow.removeEventListener('dragover', this.handleHeaderDragOver)
    this.theadRow.removeEventListener('drop', this.handleHeaderDrop)
    this.theadRow.removeEventListener('dragend', this.handleHeaderDragEnd)
    this.searchInput.removeEventListener('input', this.handleSearchInput)
    this.filterColSelect.removeEventListener('change', this.handleFilterColChange)
    this.filterValSelect.removeEventListener('change', this.handleFilterValChange)
    this.resetBtn.removeEventListener('click', this.handleReset)
    this.pageSizeSelect.removeEventListener('change', this.handlePageSizeChange)
    this.prevBtn.removeEventListener('click', this.handlePrevPage)
    this.nextBtn.removeEventListener('click', this.handleNextPage)
  }

  // --- Query & Data Loading ---

  private handleSort(field: string): void {
    if (!this.guardEditBeforeNavigation()) return
    const current = this.query.sort
    let nextSort: Query['sort']
    if (!current || current.field !== field) {
      nextSort = { field, direction: 'asc' }
    } else if (current.direction === 'asc') {
      nextSort = { field, direction: 'desc' }
    } else {
      nextSort = undefined
    }

    const { sort: _removed, ...rest } = this.query
    void _removed
    this.query = nextSort ? { ...rest, sort: nextSort, page: 1 } : { ...rest, page: 1 }
    this.triggerQueryReload()
  }

  private triggerQueryReload(): void {
    if (this.options.mode === 'local') {
      this.refreshLocal(true)
    } else {
      void this.loadRemoteInternal(false)
    }
  }

  private refreshLocal(emitLoaded: boolean): void {
    if (!this.localStore) return
    const result = this.localStore.query(this.query, this.options.columnMap, this.options.locale)
    this.visibleRows = result.rows
    this.total = result.total
    this.totalPages = result.totalPages
    if (this.query.page !== result.page) {
      this.query = { ...this.query, page: result.page }
    }
    this.listStatus = this.visibleRows.length === 0 ? 'empty' : 'ready'
    this.reconcileFocusAfterRender(false)
    this.renderAll()
    if (emitLoaded) {
      this.emit('loaded', { total: this.total })
    }
  }

  private async loadRemoteInternal(rethrowOnError: boolean, isPostCommitRefresh = false): Promise<boolean> {
    if (!this.remote || this.disposed) return false

    const hadFocusInside = this.root.contains(document.activeElement)

    if (!isPostCommitRefresh) {
      this.listStatus = 'loading'
      this.table.setAttribute('aria-busy', 'true')
      this.renderBody()
    }

    const result = await this.remote.load(this.query)
    if (this.disposed || result.status === 'stale') {
      return false
    }

    this.table.setAttribute('aria-busy', 'false')

    if (result.status === 'error') {
      if (isPostCommitRefresh) {
        // Keep commit success, show refresh warning with reload button
        this.setBanner({
          kind: 'warning',
          text: this.options.messages.refreshError,
          action: 'reload',
        })
        this.emit('error', result.error)
        return false
      }

      this.listStatus = 'failed'
      if (result.error.code === 'forbidden') {
        // Hide data if read access is revoked
        this.visibleRows = []
        this.total = 0
        this.totalPages = 1
        this.setBanner({ kind: 'error', text: result.error.message })
      } else {
        this.setBanner({ kind: 'error', text: result.error.message, action: 'retry' })
      }
      this.renderAll()
      this.emit('error', result.error)
      if (rethrowOnError) {
        throw result.error
      }
      return false
    }

    this.visibleRows = result.rows
    this.total = result.total
    this.totalPages = Math.max(1, Math.ceil(this.total / this.query.pageSize))
    if (this.query.page > this.totalPages) {
      this.query = { ...this.query, page: this.totalPages }
    }
    this.listStatus = this.visibleRows.length === 0 ? 'empty' : 'ready'

    if (!isPostCommitRefresh && this.banner?.kind === 'error') {
      this.banner = null
    }

    this.rebuildFilterValues()
    this.reconcileFocusAfterRender(hadFocusInside)
    this.renderAll()
    this.emit('loaded', { total: this.total })
    return true
  }

  // --- Editing & Commit State Machine ---

  private async toggleCheckboxCell(id: string, field: string): Promise<void> {
    if (this.editor.status !== 'idle') return
    const col = this.options.columnMap.get(field)
    if (!col || !col.editable || col.type !== 'checkbox') return
    const rowIndex = this.visibleRows.findIndex((r) => r.id === id)
    if (rowIndex < 0) return
    const row = this.visibleRows[rowIndex]
    if (!row) return

    const initialValue = row[field] ?? null
    const nextBool = initialValue !== true
    this.focusTarget = { id, field, fallbackRowIndex: rowIndex }
    this.editor = {
      status: 'editing',
      id,
      field,
      initialValue,
      draftValue: nextBool,
      rawInput: nextBool,
      ...(row.version !== undefined ? { version: row.version } : {}),
      error: null,
    }
    await this.commitActiveEdit(true)
  }

  private startEditing(id: string, field: string, seedInput?: string | boolean): void {
    if (this.editor.status !== 'idle') return
    const col = this.options.columnMap.get(field)
    if (!col || !col.editable) return

    const rowIndex = this.visibleRows.findIndex((r) => r.id === id)
    if (rowIndex < 0) return
    const row = this.visibleRows[rowIndex]
    if (!row) return

    const initialValue = row[field] ?? null
    const rawInput = seedInput !== undefined ? seedInput : formatEditorValue(col, initialValue)

    this.focusTarget = { id, field, fallbackRowIndex: rowIndex }
    this.editor = {
      status: 'editing',
      id,
      field,
      initialValue,
      draftValue: initialValue,
      rawInput,
      ...(row.version !== undefined ? { version: row.version } : {}),
      error: null,
    }
    this.renderAll()
    this.focusActiveEditorInput(seedInput !== undefined)
  }

  private cancelActiveEdit(): void {
    if (this.editor.status !== 'editing') return
    const { id, field } = this.editor
    const rowIndex = this.visibleRows.findIndex((r) => r.id === id)
    this.pendingCellToOpen = null
    this.suppressFocusOut = true
    this.editor = { status: 'idle' }
    if (this.banner?.text === this.options.messages.finishEditHint) {
      this.banner = null
    }
    this.focusTarget = { id, field, fallbackRowIndex: rowIndex >= 0 ? rowIndex : 0 }
    this.renderAll()
    this.focusActiveCell()
    this.suppressFocusOut = false
  }

  private async commitActiveEdit(restoreFocus = true): Promise<boolean> {
    if (this.editor.status !== 'editing') return false
    const currentEdit = this.editor
    const col = this.options.columnMap.get(currentEdit.field)
    if (!col) return false
    const row = this.visibleRows.find((r) => r.id === currentEdit.id)
    if (!row) return false

    const parsed = parseEditorInput(col, currentEdit.rawInput, this.options.messages)
    if (!parsed.ok) {
      this.suppressFocusOut = true
      this.editor = { ...currentEdit, error: parsed.error }
      this.renderAll()
      this.focusActiveEditorInput()
      this.suppressFocusOut = false
      return false
    }

    const validationError = validateCellValue(
      col,
      parsed.value,
      row,
      this.options.columns,
      this.options.messages,
    )
    if (validationError !== null) {
      this.suppressFocusOut = true
      this.editor = { ...currentEdit, draftValue: parsed.value, error: validationError }
      this.renderAll()
      this.focusActiveEditorInput()
      this.suppressFocusOut = false
      return false
    }

    // No-op if value is identical to initial value: zero request, zero event
    if (parsed.value === currentEdit.initialValue) {
      const rowIndex = this.visibleRows.findIndex((r) => r.id === currentEdit.id)
      this.suppressFocusOut = true
      this.editor = { status: 'idle' }
      this.focusTarget = {
        id: currentEdit.id,
        field: currentEdit.field,
        fallbackRowIndex: rowIndex >= 0 ? rowIndex : 0,
      }
      this.renderAll()
      if (restoreFocus) {
        this.focusActiveCell()
      }
      this.suppressFocusOut = false
      return true
    }

    const hadFocusInside = restoreFocus && this.root.contains(document.activeElement)

    if (this.options.mode === 'local' && this.localStore) {
      this.suppressFocusOut = true
      const { previous } = this.localStore.updateCell(currentEdit.id, currentEdit.field, parsed.value)
      this.undoStack.push([
        {
          id: currentEdit.id,
          field: currentEdit.field,
          previous,
          value: parsed.value,
        },
      ])
      if (this.undoStack.length > 100) {
        this.undoStack.shift()
      }
      this.redoStack.length = 0
      this.editor = { status: 'idle' }
      this.rebuildFilterValues()
      this.refreshLocal(false)
      this.setBanner({ kind: 'success', text: this.options.messages.localChanged })
      if (hadFocusInside) {
        this.reconcileFocusAfterRender(true)
      }
      this.suppressFocusOut = false
      this.emit('change', {
        id: currentEdit.id,
        field: currentEdit.field,
        previous,
        value: parsed.value,
      })
      return true
    }

    // Remote commit
    if (!this.remote) return false
    const version = currentEdit.version ?? row.version
    if (!version) {
      this.editor = { ...currentEdit, error: this.options.messages.unknownStatus }
      this.renderAll()
      return false
    }

    this.suppressFocusOut = true
    this.editor = {
      status: 'saving',
      id: currentEdit.id,
      field: currentEdit.field,
      initialValue: currentEdit.initialValue,
      draftValue: parsed.value,
      rawInput: currentEdit.rawInput,
      version,
    }
    this.setBanner({ kind: 'info', text: this.options.messages.saving })
    this.renderAll()
    this.suppressFocusOut = false

    const updateResult = await this.remote.update({
      id: currentEdit.id,
      field: currentEdit.field,
      value: parsed.value,
      version,
    })

    if (this.disposed || updateResult.status === 'aborted') {
      return false
    }

    const focusStillInside = hadFocusInside && this.root.contains(document.activeElement)

    if (updateResult.status === 'ok') {
      const serverRow = updateResult.row
      const idx = this.visibleRows.findIndex((r) => r.id === serverRow.id)
      if (idx >= 0) {
        this.visibleRows[idx] = serverRow
      }
      const finalValue = serverRow[currentEdit.field] ?? null
      this.editor = { status: 'idle' }
      this.setBanner({ kind: 'success', text: this.options.messages.saved })
      this.renderAll()
      if (focusStillInside) {
        this.focusActiveCell()
      }
      this.emit('change', {
        id: currentEdit.id,
        field: currentEdit.field,
        previous: currentEdit.initialValue,
        value: finalValue,
      })

      // Refresh list from server without overwriting commit success if refresh fails
      await this.loadRemoteInternal(false, true)
      return true
    }

    // Error handling per INTEGRATION.md
    const err = updateResult.error

    if (err.code === 'validation') {
      this.suppressFocusOut = true
      this.editor = {
        status: 'editing',
        id: currentEdit.id,
        field: currentEdit.field,
        initialValue: currentEdit.initialValue,
        draftValue: parsed.value,
        rawInput: currentEdit.rawInput,
        version,
        error: err.message,
      }
      this.setBanner(null)
      this.renderAll()
      if (focusStillInside) {
        this.focusActiveEditorInput()
      }
      this.suppressFocusOut = false
      this.emit('error', err)
      return false
    }

    if (err.code === 'conflict' && err.current) {
      this.editor = {
        status: 'conflict',
        id: currentEdit.id,
        field: currentEdit.field,
        initialValue: currentEdit.initialValue,
        draftValue: parsed.value,
        serverRow: err.current,
      }
      this.setBanner(null, err.message)
      this.renderAll()
      this.emit('error', err)
      return false
    }

    if (err.code === 'forbidden') {
      this.editor = { status: 'idle' }
      this.setBanner({ kind: 'error', text: err.message })
      this.renderAll()
      if (focusStillInside) {
        this.focusActiveCell()
      }
      this.emit('error', err)
      return false
    }

    if (err.code === 'missing') {
      this.editor = { status: 'idle' }
      this.setBanner({ kind: 'warning', text: err.message })
      this.renderAll()
      this.emit('error', err)
      await this.loadRemoteInternal(false)
      return false
    }

    // unknown (timeout, 5xx, network, corrupted response)
    this.editor = {
      status: 'uncertain',
      id: currentEdit.id,
      field: currentEdit.field,
      initialValue: currentEdit.initialValue,
      draftValue: parsed.value,
      rawInput: currentEdit.rawInput,
      version,
      message: err.message,
      missingFromPage: false,
    }
    this.setBanner({
      kind: 'warning',
      text: this.options.messages.unknownStatus,
      action: 'checkStatus',
    })
    this.renderAll()
    this.emit('error', err)
    return false
  }

  private performUndo(): void {
    if (!this.localStore || this.undoStack.length === 0) return
    const batch = this.undoStack.pop()
    if (!batch || batch.length === 0) return
    const applied: Array<{ id: string; field: string; previous: Value; value: Value }> = []
    for (let i = batch.length - 1; i >= 0; i--) {
      const entry = batch[i]
      if (!entry || !this.localStore.hasId(entry.id)) continue
      const { previous } = this.localStore.updateCell(entry.id, entry.field, entry.previous)
      applied.push({ id: entry.id, field: entry.field, previous, value: entry.previous })
    }
    this.redoStack.push(batch)
    this.rebuildFilterValues()
    this.refreshLocal(false)
    this.setBanner({ kind: 'info', text: this.options.messages.localChanged })
    for (const ch of applied) {
      this.emit('change', ch)
    }
  }

  private performRedo(): void {
    if (!this.localStore || this.redoStack.length === 0) return
    const batch = this.redoStack.pop()
    if (!batch || batch.length === 0) return
    const applied: Array<{ id: string; field: string; previous: Value; value: Value }> = []
    for (const entry of batch) {
      if (!this.localStore.hasId(entry.id)) continue
      const { previous } = this.localStore.updateCell(entry.id, entry.field, entry.value)
      applied.push({ id: entry.id, field: entry.field, previous, value: entry.value })
    }
    this.undoStack.push(batch)
    this.rebuildFilterValues()
    this.refreshLocal(false)
    this.setBanner({ kind: 'info', text: this.options.messages.localChanged })
    for (const ch of applied) {
      this.emit('change', ch)
    }
  }

  private resolveConflictUseServer(): void {
    if (this.editor.status !== 'conflict') return
    const { id, field, serverRow } = this.editor
    const idx = this.visibleRows.findIndex((r) => r.id === id)
    if (idx >= 0) {
      this.visibleRows[idx] = cloneRow(serverRow, this.options.columns)
    }
    this.editor = { status: 'idle' }
    this.focusTarget = { id, field, fallbackRowIndex: idx >= 0 ? idx : 0 }
    this.setBanner({ kind: 'info', text: this.options.messages.useServerData })
    this.renderAll()
    this.focusActiveCell()
  }

  private resolveConflictReviewDraft(): void {
    if (this.editor.status !== 'conflict') return
    const { id, field, draftValue, serverRow } = this.editor
    const col = this.options.columnMap.get(field)
    if (!col) return

    const idx = this.visibleRows.findIndex((r) => r.id === id)
    if (idx >= 0) {
      this.visibleRows[idx] = cloneRow(serverRow, this.options.columns)
    }
    const serverVal = serverRow[field] ?? null
    this.editor = {
      status: 'editing',
      id,
      field,
      initialValue: serverVal,
      draftValue,
      rawInput: formatEditorValue(col, draftValue),
      version: serverRow.version,
      error: null,
    }
    this.setBanner(null)
    this.renderAll()
    this.focusActiveEditorInput()
  }

  private async verifyUncertainStatus(): Promise<void> {
    if (this.editor.status !== 'uncertain' || !this.remote) return
    const uncertain = this.editor
    const col = this.options.columnMap.get(uncertain.field)
    if (!col) return

    this.setBanner({ kind: 'info', text: this.options.messages.loading })
    const result = await this.remote.load(this.query)
    if (this.disposed || result.status === 'stale') return

    if (result.status === 'error') {
      this.setBanner({
        kind: 'warning',
        text: this.options.messages.unknownStatus,
        action: 'checkStatus',
      })
      this.emit('error', result.error)
      return
    }

    this.visibleRows = result.rows
    this.total = result.total
    this.totalPages = Math.max(1, Math.ceil(this.total / this.query.pageSize))
    this.listStatus = this.visibleRows.length === 0 ? 'empty' : 'ready'

    const serverRow = result.rows.find((r) => r.id === uncertain.id)
    if (!serverRow) {
      this.editor = { ...uncertain, missingFromPage: true }
      this.setBanner({
        kind: 'warning',
        text: this.options.messages.missingFromPageHint,
        action: 'discardDraft',
      })
      this.renderAll()
      return
    }

    const serverVal = serverRow[uncertain.field] ?? null
    if (serverVal === uncertain.draftValue) {
      // Value matches server: do not claim who saved or emit duplicate change
      this.editor = { status: 'idle' }
      this.setBanner({ kind: 'success', text: this.options.messages.valueMatchesServer })
      this.renderAll()
      this.focusActiveCell()
      return
    }

    if (serverRow.version !== uncertain.version) {
      this.editor = {
        status: 'conflict',
        id: uncertain.id,
        field: uncertain.field,
        initialValue: uncertain.initialValue,
        draftValue: uncertain.draftValue,
        serverRow,
      }
      this.setBanner(null, this.options.messages.conflict)
      this.renderAll()
      return
    }

    // Same version on server -> allow manual re-confirmation
    this.editor = {
      status: 'editing',
      id: uncertain.id,
      field: uncertain.field,
      initialValue: uncertain.initialValue,
      draftValue: uncertain.draftValue,
      rawInput: uncertain.rawInput,
      version: serverRow.version,
      error: null,
    }
    this.setBanner(null)
    this.renderAll()
    this.focusActiveEditorInput()
  }

  private discardDraft(): void {
    if (this.editor.status !== 'uncertain' && this.editor.status !== 'conflict') return
    this.editor = { status: 'idle' }
    this.setBanner(null)
    this.renderAll()
    this.focusActiveCell()
  }

  // --- Focus Management ---

  private setFocusTarget(id: string, field: string, fallbackRowIndex: number, focusDom: boolean): void {
    const prev = this.focusTarget
    this.focusTarget = { id, field, fallbackRowIndex }

    // Update active cell attributes and Edit button in place so the <td> node
    // is preserved between the first and second click of a real browser dblclick.
    if (prev && prev.id === id && prev.field === field) {
      if (focusDom) {
        this.focusActiveCell()
      }
      return
    }

    const cells = this.tbody.querySelectorAll<HTMLTableCellElement>('td[data-fg-row-id]')
    for (const cell of cells) {
      const cellId = cell.dataset['fgRowId']
      const cellField = cell.dataset['fgField']
      const isNowActive = cellId === id && cellField === field

      if (cell.classList.contains('fg-td-active') && !isNowActive) {
        cell.classList.remove('fg-td-active')
        cell.tabIndex = -1
      } else if (isNowActive) {
        cell.classList.add('fg-td-active')
        cell.tabIndex = 0
      }
    }

    if (focusDom) {
      this.focusActiveCell()
    }
  }

  private reconcileFocusAfterRender(shouldMoveFocus: boolean): void {
    if (this.visibleRows.length === 0) {
      this.focusTarget = null
      if (shouldMoveFocus) {
        this.searchInput.focus()
      }
      return
    }

    const firstCol = this.options.columns[0]
    if (!firstCol) return

    if (!this.focusTarget) {
      const firstRow = this.visibleRows[0]
      if (firstRow) {
        this.focusTarget = { id: firstRow.id, field: firstCol.field, fallbackRowIndex: 0 }
      }
      return
    }

    const exactIdx = this.visibleRows.findIndex((r) => r.id === this.focusTarget?.id)
    if (exactIdx >= 0) {
      this.focusTarget = {
        id: this.focusTarget.id,
        field: this.focusTarget.field,
        fallbackRowIndex: exactIdx,
      }
    } else {
      const clampedIdx = Math.min(this.focusTarget.fallbackRowIndex, this.visibleRows.length - 1)
      const fallbackRow = this.visibleRows[Math.max(0, clampedIdx)]
      if (fallbackRow) {
        this.focusTarget = {
          id: fallbackRow.id,
          field: this.focusTarget.field,
          fallbackRowIndex: Math.max(0, clampedIdx),
        }
      }
    }

    if (shouldMoveFocus) {
      this.focusActiveCell()
    }
  }

  private focusActiveCell(): void {
    if (!this.focusTarget) return
    const { id, field } = this.focusTarget
    const cells = this.tbody.querySelectorAll<HTMLTableCellElement>('td[data-fg-row-id]')
    for (const cell of cells) {
      if (cell.dataset['fgRowId'] === id && cell.dataset['fgField'] === field) {
        cell.focus()
        return
      }
    }
  }

  private focusActiveEditorInput(caretAtEnd = false): void {
    const input = this.tbody.querySelector<HTMLElement>('.fg-editor-input, .fg-editor-checkbox')
    if (input) {
      input.focus()
      if (input instanceof HTMLInputElement && input.type === 'text') {
        if (caretAtEnd) {
          const len = input.value.length
          input.setSelectionRange(len, len)
        } else {
          input.select()
        }
      }
    }
  }

  // --- Rendering ---

  private rebuildFilterValues(): void {
    this.filterValSelect.textContent = ''
    const allOpt = document.createElement('option')
    allOpt.value = ''
    allOpt.textContent = this.options.messages.filterAllValues
    this.filterValSelect.append(allOpt)

    if (!this.filterColumnField) {
      this.filterValSelect.disabled = true
      return
    }

    const col = this.options.columnMap.get(this.filterColumnField)
    if (!col) {
      this.filterValSelect.disabled = true
      return
    }

    let values: Value[] = []
    if (col.type === 'checkbox') {
      values = col.required ? [true, false] : [true, false, null]
    } else if (col.type === 'select') {
      values = col.required ? [...col.options] : [...col.options, null]
    } else if (this.localStore) {
      values = this.localStore.getDistinctValues(col.field)
    } else {
      const seen = new Set<Value>()
      for (const row of this.visibleRows) {
        seen.add(row[col.field] ?? null)
      }
      values = Array.from(seen)
    }

    for (const val of values) {
      const opt = document.createElement('option')
      opt.value = JSON.stringify(val)
      opt.textContent = formatCellValue(col, val, this.options.locale, this.options.messages)
      this.filterValSelect.append(opt)
    }

    this.filterValSelect.disabled = this.isQueryLocked()
    this.syncFilterValSelect()
  }

  private syncFilterValSelect(): void {
    if (this.query.filter && this.query.filter.field === this.filterColumnField) {
      this.filterValSelect.value = JSON.stringify(this.query.filter.value)
    } else {
      this.filterValSelect.value = ''
    }
  }

  private renderAll(): void {
    const locked = this.isQueryLocked()
    this.searchInput.disabled = locked
    this.filterColSelect.disabled = locked
    this.filterValSelect.disabled = locked || this.filterColumnField === ''
    this.resetBtn.disabled = locked
    if (this.addRowBtn) {
      this.addRowBtn.disabled = locked
    }
    this.pageSizeSelect.disabled = locked

    this.renderStatusBar()
    this.renderConflictPanel()
    this.renderHeader()
    this.renderBody()
    this.renderSummaryFooter()
    this.renderFooter()
  }

  private renderStatusBar(): void {
    this.statusBar.textContent = ''
    if (!this.banner) {
      this.statusBar.hidden = true
      this.statusBar.className = 'fg-status-bar'
      return
    }

    this.statusBar.hidden = false
    this.statusBar.className = `fg-status-bar fg-status-${this.banner.kind}`

    const textSpan = document.createElement('span')
    textSpan.textContent = this.banner.text
    this.statusBar.append(textSpan)

    if (this.banner.action) {
      const actions = document.createElement('div')
      actions.className = 'fg-status-actions'

      if (this.banner.action === 'checkStatus') {
        const checkBtn = document.createElement('button')
        checkBtn.type = 'button'
        checkBtn.className = 'fg-btn fg-btn-sm'
        checkBtn.dataset['fgStatusAction'] = 'checkStatus'
        checkBtn.textContent = this.options.messages.checkStatus

        const discardBtn = document.createElement('button')
        discardBtn.type = 'button'
        discardBtn.className = 'fg-btn fg-btn-sm'
        discardBtn.dataset['fgStatusAction'] = 'discardDraft'
        discardBtn.textContent = this.options.messages.discardDraft

        actions.append(checkBtn, discardBtn)
      } else if (this.banner.action === 'discardDraft') {
        const checkBtn = document.createElement('button')
        checkBtn.type = 'button'
        checkBtn.className = 'fg-btn fg-btn-sm'
        checkBtn.dataset['fgStatusAction'] = 'checkStatus'
        checkBtn.textContent = this.options.messages.checkStatus

        const discardBtn = document.createElement('button')
        discardBtn.type = 'button'
        discardBtn.className = 'fg-btn fg-btn-sm'
        discardBtn.dataset['fgStatusAction'] = 'discardDraft'
        discardBtn.textContent = this.options.messages.discardDraft

        actions.append(checkBtn, discardBtn)
      } else if (this.banner.action === 'retry' || this.banner.action === 'reload') {
        const btn = document.createElement('button')
        btn.type = 'button'
        btn.className = 'fg-btn fg-btn-sm'
        btn.dataset['fgStatusAction'] = this.banner.action
        btn.textContent =
          this.banner.action === 'retry'
            ? this.options.messages.retry
            : this.options.messages.reload
        actions.append(btn)
      }

      this.statusBar.append(actions)
    }
  }

  private renderConflictPanel(): void {
    this.conflictPanel.textContent = ''
    if (this.editor.status !== 'conflict') {
      this.conflictPanel.hidden = true
      return
    }

    const col = this.options.columnMap.get(this.editor.field)
    if (!col) return

    this.conflictPanel.hidden = false
    const title = document.createElement('p')
    title.className = 'fg-conflict-title'
    title.textContent = `${this.options.messages.conflict} (${this.editor.id} · ${col.title})`

    const grid = document.createElement('div')
    grid.className = 'fg-conflict-grid'

    const items: Array<{ label: string; value: Value }> = [
      { label: this.options.messages.conflictInitial, value: this.editor.initialValue },
      { label: this.options.messages.conflictDraft, value: this.editor.draftValue },
      {
        label: this.options.messages.conflictServer,
        value: this.editor.serverRow[this.editor.field] ?? null,
      },
    ]

    for (const item of items) {
      const box = document.createElement('div')
      box.className = 'fg-conflict-item'
      const lbl = document.createElement('span')
      lbl.className = 'fg-conflict-label'
      lbl.textContent = item.label
      const val = document.createElement('span')
      val.className = 'fg-conflict-val'
      val.textContent = formatCellValue(col, item.value, this.options.locale, this.options.messages)
      box.append(lbl, val)
      grid.append(box)
    }

    const actions = document.createElement('div')
    actions.className = 'fg-status-actions'

    const useServerBtn = document.createElement('button')
    useServerBtn.type = 'button'
    useServerBtn.className = 'fg-btn'
    useServerBtn.dataset['fgConflictAction'] = 'useServer'
    useServerBtn.textContent = this.options.messages.useServerData

    const reviewBtn = document.createElement('button')
    reviewBtn.type = 'button'
    reviewBtn.className = 'fg-btn fg-btn-primary'
    reviewBtn.dataset['fgConflictAction'] = 'reviewDraft'
    reviewBtn.textContent = this.options.messages.reviewDraft

    actions.append(useServerBtn, reviewBtn)
    this.conflictPanel.append(title, grid, actions)
  }

  private renderHeader(): void {
    this.theadRow.textContent = ''
    const locked = this.isQueryLocked()

    for (const col of this.columns) {
      const th = document.createElement('th')
      th.className = isNumericColumn(col) ? 'fg-th fg-th-num' : 'fg-th'
      th.setAttribute('role', 'columnheader')
      th.setAttribute('scope', 'col')
      th.dataset['fgColField'] = col.field
      th.draggable = !locked

      const isSorted = this.query.sort?.field === col.field
      const sortDir = isSorted ? this.query.sort?.direction : undefined
      th.setAttribute(
        'aria-sort',
        sortDir === 'asc' ? 'ascending' : sortDir === 'desc' ? 'descending' : 'none',
      )

      const btn = document.createElement('button')
      btn.type = 'button'
      btn.className = 'fg-sort-btn'
      btn.dataset['fgSort'] = col.field
      btn.disabled = locked

      const titleSpan = document.createElement('span')
      titleSpan.textContent = col.title

      const indicator = document.createElement('span')
      indicator.className = 'fg-sort-indicator'
      indicator.setAttribute('aria-hidden', 'true')
      indicator.textContent = sortDir === 'asc' ? '▲' : sortDir === 'desc' ? '▼' : '↕'

      const defaultWidth =
        col.field === 'id'
          ? 96
          : col.type === 'checkbox'
            ? 90
            : col.type === 'number'
              ? 104
              : col.type === 'currency'
                ? 148
                : col.type === 'date'
                  ? 136
                  : 180
      const savedWidth = this.colWidths.get(col.field) ?? defaultWidth
      th.style.width = `${savedWidth}px`

      btn.append(titleSpan, indicator)

      const resizer = document.createElement('span')
      resizer.className = 'fg-col-resizer'
      resizer.dataset['fgResize'] = col.field
      resizer.setAttribute('aria-hidden', 'true')

      th.append(btn, resizer)
      this.theadRow.append(th)
    }

    if (this.options.allowDelete) {
      const thAction = document.createElement('th')
      thAction.className = 'fg-th fg-th-actions'
      thAction.setAttribute('role', 'columnheader')
      thAction.setAttribute('scope', 'col')
      thAction.textContent = this.options.messages.actionsColumn
      this.theadRow.append(thAction)
    }
  }

  private renderBody(): void {
    this.tbody.textContent = ''
    const colSpan = this.columns.length + (this.options.allowDelete ? 1 : 0)

    if (this.listStatus === 'loading' && this.visibleRows.length === 0) {
      this.renderStateRow(colSpan, this.options.messages.loading)
      return
    }

    if (this.listStatus === 'failed' && this.visibleRows.length === 0) {
      const showRetry = this.banner?.action === 'retry'
      this.renderStateRow(
        colSpan,
        this.banner?.text ?? this.options.messages.loadError,
        showRetry ? { label: this.options.messages.retry, attr: 'data-fg-status-action', value: 'retry' } : undefined,
      )
      return
    }

    if (this.visibleRows.length === 0) {
      const hasActiveQuery = this.query.search.trim().length > 0 || this.query.filter !== undefined
      if (hasActiveQuery) {
        this.renderStateRow(colSpan, this.options.messages.noResults, {
          label: this.options.messages.reset,
          attr: 'data-fg-inline-reset',
          value: 'true',
        })
      } else {
        this.renderStateRow(colSpan, this.options.messages.empty)
      }
      return
    }

    const fragment = document.createDocumentFragment()
    const firstRowId = this.visibleRows[0]?.id
    const firstField = this.columns[0]?.field

    for (let rIdx = 0; rIdx < this.visibleRows.length; rIdx++) {
      const row = this.visibleRows[rIdx]
      if (!row) continue

      const tr = document.createElement('tr')
      tr.className = 'fg-tr'
      tr.setAttribute('role', 'row')
      tr.dataset['fgRowId'] = row.id
      const savedRowHeight = this.rowHeights.get(row.id)
      if (savedRowHeight !== undefined) {
        tr.style.height = `${savedRowHeight}px`
        if (savedRowHeight > 48) {
          tr.classList.add('fg-tr-tall')
        }
      }

      for (let cIdx = 0; cIdx < this.columns.length; cIdx++) {
        const col = this.columns[cIdx]
        if (!col) continue
        const td = document.createElement('td')
        const isEditingThis =
          (this.editor.status === 'editing' || this.editor.status === 'saving') &&
          this.editor.id === row.id &&
          this.editor.field === col.field

        const isActiveCell =
          this.focusTarget !== null
            ? this.focusTarget.id === row.id && this.focusTarget.field === col.field
            : row.id === firstRowId && col.field === firstField

        const inRange = isCellInRange(rIdx, cIdx, this.selectionRange)

        const classes = ['fg-td']
        if (isNumericColumn(col)) classes.push('fg-td-num')
        if (!col.editable) classes.push('fg-td-readonly')
        if (isActiveCell && !isEditingThis) classes.push('fg-td-active')
        if (inRange && !isEditingThis) classes.push('fg-td-in-range')
        if (isEditingThis) classes.push('fg-td-editing')
        td.className = classes.join(' ')

        td.setAttribute('role', 'gridcell')
        td.setAttribute('aria-readonly', col.editable ? 'false' : 'true')
        td.dataset['fgRowId'] = row.id
        td.dataset['fgField'] = col.field
        td.tabIndex = isActiveCell && !isEditingThis ? 0 : -1

        if (isEditingThis) {
          td.append(this.buildEditorElement(row, col))
        } else {
          const val = row[col.field] ?? null
          const formatted = formatCellValue(col, val, this.options.locale, this.options.messages)
          if (col.highlight) {
            const tone = col.highlight(val, Object.freeze(cloneRow(row, this.options.columns)))
            if (tone === 'warning' || tone === 'danger' || tone === 'success') {
              td.classList.add(`fg-tone-${tone}`)
            }
          }
          const inner = document.createElement('div')
          inner.className = 'fg-cell-inner'

          const textSpan = document.createElement('span')
          textSpan.className = 'fg-cell-text'
          textSpan.textContent = formatted
          if (formatted.length > 24) {
            textSpan.title = formatted
          }
          inner.append(textSpan)

          td.append(inner)
        }

        if (cIdx === 0) {
          const rowResizer = document.createElement('span')
          rowResizer.className = 'fg-row-resizer'
          rowResizer.dataset['fgRowResize'] = row.id
          rowResizer.setAttribute('aria-hidden', 'true')
          td.append(rowResizer)
        }

        tr.append(td)
      }

      if (this.options.allowDelete) {
        const tdAction = document.createElement('td')
        tdAction.className = 'fg-td fg-td-actions'
        tdAction.setAttribute('role', 'gridcell')
        const wrap = document.createElement('div')
        wrap.className = 'fg-row-actions'

        if (this.pendingDeleteId === row.id) {
          const confirmBtn = document.createElement('button')
          confirmBtn.type = 'button'
          confirmBtn.className = 'fg-btn fg-btn-danger fg-btn-sm'
          confirmBtn.dataset['fgDeleteAction'] = 'confirm'
          confirmBtn.dataset['fgRowId'] = row.id
          confirmBtn.textContent = this.options.messages.confirmDelete

          const cancelBtn = document.createElement('button')
          cancelBtn.type = 'button'
          cancelBtn.className = 'fg-btn fg-btn-sm'
          cancelBtn.dataset['fgDeleteAction'] = 'cancel'
          cancelBtn.textContent = this.options.messages.cancel

          wrap.append(confirmBtn, cancelBtn)
        } else {
          const delBtn = document.createElement('button')
          delBtn.type = 'button'
          delBtn.className = 'fg-btn fg-btn-sm'
          delBtn.dataset['fgDeleteAction'] = 'ask'
          delBtn.dataset['fgRowId'] = row.id
          delBtn.textContent = this.options.messages.deleteRow
          delBtn.setAttribute('aria-label', `${this.options.messages.deleteRow} ${row.id}`)
          wrap.append(delBtn)
        }

        tdAction.append(wrap)
        tr.append(tdAction)
      }

      fragment.append(tr)
    }

    this.tbody.append(fragment)
  }

  private renderSummaryFooter(): void {
    this.tfoot.textContent = ''
    const hasSummary = this.columns.some((c) => c.summary !== undefined)
    if (!hasSummary || this.visibleRows.length === 0) {
      return
    }

    const sourceRows =
      this.options.mode === 'local' && this.localStore
        ? this.localStore.query(
            { ...this.query, page: 1, pageSize: Math.max(1, this.total) },
            this.options.columnMap,
            this.options.locale,
          ).rows
        : this.visibleRows

    const tr = document.createElement('tr')
    tr.className = 'fg-summary-row'
    tr.setAttribute('role', 'row')

    for (let i = 0; i < this.columns.length; i++) {
      const col = this.columns[i]
      if (!col) continue
      const td = document.createElement('td')
      td.className = isNumericColumn(col) ? 'fg-td fg-td-num fg-summary-cell' : 'fg-td fg-summary-cell'
      td.dataset['fgSummaryField'] = col.field

      if (col.summary) {
        const val = computeSummaryValue(sourceRows, col)
        td.textContent =
          val === null
            ? this.options.messages.emptyValue
            : col.summary === 'count'
              ? String(val)
              : formatCellValue(col, val, this.options.locale, this.options.messages)
      } else if (i === 0) {
        td.textContent = 'Total'
      }

      tr.append(td)
    }

    if (this.options.allowDelete) {
      const tdEmpty = document.createElement('td')
      tdEmpty.className = 'fg-td fg-summary-cell'
      tr.append(tdEmpty)
    }

    this.tfoot.append(tr)
  }

  private renderStateRow(
    colSpan: number,
    message: string,
    button?: { label: string; attr: string; value: string },
  ): void {
    const tr = document.createElement('tr')
    tr.setAttribute('role', 'row')
    const td = document.createElement('td')
    td.className = 'fg-state-cell'
    td.colSpan = colSpan

    const wrap = document.createElement('div')
    wrap.className = 'fg-state-content'
    const text = document.createElement('span')
    text.textContent = message
    wrap.append(text)

    if (button) {
      const btn = document.createElement('button')
      btn.type = 'button'
      btn.className = 'fg-btn'
      btn.setAttribute(button.attr, button.value)
      btn.textContent = button.label
      wrap.append(btn)
    }

    td.append(wrap)
    tr.append(td)
    this.tbody.append(tr)
  }

  private buildEditorElement(row: Row, col: NormalizedColumn): HTMLDivElement {
    const isSaving = this.editor.status === 'saving'
    const rawInput =
      this.editor.status === 'editing' || this.editor.status === 'saving'
        ? this.editor.rawInput
        : ''
    const errorText = this.editor.status === 'editing' ? this.editor.error : null
    const errorId = `${this.instanceId}-editor-err`
    const editorLabel = interpolateMessage(this.options.messages.editorLabel, {
      column: col.title,
      id: row.id,
    })

    const container = document.createElement('div')
    container.className = 'fg-editor'

    const rowEl = document.createElement('div')
    rowEl.className = 'fg-editor-row'

    let control: HTMLElement
    if (col.type === 'select') {
      const select = document.createElement('select')
      select.className = 'fg-select fg-editor-input'
      select.setAttribute('aria-label', editorLabel)
      select.disabled = isSaving
      if (!col.required) {
        const emptyOpt = document.createElement('option')
        emptyOpt.value = ''
        emptyOpt.textContent = this.options.messages.emptyValue
        select.append(emptyOpt)
      }
      for (const optVal of col.options) {
        const opt = document.createElement('option')
        opt.value = optVal
        opt.textContent = optVal
        select.append(opt)
      }
      select.value = typeof rawInput === 'string' ? rawInput : ''
      control = select
    } else if (col.type === 'checkbox') {
      const wrap = document.createElement('label')
      wrap.className = 'fg-editor-checkbox-wrap'
      const cb = document.createElement('input')
      cb.type = 'checkbox'
      cb.className = 'fg-editor-checkbox'
      cb.setAttribute('aria-label', editorLabel)
      cb.checked = rawInput === true
      cb.disabled = isSaving
      if (errorText) {
        cb.setAttribute('aria-invalid', 'true')
        cb.setAttribute('aria-describedby', errorId)
      }
      const lbl = document.createElement('span')
      lbl.textContent = cb.checked
        ? this.options.messages.booleanTrue
        : this.options.messages.booleanFalse
      wrap.append(cb, lbl)
      control = wrap
    } else {
      const input = document.createElement('input')
      input.type = 'text'
      input.className = 'fg-input fg-editor-input'
      input.setAttribute('aria-label', editorLabel)
      input.autocomplete = 'off'
      input.disabled = isSaving
      if (col.type === 'number' || col.type === 'currency') {
        input.inputMode = 'decimal'
      } else if (col.type === 'date') {
        input.inputMode = 'numeric'
        input.placeholder = 'YYYY-MM-DD'
      }
      input.value = typeof rawInput === 'string' ? rawInput : String(rawInput)
      control = input
    }

    if (errorText && (control instanceof HTMLInputElement || control instanceof HTMLSelectElement)) {
      control.setAttribute('aria-invalid', 'true')
      control.setAttribute('aria-describedby', errorId)
    }

    rowEl.append(control)
    container.append(rowEl)

    if (errorText) {
      const errEl = document.createElement('div')
      errEl.id = errorId
      errEl.className = 'fg-editor-error'
      errEl.setAttribute('role', 'alert')

      const icon = document.createElement('span')
      icon.setAttribute('aria-hidden', 'true')
      icon.textContent = '!'

      const msg = document.createElement('span')
      msg.textContent = errorText

      errEl.append(icon, msg)
      container.append(errEl)
    }

    return container
  }

  private renderFooter(): void {
    const locked = this.isQueryLocked()
    if (this.total === 0) {
      this.rangeEl.textContent = this.options.messages.rangeEmpty
    } else {
      const start = (this.query.page - 1) * this.query.pageSize + 1
      const end = Math.min(start + this.visibleRows.length - 1, this.total)
      this.rangeEl.textContent = interpolateMessage(this.options.messages.rangeSummary, {
        start,
        end,
        total: this.total,
      })
    }

    this.pageInfoEl.textContent = interpolateMessage(this.options.messages.pageInfo, {
      page: this.query.page,
      totalPages: this.totalPages,
    })

    this.prevBtn.disabled = locked || this.query.page <= 1
    this.nextBtn.disabled = locked || this.query.page >= this.totalPages
  }
}
