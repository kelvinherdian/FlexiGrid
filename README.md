<div align="center">

# FlexiGrid

**Lightweight, zero-dependency, Excel-style editable data grid for vanilla HTML and Laravel Blade.**

[![CI](https://github.com/kelvinherdian/FlexiGrid/actions/workflows/ci.yml/badge.svg)](https://github.com/kelvinherdian/FlexiGrid/actions/workflows/ci.yml)
[![Live Demo](https://img.shields.io/badge/Live%20Demo-GitHub%20Pages-0EA5E9?logo=githubpages&logoColor=white)](https://kelvinherdian.github.io/FlexiGrid/)
[![License: MIT](https://img.shields.io/badge/License-MIT-2563EB.svg)](LICENSE)
[![Zero Dependencies](https://img.shields.io/badge/Dependencies-0-16A34A.svg)](#technical-stack--architecture)
[![ESM Gzip](https://img.shields.io/badge/ESM%20Gzip-24.95%20KiB-0F172A.svg)](#measured-bundle-sizes--benchmark)

![TypeScript](https://img.shields.io/badge/TypeScript-5.8-3178C6?logo=typescript&logoColor=white)
![Vite](https://img.shields.io/badge/Vite-6-646CFF?logo=vite&logoColor=white)
![Vitest](https://img.shields.io/badge/Vitest-3-6E9F18?logo=vitest&logoColor=white)
![Playwright](https://img.shields.io/badge/Playwright-E2E-2EAD33?logo=playwright&logoColor=white)
![ESLint](https://img.shields.io/badge/ESLint-9-4B32C3?logo=eslint&logoColor=white)
![Laravel Blade](https://img.shields.io/badge/Laravel-Blade%20Ready-FF2D20?logo=laravel&logoColor=white)

[Live Demo](https://kelvinherdian.github.io/FlexiGrid/) · [Quick Start](#quick-start) · [Public API](#public-api) · [HTTP & Laravel](#http--laravel-blade-integration) · [Benchmarks](#measured-bundle-sizes--benchmark)

</div>

## Overview

FlexiGrid renders an interactive spreadsheet-like table inside any empty DOM container without requiring React, Vue, jQuery, or direct database access. It ships as standalone ESM and IIFE bundles with an isolated stylesheet (`.fg-grid`) and TypeScript declarations.

### Core Capabilities

- **Excel-Style Inline Editing**: Single-click to edit, type-to-edit on focused cells, automatic validation and commit on blur/click-outside, `Tab` / `Shift+Tab` cell traversal, `Enter` to commit and move down, `Escape` to cancel, and IME composition protection.
- **Typed Columns & Validation**: `text`, `number`, `currency` (formatted via `Intl.NumberFormat`), `date` (strict `YYYY-MM-DD` calendar validation including leap years without timezone shifts), `select`, and `checkbox`.
- **Local & Remote API Modes**:
  - **Local mode**: In-memory isolated row copies, case-insensitive search, raw-value column filtering, stable sorting (nulls always last), pagination, and batch Undo/Redo (`Ctrl+Z` / `Ctrl+Y`).
  - **Remote mode**: Server-side pagination/sort/filter via a minimal `Adapter` interface, stale-request cancellation (`AbortController` + monotonic sequence numbers), optimistic concurrency via row `version`, conflict comparison UI (`409`), and uncertain-save reconciliation without automatic `PATCH` retries.
- **Spreadsheet Ergonomics**: Column width resizing, row height resizing, drag-and-drop column reordering, sticky first column, range selection (`Shift+Click` / `Shift+Arrow`), Excel/Google Sheets TSV copy & paste (`Ctrl+C` / `Ctrl+V`) with validation and batch undo, formula-safe CSV export, and `FlexiGrid.fromTable()` for upgrading static HTML tables.
- **Safe Formula Engine & Live Summaries**: Recursive-descent expression parser (no `eval` or `Function`), static cycle detection, 200-step evaluation cap, conditional cell highlighting (`warning`, `danger`, `success`), and sticky `<tfoot>` summary rows (`sum`, `avg`, `min`, `max`, `count`).
- **Scoped Theming & Accessibility**: CSS custom properties (`--fg-*`) scoped strictly under `.fg-grid`, light/dark/auto themes, `prefers-reduced-motion` support, semantic `role="grid"`, roving `tabindex`, `aria-sort`, `aria-invalid`, `aria-describedby`, and `role="status"` announcements.

## Technical Stack & Architecture

| Layer | Technology / Approach |
|---|---|
| Language | TypeScript 5.8 (`strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`) |
| Runtime Dependencies | **0** (native DOM APIs, `Intl.NumberFormat`, `Intl.Collator`, `AbortController`) |
| Build & Packaging | Vite 6 library mode (ESM `flexigrid.js`, IIFE `flexigrid.iife.js`, CSS `flexigrid.css`, `index.d.ts`) |
| Linting | ESLint 9 + `typescript-eslint` strict rules |
| Unit & Contract Tests | Vitest 3 + jsdom |
| End-to-End Tests | Playwright (Chromium) |

### Directory Structure

```text
src/
  index.ts                 # Public FlexiGrid facade and type exports
  iife.ts                  # Classic script entry exposing window.FlexiGrid
  types.ts                 # Public TypeScript contract
  core/                    # Pure functions (no DOM or fetch)
    schema.ts              # Option/column validation and row cloning
    validate.ts            # Cell input parsing and validation rules
    format.ts              # Intl number/currency and value formatters
    query.ts               # Local search, filter, stable sort, pagination
    formula.ts             # Safe recursive-descent formula engine & summaries
    clipboard.ts           # Excel TSV parser/serializer & formula-safe CSV export
    messages.ts            # Overridable UI message catalog
    state.ts               # Editor and list state types
  data/
    local-store.ts         # Immutable-boundary local row store
    remote-coordinator.ts  # Adapter orchestration, AbortController, error mapping
  dom/
    grid-controller.ts     # Delegated DOM renderer, keyboard/mouse/clipboard controller
    from-table.ts          # Strict HTML <table> importer
  styles/
    flexigrid.css          # Scoped .fg-grid stylesheet and light/dark CSS tokens
examples/
  local.html               # Local ESM demo (two independent grids, theme switch, destroy/remount)
  iife.html                # Classic <script> IIFE demo without bundler or CDN
  api.html                 # Remote API demo with in-memory mock server (422, 409, 403, 404, 500, timeout)
  v02.html                 # Add/delete rows, column reorder, and FlexiGrid.fromTable()
  v03.html                 # Range selection, Excel TSV copy/paste, batch undo, CSV export
  v04.html                 # Chained formulas, conditional formatting, live summary footer
  blade/                   # Laravel Blade view and TypeScript adapter entry
  laravel/                 # Laravel Migration, Model, Policy, Controller (optimistic locking), Routes
scripts/
  build.mjs                # Multi-format Vite build + TypeScript declaration emit
  bench-size.mjs           # Node no-DOM ESM import check + raw/gzip bundle size verification
  bench-browser.mjs        # 10,000-row x 6-column Chromium median/p95 benchmark
  verify-tarball.mjs       # Clean consumer npm pack installation & tsc --strict verification
tests/
  unit/                    # Core, local DOM, v0.2, v0.3, v0.4, and 10k sanity tests
  contract/                # Remote adapter contract, conflict, timeout, out-of-order GET tests
  e2e/                     # Playwright Chromium E2E tests
```

## Quick Start

### 1. ES Module (ESM)

```html
<link rel="stylesheet" href="./dist/flexigrid.css">
<div id="products"></div>

<script type="module">
  import { FlexiGrid } from './dist/flexigrid.js'

  const grid = new FlexiGrid('#products', {
    label: 'Product List',
    locale: 'id-ID',
    theme: 'auto',
    allowAdd: true,
    allowDelete: true,
    allowExport: true,
    columns: [
      { field: 'id', title: 'Code', type: 'text' },
      { field: 'name', title: 'Product Name', type: 'text', editable: true, required: true },
      { field: 'price', title: 'Unit Price', type: 'currency', currency: 'IDR', editable: true, min: 0 },
      { field: 'qty', title: 'Qty', type: 'number', editable: true, min: 0, required: true, summary: 'sum' },
      { field: 'subtotal', title: 'Subtotal', type: 'currency', currency: 'IDR', formula: 'price * qty', summary: 'sum' },
      { field: 'status', title: 'Status', type: 'select', editable: true, options: ['Tersedia', 'Terbatas'] },
      { field: 'active', title: 'Active', type: 'checkbox', editable: true, required: true }
    ],
    data: [
      { id: 'P-01', name: 'Kertas A4', price: 65000, qty: 10, status: 'Tersedia', active: true },
      { id: 'P-02', name: 'Tinta hitam', price: 120000, qty: 4, status: 'Terbatas', active: true }
    ]
  })

  const unsubscribe = grid.on('change', ({ id, field, previous, value }) => {
    console.info('Updated', id, field, previous, '->', value)
  })

  // Clean up on page teardown:
  // unsubscribe()
  // grid.destroy()
</script>
```

### 2. Classic Script (IIFE)

```html
<link rel="stylesheet" href="./dist/flexigrid.css">
<div id="products"></div>
<script src="./dist/flexigrid.iife.js"></script>
<script>
  const grid = new window.FlexiGrid('#products', {
    label: 'Product List',
    columns: [
      { field: 'id', title: 'Code', type: 'text' },
      { field: 'name', title: 'Name', type: 'text', editable: true, required: true }
    ],
    data: [{ id: 'P-01', name: 'Kertas A4' }]
  })
</script>
```

### 3. Upgrade an Existing HTML Table

```js
import { FlexiGrid } from './dist/flexigrid.js'

const grid = FlexiGrid.fromTable('#legacy-table', {
  allowAdd: true,
  allowDelete: true,
})
```

`FlexiGrid.fromTable()` accepts flat single-header tables and throws a diagnostic error if ambiguous structures (`colspan > 1`, `rowspan > 1`, or multi-row headers) are detected.

## Public API

### Instance & Static Methods

| Method | Description |
|---|---|
| `new FlexiGrid(target, options)` | Validates target (unique, empty, unowned) and options before mutating DOM. |
| `FlexiGrid.fromTable(table, options?)` | Parses a flat HTML `<table>` and replaces it with a live `FlexiGrid` instance. |
| `grid.getRows()` | Returns deep-cloned copies of confirmed rows on the visible page. |
| `grid.addRow(row?)` | Appends a new row (local or via `adapter.create`) and opens its first editable cell. |
| `grid.deleteRow(id)` | Deletes a row by ID (local or via `adapter.remove`) and recovers keyboard focus. |
| `grid.moveColumn(sourceField, targetField)` | Reorders columns while preserving `(id, field)` cell identity. |
| `grid.exportCsv(filename?)` | Exports rows to formula-safe CSV; triggers a file download when `filename` is given. |
| `grid.pasteTsv(tsvText)` | Validates and applies a TSV matrix (up to 500 cells) at the active selection as a single undoable batch. |
| `grid.reload()` | Re-runs the active query (rejects if an edit or save is currently in progress). |
| `grid.on(event, handler)` | Subscribes to `'change'`, `'add'`, `'delete'`, `'error'`, or `'loaded'`. Returns an unsubscribe function. |
| `grid.destroy()` | Idempotent teardown: aborts in-flight requests, removes listeners, clears DOM, and releases container ownership. |

### Formula Engine

Formula columns are read-only `number` or `currency` columns with a `formula` expression string:

- Operators: `+`, `-`, `*`, `/`, parentheses `(...)`, comparisons (`>`, `>=`, `<`, `<=`, `==`, `!=`)
- Whitelisted functions: `ROUND(value, digits?)`, `MIN(...)`, `MAX(...)`, `ABS(value)`, `IF(condition, whenTrue, whenFalse)`
- Protections: No `eval`/`Function`, static circular-dependency detection at initialization, division-by-zero yields `null`, and a 200-step evaluation limit.

## HTTP & Laravel Blade Integration

For server-backed grids, pass an `adapter` instead of `data`:

- **Read (`GET`)**: `GET /api/products?page=1&pageSize=25&search=...&sortField=...&sortDirection=asc&filterField=...&filterValue=<JSON>` returning `{ "rows": RemoteRow[], "total": number }`.
- **Update (`PATCH`)**: `PATCH /api/products/:id` with `{ "field": string, "value": Value, "version": string }`:
  - `200`: Canonical updated `RemoteRow` with incremented `version`.
  - `401` / `403`: Treated as `forbidden`; closes editor and discards draft.
  - `404`: Treated as `missing`; closes editor and reloads list.
  - `409`: Treated as `conflict` with `current: RemoteRow`; displays initial, draft, and server values with explicit resolution actions.
  - `422`: Treated as `validation`; preserves draft and attaches the message to the editor via `aria-invalid` and `aria-describedby`.
  - `5xx` / timeout / network error: Treated as `unknown`; preserves draft and offers manual status verification (`GET` only, zero automatic `PATCH` retries).

Complete reference implementations are included in:
- Frontend Blade adapter: [examples/blade/products.blade.php](examples/blade/products.blade.php) and [examples/blade/products-grid.ts](examples/blade/products-grid.ts)
- Laravel backend (Migration, Model, Policy, Controller with tenant scoping & atomic optimistic locking, Routes): [examples/laravel/](examples/laravel/)

## Development & Verification

### Prerequisites

- Node.js `20+` (verified on `v24.18.1`)
- npm `10+` (verified on `12.2.3`)

### Scripts

```bash
npm ci                       # Install locked dependencies
npm run dev                  # Start local Vite dev server (http://127.0.0.1:4173)
npm run typecheck            # Run TypeScript strict typecheck
npm run lint                 # Run ESLint across src, examples, tests, configs
npm test                     # Run Vitest unit & contract test suite
npm run build                # Build ESM, IIFE, CSS, and TypeScript declarations into dist/
npm run bench                # Verify Node no-DOM ESM import and gzip bundle size budgets
npm run test:e2e             # Run Playwright Chromium end-to-end tests
node scripts/bench-browser.mjs   # Run 10,000-row x 6-column Chromium benchmark (requires dev server)
node scripts/verify-tarball.mjs  # Pack tarball and verify installation in an isolated consumer project
```

### Local Demos

After running `npm run build` and `npm run dev`, open:

- `http://127.0.0.1:4173/` (Demo index)
- `http://127.0.0.1:4173/examples/local.html` (Local ESM, two independent instances, themes, destroy/remount)
- `http://127.0.0.1:4173/examples/iife.html` (Classic `<script>` IIFE bundle)
- `http://127.0.0.1:4173/examples/api.html` (Mock HTTP adapter with latency, 422, 409, 403, 404, 500, and timeout simulation)
- `http://127.0.0.1:4173/examples/v02.html` (Add/delete rows, column reorder, `FlexiGrid.fromTable()`)
- `http://127.0.0.1:4173/examples/v03.html` (Range selection, Excel TSV copy/paste, batch Undo, CSV export)
- `http://127.0.0.1:4173/examples/v04.html` (Chained formulas, conditional highlights, live summary footer)

### Measured Bundle Sizes & Benchmark

**Production bundle sizes (`npm run bench`):**
- `dist/flexigrid.js` (ESM): `113.38 KiB` raw / **`24.95 KiB` gzip** (budget <= 60 KiB)
- `dist/flexigrid.iife.js` (IIFE): `86.82 KiB` raw / **`21.99 KiB` gzip**
- `dist/flexigrid.css`: `11.27 KiB` raw / **`2.44 KiB` gzip** (budget <= 10 KiB)

**10,000 rows x 6 columns local benchmark (`scripts/bench-browser.mjs`):**
Measured on Windows 10 x64, Intel Core i3-3240 (4 cores), 11.9 GiB RAM, Chromium `161.0.8219.4` (5 warmup + 30 runs, pageSize 25):
- Mount 10,000 rows: median **`33.45 ms`** | p95 **`113 ms`** (target p95 <= 500 ms)
- Local sort 10,000 rows: median **`33.30 ms`** | p95 **`34.20 ms`** (target p95 <= 200 ms)
- Local edit commit: median **`24.35 ms`** | p95 **`27.30 ms`** (target p95 <= 100 ms)

## Security

See [SECURITY.md](SECURITY.md) for the trust boundary, XSS/prototype-pollution/CSV-injection/formula safeguards, and vulnerability reporting guidance.

## License

[MIT](LICENSE)
