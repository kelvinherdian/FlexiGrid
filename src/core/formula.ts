import type { Row, Value } from '../types'
import type { NormalizedColumn } from './schema'

const MAX_EVAL_STEPS = 200

type Token =
  | { type: 'number'; value: number }
  | { type: 'ident'; value: string }
  | { type: 'op'; value: string }
  | { type: 'lparen' }
  | { type: 'rparen' }
  | { type: 'comma' }

const ALLOWED_FUNCTIONS = new Set(['ROUND', 'MIN', 'MAX', 'ABS', 'IF'])

export function tokenizeFormula(expr: string): Token[] {
  const tokens: Token[] = []
  let i = 0
  while (i < expr.length) {
    const ch = expr[i]
    if (!ch) break
    if (/\s/.test(ch)) {
      i += 1
      continue
    }
    if (ch === '(') {
      tokens.push({ type: 'lparen' })
      i += 1
      continue
    }
    if (ch === ')') {
      tokens.push({ type: 'rparen' })
      i += 1
      continue
    }
    if (ch === ',') {
      tokens.push({ type: 'comma' })
      i += 1
      continue
    }
    const two = expr.slice(i, i + 2)
    if (two === '>=' || two === '<=' || two === '==' || two === '!=') {
      tokens.push({ type: 'op', value: two })
      i += 2
      continue
    }
    if (ch === '+' || ch === '-' || ch === '*' || ch === '/' || ch === '>' || ch === '<') {
      tokens.push({ type: 'op', value: ch })
      i += 1
      continue
    }
    if (/\d/.test(ch) || (ch === '.' && /\d/.test(expr[i + 1] ?? ''))) {
      let end = i
      while (end < expr.length && /[\d.]/.test(expr[end] ?? '')) {
        end += 1
      }
      const numStr = expr.slice(i, end)
      const num = Number(numStr)
      if (!Number.isFinite(num)) {
        throw new Error(`Invalid numeric literal in formula: "${numStr}"`)
      }
      tokens.push({ type: 'number', value: num })
      i = end
      continue
    }
    if (/[A-Za-z_$]/.test(ch)) {
      let end = i
      while (end < expr.length && /[A-Za-z0-9_$-]/.test(expr[end] ?? '')) {
        end += 1
      }
      tokens.push({ type: 'ident', value: expr.slice(i, end) })
      i = end
      continue
    }
    throw new Error(`Unsupported character "${ch}" in formula "${expr}"`)
  }
  return tokens
}

export function extractFormulaDependencies(expr: string): string[] {
  const tokens = tokenizeFormula(expr)
  const deps = new Set<string>()
  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i]
    if (!tok || tok.type !== 'ident') continue
    const next = tokens[i + 1]
    if (next && next.type === 'lparen') {
      const fnName = tok.value.toUpperCase()
      if (!ALLOWED_FUNCTIONS.has(fnName)) {
        throw new Error(`Unsupported formula function "${tok.value}". Allowed: ${Array.from(ALLOWED_FUNCTIONS).join(', ')}`)
      }
      continue
    }
    deps.add(tok.value)
  }
  return Array.from(deps)
}

export function getFormulaEvaluationOrder(columns: readonly NormalizedColumn[]): string[] {
  const formulaCols = columns.filter((c) => typeof c.formula === 'string')
  if (formulaCols.length === 0) return []

  const allFieldSet = new Set(columns.map((c) => c.field))
  const depMap = new Map<string, string[]>()

  for (const col of formulaCols) {
    const deps = extractFormulaDependencies(col.formula ?? '')
    for (const dep of deps) {
      if (!allFieldSet.has(dep)) {
        throw new Error(`Formula on column "${col.field}" references unknown field "${dep}".`)
      }
    }
    depMap.set(col.field, deps)
  }

  // Topological sort + cycle detection (0 = unvisited, 1 = visiting, 2 = visited)
  const state = new Map<string, number>()
  const order: string[] = []

  function visit(field: string): void {
    const s = state.get(field) ?? 0
    if (s === 1) {
      throw new Error(`Circular formula dependency detected involving column "${field}".`)
    }
    if (s === 2) return
    state.set(field, 1)
    const deps = depMap.get(field) ?? []
    for (const dep of deps) {
      if (depMap.has(dep)) {
        visit(dep)
      }
    }
    state.set(field, 2)
    order.push(field)
  }

  for (const col of formulaCols) {
    visit(col.field)
  }

  return order
}

export function evaluateFormula(expr: string, row: Readonly<Row>): number | null {
  const tokens = tokenizeFormula(expr)
  let pos = 0
  let steps = 0

  function tick(): void {
    steps += 1
    if (steps > MAX_EVAL_STEPS) {
      throw new Error('Formula evaluation step limit exceeded.')
    }
  }

  function peek(): Token | undefined {
    return tokens[pos]
  }

  function consume(): Token {
    tick()
    const tok = tokens[pos]
    if (!tok) {
      throw new Error('Unexpected end of formula.')
    }
    pos += 1
    return tok
  }

  function parseComparison(): number {
    let left = parseAdditive()
    while (true) {
      const tok = peek()
      if (
        tok?.type === 'op' &&
        (tok.value === '>' ||
          tok.value === '>=' ||
          tok.value === '<' ||
          tok.value === '<=' ||
          tok.value === '==' ||
          tok.value === '!=')
      ) {
        consume()
        const right = parseAdditive()
        if (tok.value === '>') left = left > right ? 1 : 0
        else if (tok.value === '>=') left = left >= right ? 1 : 0
        else if (tok.value === '<') left = left < right ? 1 : 0
        else if (tok.value === '<=') left = left <= right ? 1 : 0
        else if (tok.value === '==') left = left === right ? 1 : 0
        else left = left !== right ? 1 : 0
      } else {
        break
      }
    }
    return left
  }

  function parseAdditive(): number {
    let left = parseMultiplicative()
    while (true) {
      const tok = peek()
      if (tok?.type === 'op' && (tok.value === '+' || tok.value === '-')) {
        consume()
        const right = parseMultiplicative()
        left = tok.value === '+' ? left + right : left - right
      } else {
        break
      }
    }
    return left
  }

  function parseMultiplicative(): number {
    let left = parseUnary()
    while (true) {
      const tok = peek()
      if (tok?.type === 'op' && (tok.value === '*' || tok.value === '/')) {
        consume()
        const right = parseUnary()
        if (tok.value === '*') {
          left = left * right
        } else {
          left = right === 0 ? Number.NaN : left / right
        }
      } else {
        break
      }
    }
    return left
  }

  function parseUnary(): number {
    const tok = peek()
    if (tok?.type === 'op' && (tok.value === '+' || tok.value === '-')) {
      consume()
      const val = parseUnary()
      return tok.value === '-' ? -val : val
    }
    return parsePrimary()
  }

  function parsePrimary(): number {
    const tok = consume()
    if (tok.type === 'number') {
      return tok.value
    }
    if (tok.type === 'lparen') {
      const val = parseComparison()
      const close = consume()
      if (close.type !== 'rparen') {
        throw new Error('Expected closing parenthesis in formula.')
      }
      return val
    }
    if (tok.type === 'ident') {
      const next = peek()
      if (next?.type === 'lparen') {
        consume() // '('
        const args: number[] = []
        if (peek()?.type !== 'rparen') {
          while (true) {
            args.push(parseComparison())
            if (peek()?.type === 'comma') {
              consume()
            } else {
              break
            }
          }
        }
        const close = consume()
        if (close.type !== 'rparen') {
          throw new Error(`Expected closing parenthesis for ${tok.value}().`)
        }
        return invokeFunction(tok.value.toUpperCase(), args)
      }
      const rawVal: Value | undefined = row[tok.value]
      if (typeof rawVal === 'number' && Number.isFinite(rawVal)) {
        return rawVal
      }
      if (typeof rawVal === 'boolean') {
        return rawVal ? 1 : 0
      }
      return 0
    }
    throw new Error('Unexpected token in formula.')
  }

  function invokeFunction(name: string, args: number[]): number {
    switch (name) {
      case 'ROUND': {
        const val = args[0] ?? 0
        const digits = Math.max(0, Math.min(6, Math.trunc(args[1] ?? 0)))
        const factor = 10 ** digits
        return Math.round(val * factor) / factor
      }
      case 'MIN':
        return args.length > 0 ? Math.min(...args) : 0
      case 'MAX':
        return args.length > 0 ? Math.max(...args) : 0
      case 'ABS':
        return Math.abs(args[0] ?? 0)
      case 'IF':
        return (args[0] ?? 0) !== 0 ? (args[1] ?? 0) : (args[2] ?? 0)
      default:
        throw new Error(`Unsupported formula function "${name}".`)
    }
  }

  if (tokens.length === 0) return null
  const result = parseComparison()
  if (pos !== tokens.length) {
    throw new Error('Unexpected trailing tokens in formula.')
  }
  return Number.isFinite(result) ? result : null
}

export function applyRowFormulas(
  row: Row,
  columnMap: ReadonlyMap<string, NormalizedColumn>,
  formulaOrder: readonly string[],
): Row {
  if (formulaOrder.length === 0) return row
  for (const field of formulaOrder) {
    const col = columnMap.get(field)
    if (!col || !col.formula) continue
    row[field] = evaluateFormula(col.formula, row)
  }
  return row
}

export function computeSummaryValue(
  rows: readonly Row[],
  col: NormalizedColumn,
): number | null {
  if (!col.summary) return null
  if (col.summary === 'count') {
    return rows.length
  }
  const nums: number[] = []
  for (const row of rows) {
    const v = row[col.field]
    if (typeof v === 'number' && Number.isFinite(v)) {
      nums.push(v)
    }
  }
  if (nums.length === 0) return null
  switch (col.summary) {
    case 'sum':
      return nums.reduce((a, b) => a + b, 0)
    case 'avg':
      return Math.round((nums.reduce((a, b) => a + b, 0) / nums.length) * 100) / 100
    case 'min':
      return Math.min(...nums)
    case 'max':
      return Math.max(...nums)
  }
}
