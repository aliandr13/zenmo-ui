/**
 * Amount field input (#26): a plain number, or an Excel-like expression that starts with `=` (`=200+123` → 323).
 * Own recursive-descent parser: no `eval()` / `Function()`.
 *
 * Grammar (after the leading `=`):
 *   expr    = term (('+' | '-') term)*
 *   term    = unary (('*' | '/') unary)*
 *   unary   = ('+' | '-')? primary         (no sign right after a binary '+' / '-')
 *   primary = number | '(' expr ')'
 * `×`, `x`, `X` are `*`; `÷` is `/`; `−` (minus sign) is `-`. Spaces are ignored.
 */

type Token = { kind: 'num'; value: number } | { kind: 'op'; value: '+' | '-' | '*' | '/' | '(' | ')' }

const OPERATORS: Record<string, '+' | '-' | '*' | '/' | '(' | ')'> = {
  '+': '+',
  '-': '-',
  '−': '-',
  '*': '*',
  '×': '*',
  x: '*',
  X: '*',
  '/': '/',
  '÷': '/',
  '(': '(',
  ')': ')',
}

/** Longest expression (after the `=`) the parser reads; longer ones are an invalid expression. */
export const MAX_EXPRESSION_LENGTH = 200

const NUMBER = /^(\d+\.?\d*|\.\d+)/

/** Plain number as typed without `=`: optional sign, digits, optional decimals. */
const PLAIN_NUMBER = /^[+\-−]?(\d+\.?\d*|\.\d+)$/

function tokenize(src: string): Token[] | null {
  const tokens: Token[] = []
  let i = 0
  while (i < src.length) {
    const ch = src[i]!
    if (/\s/.test(ch)) {
      i++
      continue
    }
    const op = OPERATORS[ch]
    if (op) {
      tokens.push({ kind: 'op', value: op })
      i++
      continue
    }
    const m = NUMBER.exec(src.slice(i))
    if (!m) return null
    tokens.push({ kind: 'num', value: Number(m[0]) })
    i += m[0].length
  }
  return tokens
}

class Parser {
  private pos = 0

  constructor(private readonly tokens: Token[]) {}

  parse(): number | null {
    const value = this.expr()
    if (value === null || this.pos !== this.tokens.length) return null
    return value
  }

  private peekOp(...ops: string[]): string | null {
    const t = this.tokens[this.pos]
    return t?.kind === 'op' && ops.includes(t.value) ? t.value : null
  }

  private expr(): number | null {
    let left = this.term()
    let op: string | null
    while (left !== null && (op = this.peekOp('+', '-'))) {
      this.pos++
      const right = this.term()
      if (right === null) return null
      left = op === '+' ? left + right : left - right
    }
    return left
  }

  private term(): number | null {
    let left = this.unary()
    let op: string | null
    while (left !== null && (op = this.peekOp('*', '/'))) {
      this.pos++
      const right = this.unary()
      if (right === null) return null
      if (op === '/' && right === 0) return null
      left = op === '*' ? left * right : left / right
    }
    return left
  }

  /**
   * At most one sign, and not right after a binary `+` / `-`: `=123----3` or `=5--3` is an invalid expression rather
   * than a silent double negation. (`primary` doesn't take a sign, so a second one in a row fails there.)
   */
  private unary(): number | null {
    const op = this.peekOp('+', '-')
    if (op) {
      const prev = this.tokens[this.pos - 1]
      if (prev?.kind === 'op' && (prev.value === '+' || prev.value === '-')) return null
      this.pos++
    }
    const value = this.primary()
    return value === null ? null : op === '-' ? -value : value
  }

  private primary(): number | null {
    const t = this.tokens[this.pos]
    if (t?.kind === 'num') {
      this.pos++
      return t.value
    }
    if (this.peekOp('(')) {
      this.pos++
      const value = this.expr()
      if (value === null || !this.peekOp(')')) return null
      this.pos++
      return value
    }
    return null
  }
}

/** Evaluates an expression without the leading `=`; null when it is invalid (syntax, division by zero, empty). */
export function evaluateExpression(src: string): number | null {
  // Nested parentheses still recurse; the cap bounds the depth far below the call stack limit.
  if (src.length > MAX_EXPRESSION_LENGTH) return null
  const tokens = tokenize(src)
  if (!tokens || tokens.length === 0) return null
  const value = new Parser(tokens).parse()
  return value !== null && Number.isFinite(value) ? value : null
}

/**
 * Rounds to `fractionDigits` decimals, halves away from zero (like `Intl.NumberFormat` in `formatMoney`).
 * `toPrecision(15)` first drops binary noise, so 1.005 rounds to 1.01 and 0.1 + 0.2 to 0.3.
 */
export function roundMoney(value: number, fractionDigits: number): number {
  const factor = 10 ** fractionDigits
  const scaled = Number((Math.abs(value) * factor).toPrecision(15))
  const rounded = (Math.sign(value) * Math.round(scaled)) / factor
  return rounded === 0 ? 0 : rounded
}

export type AmountParse =
  { kind: 'empty' } | { kind: 'value'; value: number; expression: boolean } | { kind: 'error'; message: string }

export const INVALID_EXPRESSION = 'Invalid expression'
export const INVALID_NUMBER = 'Enter a number, or an expression that starts with ='

/** Reads an amount field's text: empty, a number (rounded to the currency's minor unit), or an error. */
export function parseAmount(text: string, fractionDigits: number): AmountParse {
  const trimmed = text.trim()
  if (trimmed === '') return { kind: 'empty' }
  if (trimmed.startsWith('=')) {
    const value = evaluateExpression(trimmed.slice(1))
    if (value === null) return { kind: 'error', message: INVALID_EXPRESSION }
    return { kind: 'value', value: roundMoney(value, fractionDigits), expression: true }
  }
  if (!PLAIN_NUMBER.test(trimmed)) return { kind: 'error', message: INVALID_NUMBER }
  const value = Number(trimmed.replace('−', '-'))
  return { kind: 'value', value: roundMoney(value, fractionDigits), expression: false }
}
