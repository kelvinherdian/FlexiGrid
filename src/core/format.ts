import type { Value } from '../types'
import type { MessageCatalog } from './messages'
import type { NormalizedColumn } from './schema'

const numberFormatCache = new Map<string, Intl.NumberFormat>()

function getNumberFormatter(locale: string): Intl.NumberFormat {
  const key = `num:${locale}`
  let formatter = numberFormatCache.get(key)
  if (!formatter) {
    formatter = new Intl.NumberFormat(locale)
    numberFormatCache.set(key, formatter)
  }
  return formatter
}

function getCurrencyFormatter(locale: string, currency: string, value: number): Intl.NumberFormat {
  const isWhole = Number.isInteger(value)
  const key = `cur:${locale}:${currency}:${isWhole ? '0' : '2'}`
  let formatter = numberFormatCache.get(key)
  if (!formatter) {
    formatter = new Intl.NumberFormat(locale, {
      style: 'currency',
      currency,
      minimumFractionDigits: isWhole ? 0 : 2,
      maximumFractionDigits: isWhole ? 0 : 2,
    })
    numberFormatCache.set(key, formatter)
  }
  return formatter
}

export function formatCellValue(
  column: NormalizedColumn,
  value: Value,
  locale: string,
  messages: MessageCatalog,
): string {
  if (value === null) {
    return messages.emptyValue
  }
  switch (column.type) {
    case 'checkbox':
      return value ? messages.booleanTrue : messages.booleanFalse
    case 'currency':
      if (typeof value === 'number' && Number.isFinite(value)) {
        return getCurrencyFormatter(locale, column.currency, value).format(value)
      }
      return String(value)
    case 'number':
      if (typeof value === 'number' && Number.isFinite(value)) {
        return getNumberFormatter(locale).format(value)
      }
      return String(value)
    case 'date':
    case 'text':
    case 'select':
      return String(value)
  }
}

export function formatEditorValue(column: NormalizedColumn, value: Value): string | boolean {
  if (column.type === 'checkbox') {
    return value === true
  }
  if (value === null) {
    return ''
  }
  return String(value)
}
