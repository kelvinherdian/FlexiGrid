export type Value = string | number | boolean | null

export type Row = {
  id: string
  version?: string
} & Record<string, Value | undefined>

export type RemoteRow = Row & {
  version: string
}

export type CellTone = 'warning' | 'danger' | 'success' | null
export type SummaryType = 'sum' | 'avg' | 'min' | 'max' | 'count'

export type Column = {
  field: string
  title: string
  editable?: boolean
  required?: boolean
  validate?: (value: Value, row: Readonly<Row>) => string | null
  highlight?: (value: Value, row: Readonly<Row>) => CellTone
  summary?: SummaryType
} & (
  | { type: 'text' | 'date' | 'checkbox'; formula?: never }
  | { type: 'number'; min?: number; max?: number; formula?: string }
  | { type: 'currency'; currency: string; min?: number; max?: number; formula?: string }
  | { type: 'select'; options: readonly string[]; formula?: never }
)

export type Query = {
  page: number
  pageSize: number
  search: string
  sort?: { field: string; direction: 'asc' | 'desc' }
  filter?: { field: string; value: Value }
}

export type Change = {
  id: string
  field: string
  previous: Value
  value: Value
}

export type Patch = Pick<Change, 'id' | 'field' | 'value'> & {
  version: string
}

export type Adapter = {
  load(query: Query, signal: AbortSignal): Promise<{ rows: RemoteRow[]; total: number }>
  update(patch: Patch, signal: AbortSignal): Promise<RemoteRow>
  create?: (row: Row, signal: AbortSignal) => Promise<RemoteRow>
  remove?: (id: string, version: string, signal: AbortSignal) => Promise<void>
}

export type Options = {
  label: string
  columns: readonly Column[]
  locale?: string
  pageSize?: number
  theme?: 'light' | 'dark' | 'auto'
  messages?: Readonly<Record<string, string>>
  allowAdd?: boolean
  allowDelete?: boolean
  allowExport?: boolean
  createRow?: () => Row
} & (
  | { data: readonly Row[]; adapter?: never }
  | { adapter: Adapter; data?: never }
)

export type GridError = {
  code: 'validation' | 'conflict' | 'forbidden' | 'missing' | 'unknown' | 'load'
  message: string
  current?: RemoteRow
}

export type Events = {
  change: Change
  add: { row: Row }
  delete: { id: string; row: Row }
  error: GridError
  loaded: { total: number }
}

export type FromTableOptions = {
  label?: string
  locale?: string
  pageSize?: number
  theme?: 'light' | 'dark' | 'auto'
  messages?: Readonly<Record<string, string>>
  editable?: boolean
  allowAdd?: boolean
  allowDelete?: boolean
}
