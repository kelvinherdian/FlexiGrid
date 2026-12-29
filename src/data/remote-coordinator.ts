import type { Adapter, GridError, Patch, Query, RemoteRow, Row } from '../types'
import { applyRowFormulas } from '../core/formula'
import type { MessageCatalog } from '../core/messages'
import { sanitizeAndCloneRemoteRow, type NormalizedColumn } from '../core/schema'

export interface LoadSuccess {
  readonly status: 'ok'
  readonly seq: number
  readonly rows: RemoteRow[]
  readonly total: number
}

export interface LoadStale {
  readonly status: 'stale'
}

export interface LoadFailure {
  readonly status: 'error'
  readonly seq: number
  readonly error: GridError
}

export type LoadResult = LoadSuccess | LoadStale | LoadFailure

export interface UpdateSuccess {
  readonly status: 'ok'
  readonly row: RemoteRow
}

export interface UpdateAborted {
  readonly status: 'aborted'
}

export interface UpdateFailure {
  readonly status: 'error'
  readonly error: GridError
}

export type UpdateResult = UpdateSuccess | UpdateAborted | UpdateFailure

function isAbortError(err: unknown): boolean {
  return (
    err instanceof Error &&
    (err.name === 'AbortError' || err.message.toLowerCase().includes('aborted'))
  )
}

function isGridErrorLike(err: unknown): err is {
  code: unknown
  message?: unknown
  current?: unknown
} {
  return typeof err === 'object' && err !== null && 'code' in err
}

function normalizeError(
  err: unknown,
  defaultCode: GridError['code'],
  columns: readonly NormalizedColumn[],
  columnMap: ReadonlyMap<string, NormalizedColumn>,
  formulaOrder: readonly string[],
  messages: MessageCatalog,
): GridError {
  if (isGridErrorLike(err)) {
    const code = err.code
    const msg =
      typeof err.message === 'string' && err.message.trim().length > 0
        ? err.message.trim()
        : undefined

    if (code === 'forbidden') {
      return { code: 'forbidden', message: msg ?? messages.forbidden }
    }
    if (code === 'missing') {
      return { code: 'missing', message: msg ?? messages.missing }
    }
    if (code === 'validation') {
      return { code: 'validation', message: msg ?? messages.invalid }
    }
    if (code === 'conflict') {
      if (err.current !== undefined) {
        try {
          const validCurrent = applyRowFormulas(
            sanitizeAndCloneRemoteRow(err.current, columns),
            columnMap,
            formulaOrder,
          ) as RemoteRow
          return {
            code: 'conflict',
            message: msg ?? messages.conflict,
            current: validCurrent,
          }
        } catch {
          return {
            code: 'unknown',
            message: messages.unknownStatus,
          }
        }
      }
      return { code: 'unknown', message: messages.unknownStatus }
    }
    if (code === 'load') {
      return { code: 'load', message: msg ?? messages.loadError }
    }
    if (code === 'unknown') {
      return { code: 'unknown', message: msg ?? messages.unknownStatus }
    }
  }

  return {
    code: defaultCode,
    message: defaultCode === 'load' ? messages.loadError : messages.unknownStatus,
  }
}

export class RemoteCoordinator {
  private readonly adapter: Adapter
  private readonly columns: readonly NormalizedColumn[]
  private readonly columnMap: ReadonlyMap<string, NormalizedColumn>
  private readonly formulaOrder: readonly string[]
  private readonly messages: MessageCatalog
  private loadSeq = 0
  private activeLoadController: AbortController | null = null
  private activeUpdateController: AbortController | null = null
  private activeMutationController: AbortController | null = null
  private disposed = false

  constructor(
    adapter: Adapter,
    columns: readonly NormalizedColumn[],
    columnMap: ReadonlyMap<string, NormalizedColumn>,
    formulaOrder: readonly string[],
    messages: MessageCatalog,
  ) {
    this.adapter = adapter
    this.columns = columns
    this.columnMap = columnMap
    this.formulaOrder = formulaOrder
    this.messages = messages
  }

  cancelPendingLoad(): void {
    this.loadSeq += 1
    if (this.activeLoadController) {
      this.activeLoadController.abort()
      this.activeLoadController = null
    }
  }

  async load(query: Query): Promise<LoadResult> {
    if (this.disposed) {
      return { status: 'stale' }
    }

    this.cancelPendingLoad()
    const seq = this.loadSeq
    const controller = new AbortController()
    this.activeLoadController = controller

    const queryCopy: Query = {
      page: query.page,
      pageSize: query.pageSize,
      search: query.search,
      ...(query.sort ? { sort: { ...query.sort } } : {}),
      ...(query.filter ? { filter: { ...query.filter } } : {}),
    }

    try {
      const response = await this.adapter.load(queryCopy, controller.signal)
      if (this.disposed || seq !== this.loadSeq) {
        return { status: 'stale' }
      }
      if (this.activeLoadController === controller) {
        this.activeLoadController = null
      }

      if (
        typeof response !== 'object' ||
        response === null ||
        !Array.isArray(response.rows) ||
        typeof response.total !== 'number' ||
        !Number.isInteger(response.total) ||
        response.total < 0
      ) {
        return {
          status: 'error',
          seq,
          error: { code: 'load', message: this.messages.loadError },
        }
      }

      const seenIds = new Set<string>()
      const validRows: RemoteRow[] = []
      for (const rawRow of response.rows) {
        const sanitized = applyRowFormulas(
          sanitizeAndCloneRemoteRow(rawRow, this.columns),
          this.columnMap,
          this.formulaOrder,
        ) as RemoteRow
        if (seenIds.has(sanitized.id)) {
          throw new Error(`Duplicate row id "${sanitized.id}" in adapter response.`)
        }
        seenIds.add(sanitized.id)
        validRows.push(sanitized)
      }

      return {
        status: 'ok',
        seq,
        rows: validRows,
        total: response.total,
      }
    } catch (err: unknown) {
      if (this.disposed || seq !== this.loadSeq) {
        return { status: 'stale' }
      }
      if (this.activeLoadController === controller) {
        this.activeLoadController = null
      }
      if (isAbortError(err)) {
        return { status: 'stale' }
      }
      const gridErr = normalizeError(
        err,
        'load',
        this.columns,
        this.columnMap,
        this.formulaOrder,
        this.messages,
      )
      return {
        status: 'error',
        seq,
        error: gridErr,
      }
    }
  }

  async update(patch: Patch): Promise<UpdateResult> {
    if (this.disposed) {
      return { status: 'aborted' }
    }

    // Cancel any in-flight load so it cannot overwrite the update result
    this.cancelPendingLoad()

    const controller = new AbortController()
    this.activeUpdateController = controller

    const patchCopy: Patch = {
      id: patch.id,
      field: patch.field,
      value: patch.value,
      version: patch.version,
    }

    try {
      const rawRow = await this.adapter.update(patchCopy, controller.signal)
      if (this.disposed) {
        return { status: 'aborted' }
      }
      if (this.activeUpdateController === controller) {
        this.activeUpdateController = null
      }

      try {
        const sanitized = applyRowFormulas(
          sanitizeAndCloneRemoteRow(rawRow, this.columns),
          this.columnMap,
          this.formulaOrder,
        ) as RemoteRow
        if (sanitized.id !== patch.id) {
          return {
            status: 'error',
            error: { code: 'unknown', message: this.messages.unknownStatus },
          }
        }
        return { status: 'ok', row: sanitized }
      } catch {
        // Corrupted 200 response maps to unknown per INTEGRATION.md
        return {
          status: 'error',
          error: { code: 'unknown', message: this.messages.unknownStatus },
        }
      }
    } catch (err: unknown) {
      if (this.disposed) {
        return { status: 'aborted' }
      }
      if (this.activeUpdateController === controller) {
        this.activeUpdateController = null
      }
      if (isAbortError(err)) {
        return {
          status: 'error',
          error: { code: 'unknown', message: this.messages.unknownStatus },
        }
      }
      return {
        status: 'error',
        error: normalizeError(
          err,
          'unknown',
          this.columns,
          this.columnMap,
          this.formulaOrder,
          this.messages,
        ),
      }
    }
  }

  async create(row: Row): Promise<RemoteRow> {
    if (this.disposed) {
      throw new Error('FlexiGrid instance has been destroyed.')
    }
    if (!this.adapter.create) {
      throw new Error('Remote adapter does not implement create().')
    }
    const controller = new AbortController()
    this.activeMutationController = controller
    try {
      const raw = await this.adapter.create(row, controller.signal)
      const sanitized = applyRowFormulas(
        sanitizeAndCloneRemoteRow(raw, this.columns),
        this.columnMap,
        this.formulaOrder,
      ) as RemoteRow
      return sanitized
    } finally {
      if (this.activeMutationController === controller) {
        this.activeMutationController = null
      }
    }
  }

  async remove(id: string, version: string): Promise<void> {
    if (this.disposed) {
      throw new Error('FlexiGrid instance has been destroyed.')
    }
    if (!this.adapter.remove) {
      throw new Error('Remote adapter does not implement remove().')
    }
    const controller = new AbortController()
    this.activeMutationController = controller
    try {
      await this.adapter.remove(id, version, controller.signal)
    } finally {
      if (this.activeMutationController === controller) {
        this.activeMutationController = null
      }
    }
  }

  dispose(): void {
    this.disposed = true
    this.cancelPendingLoad()
    if (this.activeUpdateController) {
      this.activeUpdateController.abort()
      this.activeUpdateController = null
    }
    if (this.activeMutationController) {
      this.activeMutationController.abort()
      this.activeMutationController = null
    }
  }
}
