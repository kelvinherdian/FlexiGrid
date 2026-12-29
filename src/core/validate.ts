import type { Row, Value } from '../types'
import { interpolateMessage, type MessageCatalog } from './messages'
import { cloneRow, isValidCalendarDate, type NormalizedColumn } from './schema'

const NUMERIC_INPUT_PATTERN = /^[+-]?(\d+(\.\d+)?|\.\d+)$/

export type ParseResult =
  | { ok: true; value: Value }
  | { ok: false; error: string }

export function parseEditorInput(
  column: NormalizedColumn,
  rawInput: string | boolean,
  messages: MessageCatalog,
): ParseResult {
  if (column.type === 'checkbox') {
    if (typeof rawInput === 'boolean') {
      return { ok: true, value: rawInput }
    }
    if (rawInput === 'true') {
      return { ok: true, value: true }
    }
    if (rawInput === 'false') {
      return { ok: true, value: false }
    }
    if (rawInput === '' && !column.required) {
      return { ok: true, value: null }
    }
    return { ok: false, error: messages.invalidBoolean }
  }

  const text = typeof rawInput === 'string' ? rawInput : String(rawInput)

  if (column.type === 'text') {
    if (text.length === 0 && !column.required) {
      return { ok: true, value: null }
    }
    return { ok: true, value: text }
  }

  const trimmed = text.trim()
  if (trimmed.length === 0) {
    return { ok: true, value: null }
  }

  if (column.type === 'number' || column.type === 'currency') {
    if (!NUMERIC_INPUT_PATTERN.test(trimmed)) {
      return { ok: false, error: messages.invalidNumber }
    }
    const parsed = Number(trimmed)
    if (!Number.isFinite(parsed)) {
      return { ok: false, error: messages.invalidNumber }
    }
    return { ok: true, value: parsed }
  }

  if (column.type === 'date') {
    if (!isValidCalendarDate(trimmed)) {
      return { ok: false, error: messages.invalidDate }
    }
    return { ok: true, value: trimmed }
  }

  if (column.type === 'select') {
    return { ok: true, value: trimmed }
  }

  return { ok: false, error: messages.invalid }
}

export function validateCellValue(
  column: NormalizedColumn,
  value: Value,
  row: Readonly<Row>,
  columns: readonly NormalizedColumn[],
  messages: MessageCatalog,
): string | null {
  if (value === null) {
    if (column.required) {
      return messages.required
    }
  } else {
    switch (column.type) {
      case 'text': {
        if (typeof value !== 'string') {
          return messages.invalid
        }
        if (column.required && value.trim().length === 0) {
          return messages.required
        }
        break
      }
      case 'number':
      case 'currency': {
        if (typeof value !== 'number' || !Number.isFinite(value)) {
          return messages.invalidNumber
        }
        if (column.min !== undefined && value < column.min) {
          return interpolateMessage(messages.minValue, { min: column.min })
        }
        if (column.max !== undefined && value > column.max) {
          return interpolateMessage(messages.maxValue, { max: column.max })
        }
        break
      }
      case 'date': {
        if (typeof value !== 'string' || !isValidCalendarDate(value)) {
          return messages.invalidDate
        }
        break
      }
      case 'select': {
        if (typeof value !== 'string' || !column.options.includes(value)) {
          return messages.invalidOption
        }
        break
      }
      case 'checkbox': {
        if (typeof value !== 'boolean') {
          return messages.invalidBoolean
        }
        break
      }
    }
  }

  if (column.validate) {
    const safeRow = Object.freeze(cloneRow(row, columns))
    const customError = column.validate(value, safeRow)
    if (typeof customError === 'string' && customError.trim().length > 0) {
      return customError
    }
  }

  return null
}
