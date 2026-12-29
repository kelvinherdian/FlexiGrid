import './styles/flexigrid.css'
import type { Events, FromTableOptions, Options, Row } from './types'
import { parseHtmlTable } from './dom/from-table'
import { GridController } from './dom/grid-controller'

export type {
  Adapter,
  CellTone,
  Change,
  Column,
  Events,
  FromTableOptions,
  GridError,
  Options,
  Patch,
  Query,
  RemoteRow,
  Row,
  SummaryType,
  Value,
} from './types'

export class FlexiGrid {
  #controller: GridController

  constructor(target: string | HTMLElement, options: Options) {
    this.#controller = new GridController(target, options)
  }

  static fromTable(target: string | HTMLTableElement, options?: FromTableOptions): FlexiGrid {
    const { tableEl, gridOptions } = parseHtmlTable(target, options)
    const host = document.createElement('div')
    host.className = 'fg-from-table-host'
    tableEl.replaceWith(host)
    return new FlexiGrid(host, gridOptions)
  }

  getRows(): Row[] {
    return this.#controller.getRows()
  }

  addRow(row?: Row): Promise<Row> {
    return this.#controller.addRow(row)
  }

  deleteRow(id: string): Promise<void> {
    return this.#controller.deleteRow(id)
  }

  moveColumn(sourceField: string, targetField: string): void {
    this.#controller.moveColumn(sourceField, targetField)
  }

  exportCsv(filename?: string): string {
    return this.#controller.exportCsv(filename)
  }

  pasteTsv(tsvText: string): { applied: number; skipped: number } {
    return this.#controller.pasteTsv(tsvText)
  }

  reload(): Promise<void> {
    return this.#controller.reload()
  }

  on<K extends keyof Events>(event: K, handler: (payload: Events[K]) => void): () => void {
    return this.#controller.on(event, handler)
  }

  destroy(): void {
    this.#controller.destroy()
  }
}
