import type { RemoteRow, Value } from '../types'

export type ListStatus = 'loading' | 'ready' | 'empty' | 'failed'

export type EditorState =
  | { readonly status: 'idle' }
  | {
      readonly status: 'editing'
      readonly id: string
      readonly field: string
      readonly initialValue: Value
      readonly draftValue: Value
      readonly rawInput: string | boolean
      readonly version?: string
      readonly error: string | null
    }
  | {
      readonly status: 'saving'
      readonly id: string
      readonly field: string
      readonly initialValue: Value
      readonly draftValue: Value
      readonly rawInput: string | boolean
      readonly version?: string
    }
  | {
      readonly status: 'conflict'
      readonly id: string
      readonly field: string
      readonly initialValue: Value
      readonly draftValue: Value
      readonly serverRow: RemoteRow
    }
  | {
      readonly status: 'uncertain'
      readonly id: string
      readonly field: string
      readonly initialValue: Value
      readonly draftValue: Value
      readonly rawInput: string | boolean
      readonly version: string
      readonly message: string
      readonly missingFromPage: boolean
    }
  | { readonly status: 'disposed' }

export interface FocusTarget {
  readonly id: string
  readonly field: string
  readonly fallbackRowIndex: number
}

export interface StatusBanner {
  readonly kind: 'info' | 'success' | 'warning' | 'error'
  readonly text: string
  readonly action?: 'reload' | 'retry' | 'checkStatus' | 'discardDraft'
}
