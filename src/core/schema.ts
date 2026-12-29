import type { Adapter, CellTone, Column, Options, RemoteRow, Row, SummaryType, Value } from '../types'
import { applyRowFormulas, getFormulaEvaluationOrder } from './formula'
import { resolveMessages, type MessageCatalog } from './messages'

const FORBIDDEN_FIELDS = new Set(['__proto__', 'prototype', 'constructor'])
const VALID_FIELD_PATTERN = /^[A-Za-z_$][A-Za-z0-9_$-]*$/
const VALID_COLUMN_TYPES = new Set(['text', 'number', 'currency', 'date', 'select', 'checkbox'])
const VALID_THEMES = new Set(['light', 'dark', 'auto'])

export type NormalizedColumn = Column & {
  readonly editable: boolean
  readonly required: boolean
  readonly formula?: string
  readonly highlight?: (value: Value, row: Readonly<Row>) => CellTone
  readonly summary?: SummaryType
}

export interface NormalizedOptions {
  readonly label: string
  readonly columns: readonly NormalizedColumn[]
  readonly columnMap: ReadonlyMap<string, NormalizedColumn>
  readonly formulaOrder: readonly string[]
  readonly locale: string
  readonly pageSize: number
  readonly theme: 'light' | 'dark' | 'auto'
  readonly messages: MessageCatalog
  readonly mode: 'local' | 'remote'
  readonly initialRows: Row[]
  readonly adapter: Adapter | null
  readonly allowAdd: boolean
  readonly allowDelete: boolean
  readonly allowExport: boolean
  readonly createRow: (() => Row) | null
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return false
  }
  const proto = Object.getPrototypeOf(value)
  return proto === Object.prototype || proto === null
}

export function isValidFieldName(field: unknown): field is string {
  if (typeof field !== 'string' || field.length === 0) {
    return false
  }
  if (FORBIDDEN_FIELDS.has(field)) {
    return false
  }
  return VALID_FIELD_PATTERN.test(field)
}

export function isPrimitiveValue(value: unknown): value is Value {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') {
    return true
  }
  if (typeof value === 'number') {
    return Number.isFinite(value)
  }
  return false
}

export function isValidCalendarDate(value: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value)
  if (!match) {
    return false
  }
  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  if (month < 1 || month > 12 || day < 1 || day > 31) {
    return false
  }
  const utc = new Date(Date.UTC(year, month - 1, day))
  return (
    utc.getUTCFullYear() === year &&
    utc.getUTCMonth() === month - 1 &&
    utc.getUTCDate() === day
  )
}

function validateColumn(raw: unknown, index: number): NormalizedColumn {
  if (!isPlainRecord(raw)) {
    throw new Error(`Column at index ${index} must be an object.`)
  }
  const field = raw['field']
  if (!isValidFieldName(field)) {
    throw new Error(`Invalid or forbidden column field: ${String(field)}`)
  }
  const title = raw['title']
  if (typeof title !== 'string' || title.trim().length === 0) {
    throw new Error(`Column "${field}" must have a non-empty title.`)
  }
  const type = raw['type']
  if (typeof type !== 'string' || !VALID_COLUMN_TYPES.has(type)) {
    throw new Error(`Column "${field}" has unsupported type: ${String(type)}`)
  }
  const validate = raw['validate']
  if (validate !== undefined && typeof validate !== 'function') {
    throw new Error(`Column "${field}" validate must be a function.`)
  }
  const highlight = raw['highlight']
  if (highlight !== undefined && typeof highlight !== 'function') {
    throw new Error(`Column "${field}" highlight must be a function.`)
  }
  const summary = raw['summary']
  if (
    summary !== undefined &&
    summary !== 'sum' &&
    summary !== 'avg' &&
    summary !== 'min' &&
    summary !== 'max' &&
    summary !== 'count'
  ) {
    throw new Error(`Column "${field}" has unsupported summary type: ${String(summary)}`)
  }
  const rawFormula = raw['formula']
  if (rawFormula !== undefined && (typeof rawFormula !== 'string' || rawFormula.trim().length === 0)) {
    throw new Error(`Column "${field}" formula must be a non-empty string.`)
  }
  if (rawFormula !== undefined && type !== 'number' && type !== 'currency') {
    throw new Error(`Column "${field}" formula is only supported on number or currency columns.`)
  }

  const isLockedField = field === 'id' || field === 'version' || rawFormula !== undefined
  const editable = isLockedField ? false : Boolean(raw['editable'])
  const required = rawFormula !== undefined ? false : Boolean(raw['required'])

  const base = {
    field,
    title: title.trim(),
    editable,
    required,
    ...(validate ? { validate: validate as NonNullable<Column['validate']> } : {}),
    ...(highlight ? { highlight: highlight as NonNullable<Column['highlight']> } : {}),
    ...(summary ? { summary: summary as SummaryType } : {}),
  }

  if (type === 'number') {
    const min = raw['min']
    const max = raw['max']
    if (min !== undefined && (typeof min !== 'number' || !Number.isFinite(min))) {
      throw new Error(`Column "${field}" min must be a finite number.`)
    }
    if (max !== undefined && (typeof max !== 'number' || !Number.isFinite(max))) {
      throw new Error(`Column "${field}" max must be a finite number.`)
    }
    if (min !== undefined && max !== undefined && min > max) {
      throw new Error(`Column "${field}" min cannot exceed max.`)
    }
    return {
      ...base,
      type: 'number',
      ...(min !== undefined ? { min } : {}),
      ...(max !== undefined ? { max } : {}),
      ...(rawFormula !== undefined ? { formula: rawFormula.trim() } : {}),
    }
  }

  if (type === 'currency') {
    const currency = raw['currency']
    if (typeof currency !== 'string' || !/^[A-Z]{3}$/.test(currency.trim())) {
      throw new Error(`Column "${field}" requires a valid 3-letter ISO currency code.`)
    }
    const min = raw['min']
    const max = raw['max']
    if (min !== undefined && (typeof min !== 'number' || !Number.isFinite(min))) {
      throw new Error(`Column "${field}" min must be a finite number.`)
    }
    if (max !== undefined && (typeof max !== 'number' || !Number.isFinite(max))) {
      throw new Error(`Column "${field}" max must be a finite number.`)
    }
    if (min !== undefined && max !== undefined && min > max) {
      throw new Error(`Column "${field}" min cannot exceed max.`)
    }
    return {
      ...base,
      type: 'currency',
      currency: currency.trim(),
      ...(min !== undefined ? { min } : {}),
      ...(max !== undefined ? { max } : {}),
      ...(rawFormula !== undefined ? { formula: rawFormula.trim() } : {}),
    }
  }

  if (type === 'select') {
    const options = raw['options']
    if (!Array.isArray(options) || options.length === 0) {
      throw new Error(`Column "${field}" of type select requires a non-empty options array.`)
    }
    const cleanOptions: string[] = []
    for (const opt of options) {
      if (typeof opt !== 'string') {
        throw new Error(`Column "${field}" select options must be strings.`)
      }
      cleanOptions.push(opt)
    }
    return {
      ...base,
      type: 'select',
      options: Object.freeze(cleanOptions),
    }
  }

  return {
    ...base,
    type: type as 'text' | 'date' | 'checkbox',
  }
}

export function validateRowValueForColumn(column: NormalizedColumn, value: unknown): value is Value {
  if (value === null) {
    return !column.required
  }
  switch (column.type) {
    case 'text':
      return typeof value === 'string'
    case 'number':
    case 'currency':
      return typeof value === 'number' && Number.isFinite(value)
    case 'date':
      return typeof value === 'string' && isValidCalendarDate(value)
    case 'select':
      return typeof value === 'string' && column.options.includes(value)
    case 'checkbox':
      return typeof value === 'boolean'
  }
}

export function sanitizeAndCloneRow(
  raw: unknown,
  columns: readonly NormalizedColumn[],
  requireVersion: boolean,
): Row {
  if (!isPlainRecord(raw)) {
    throw new Error('Row must be a plain object.')
  }
  if (!Object.prototype.hasOwnProperty.call(raw, 'id')) {
    throw new Error('Row is missing required "id" property.')
  }
  const id = raw['id']
  if (typeof id !== 'string' || id.trim().length === 0) {
    throw new Error('Row "id" must be a non-empty string.')
  }

  const hasVersion = Object.prototype.hasOwnProperty.call(raw, 'version') && raw['version'] !== undefined
  const version = raw['version']
  if (requireVersion) {
    if (!hasVersion || typeof version !== 'string' || version.trim().length === 0) {
      throw new Error(`Remote row "${id}" must include a non-empty string "version".`)
    }
  } else if (hasVersion && (typeof version !== 'string' || version.trim().length === 0)) {
    throw new Error(`Row "${id}" has an invalid "version" property.`)
  }

  const clone: Row = hasVersion ? { id, version: version as string } : { id }

  for (const col of columns) {
    if (col.formula !== undefined) {
      clone[col.field] = null
      continue
    }
    if (!Object.prototype.hasOwnProperty.call(raw, col.field)) {
      throw new Error(`Row "${id}" is missing column field "${col.field}".`)
    }
    const val = raw[col.field]
    if (!isPrimitiveValue(val)) {
      throw new Error(`Row "${id}" field "${col.field}" must be a primitive Value.`)
    }
    if (!validateRowValueForColumn(col, val)) {
      throw new Error(`Row "${id}" field "${col.field}" has an invalid value for column type "${col.type}".`)
    }
    clone[col.field] = val
  }

  return clone
}

export function sanitizeAndCloneRemoteRow(
  raw: unknown,
  columns: readonly NormalizedColumn[],
): RemoteRow {
  return sanitizeAndCloneRow(raw, columns, true) as RemoteRow
}

export function cloneRow(row: Readonly<Row>, columns: readonly NormalizedColumn[]): Row {
  const copy: Row = row.version !== undefined ? { id: row.id, version: row.version } : { id: row.id }
  for (const col of columns) {
    const val = row[col.field]
    if (val !== undefined) {
      copy[col.field] = val
    }
  }
  return copy
}

export function normalizeOptions(rawOptions: unknown): NormalizedOptions {
  if (!isPlainRecord(rawOptions)) {
    throw new Error('FlexiGrid options must be an object.')
  }
  const options = rawOptions as unknown as Options

  if (typeof options.label !== 'string' || options.label.trim().length === 0) {
    throw new Error('FlexiGrid option "label" is required and must be a non-empty string.')
  }

  const hasData = Object.prototype.hasOwnProperty.call(rawOptions, 'data') && rawOptions['data'] !== undefined
  const hasAdapter = Object.prototype.hasOwnProperty.call(rawOptions, 'adapter') && rawOptions['adapter'] !== undefined
  if (hasData === hasAdapter) {
    throw new Error('FlexiGrid requires exactly one of "data" or "adapter".')
  }

  if (!Array.isArray(options.columns) || options.columns.length === 0) {
    throw new Error('FlexiGrid requires a non-empty "columns" array.')
  }

  const columns: NormalizedColumn[] = []
  const columnMap = new Map<string, NormalizedColumn>()
  for (let i = 0; i < options.columns.length; i++) {
    const col = validateColumn(options.columns[i], i)
    if (columnMap.has(col.field)) {
      throw new Error(`Duplicate column field "${col.field}".`)
    }
    columns.push(col)
    columnMap.set(col.field, col)
  }

  // Validate formula syntax, field references, and cycle freedom before mount
  const formulaOrder = getFormulaEvaluationOrder(columns)

  const locale = options.locale === undefined ? 'id-ID' : options.locale
  if (typeof locale !== 'string' || locale.trim().length === 0) {
    throw new Error('FlexiGrid option "locale" must be a non-empty string.')
  }

  const pageSize = options.pageSize === undefined ? 25 : options.pageSize
  if (typeof pageSize !== 'number' || !Number.isInteger(pageSize) || pageSize < 1 || pageSize > 100) {
    throw new Error('FlexiGrid option "pageSize" must be an integer between 1 and 100.')
  }

  const theme = options.theme === undefined ? 'auto' : options.theme
  if (typeof theme !== 'string' || !VALID_THEMES.has(theme)) {
    throw new Error('FlexiGrid option "theme" must be "light", "dark", or "auto".')
  }

  const messages = resolveMessages(options.messages)
  const allowAdd = Boolean(rawOptions['allowAdd'])
  const allowDelete = Boolean(rawOptions['allowDelete'])
  const allowExport = Boolean(rawOptions['allowExport'])
  const rawCreateRow = rawOptions['createRow']
  if (rawCreateRow !== undefined && typeof rawCreateRow !== 'function') {
    throw new Error('FlexiGrid option "createRow" must be a function.')
  }
  const createRow = (rawCreateRow as (() => Row) | undefined) ?? null

  if (hasData) {
    const rawData = rawOptions['data']
    if (!Array.isArray(rawData)) {
      throw new Error('FlexiGrid option "data" must be an array.')
    }
    const seenIds = new Set<string>()
    const initialRows: Row[] = []
    for (const rawRow of rawData) {
      const cloned = applyRowFormulas(
        sanitizeAndCloneRow(rawRow, columns, false),
        columnMap,
        formulaOrder,
      )
      if (seenIds.has(cloned.id)) {
        throw new Error(`Duplicate row id "${cloned.id}".`)
      }
      seenIds.add(cloned.id)
      initialRows.push(cloned)
    }
    return {
      label: options.label.trim(),
      columns: Object.freeze(columns),
      columnMap,
      formulaOrder: Object.freeze(formulaOrder),
      locale: locale.trim(),
      pageSize,
      theme: theme as 'light' | 'dark' | 'auto',
      messages,
      mode: 'local',
      initialRows,
      adapter: null,
      allowAdd,
      allowDelete,
      allowExport,
      createRow,
    }
  }

  const rawAdapter = rawOptions['adapter']
  if (
    typeof rawAdapter !== 'object' ||
    rawAdapter === null ||
    typeof (rawAdapter as Adapter).load !== 'function' ||
    typeof (rawAdapter as Adapter).update !== 'function'
  ) {
    throw new Error('FlexiGrid option "adapter" must provide load() and update() functions.')
  }

  return {
    label: options.label.trim(),
    columns: Object.freeze(columns),
    columnMap,
    formulaOrder: Object.freeze(formulaOrder),
    locale: locale.trim(),
    pageSize,
    theme: theme as 'light' | 'dark' | 'auto',
    messages,
    mode: 'remote',
    initialRows: [],
    adapter: rawAdapter as Adapter,
    allowAdd,
    allowDelete,
    allowExport,
    createRow,
  }
}
