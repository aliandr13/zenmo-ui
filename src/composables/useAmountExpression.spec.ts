import { describe, expect, it } from 'vitest'
import {
  evaluateExpression,
  INVALID_EXPRESSION,
  MAX_EXPRESSION_LENGTH,
  INVALID_NUMBER,
  parseAmount,
  roundMoney,
} from './useAmountExpression'

describe('evaluateExpression', () => {
  it.each([
    ['200+123', 323],
    ['10-4-3', 3],
    ['2+3*4', 14],
    ['20/4/5', 1],
    ['(2+3)*4', 20],
    ['((1+2)*(3+4))', 21],
    ['(45.50+12)*2', 115],
    ['.5+1.', 1.5],
    ['-5+2', -3],
    ['-(2+3)', -5],
    ['2*-3', -6],
    ['--4', 4],
    ['+7', 7],
    [' 1 + 2 * 3 ', 7],
  ])('%s = %d', (src, expected) => {
    expect(evaluateExpression(src)).toBe(expected)
  })

  it.each([
    ['6×7', 42],
    ['6x7', 42],
    ['6X7', 42],
    ['84÷2', 42],
    ['50−8', 42],
  ])('accepts the symbol in %s', (src, expected) => {
    expect(evaluateExpression(src)).toBe(expected)
  })

  it.each([
    ['empty', ''],
    ['spaces only', '   '],
    ['trailing operator', '1+'],
    ['two binary operators', '1*/2'],
    ['unclosed parenthesis', '(1+2'],
    ['extra closing parenthesis', '1+2)'],
    ['empty parentheses', '()'],
    ['division by zero', '1/0'],
    ['division by a zero expression', '1/(2-2)'],
    ['letters', '1+a'],
    ['two decimal points', '1.2.3'],
    ['missing operator', '2 3'],
    ['implicit multiplication', '2(3)'],
  ])('rejects %s', (_, src) => {
    expect(evaluateExpression(src)).toBeNull()
  })

  it('reads a long run of signs without recursion', () => {
    expect(evaluateExpression('-'.repeat(99) + '5')).toBe(-5)
    // The first - is binary; the 90 unary minus signs after it cancel out: 3 - 2.
    expect(evaluateExpression('3-' + '-+'.repeat(90) + '2')).toBe(1)
  })

  it.each([
    ['thousands of signs', '-'.repeat(10_000) + '1'],
    ['deeply nested parentheses', '('.repeat(10_000) + '1' + ')'.repeat(10_000)],
    ['a long sum', '1+'.repeat(100) + '1'],
  ])('rejects an expression longer than the cap without throwing: %s', (_, src) => {
    expect(() => evaluateExpression(src)).not.toThrow()
    expect(evaluateExpression(src)).toBeNull()
  })

  it('accepts an expression of exactly the maximum length', () => {
    const src = '+'.repeat(MAX_EXPRESSION_LENGTH - 1) + '7'
    expect(src).toHaveLength(MAX_EXPRESSION_LENGTH)
    expect(evaluateExpression(src)).toBe(7)
    expect(evaluateExpression('+' + src)).toBeNull()
  })
})

describe('roundMoney', () => {
  it.each([
    [1.005, 2, 1.01],
    [-1.005, 2, -1.01],
    [2.5, 0, 3],
    [-2.5, 0, -3],
    [0.1 + 0.2, 2, 0.3],
    [1.2345, 3, 1.235],
    [-0.001, 2, 0],
  ])('rounds %d to %d decimals as %d (halves away from zero)', (value, digits, expected) => {
    expect(roundMoney(value, digits)).toBe(expected)
  })

  it('never returns negative zero', () => {
    expect(Object.is(roundMoney(-0.001, 2), 0)).toBe(true)
  })
})

describe('parseAmount', () => {
  it('is empty for blank text', () => {
    expect(parseAmount('  ', 2)).toEqual({ kind: 'empty' })
  })

  it('evaluates an expression and rounds it to the minor unit', () => {
    expect(parseAmount('=10/3', 2)).toEqual({ kind: 'value', value: 3.33, expression: true })
    expect(parseAmount(' =10/3', 0)).toEqual({ kind: 'value', value: 3, expression: true })
  })

  it('reads a plain number', () => {
    expect(parseAmount(' -12.5 ', 2)).toEqual({ kind: 'value', value: -12.5, expression: false })
    expect(parseAmount('−3', 2)).toEqual({ kind: 'value', value: -3, expression: false })
    expect(parseAmount('1.239', 2)).toEqual({ kind: 'value', value: 1.24, expression: false })
  })

  it('needs the = for an expression', () => {
    expect(parseAmount('200+123', 2)).toEqual({ kind: 'error', message: INVALID_NUMBER })
    expect(parseAmount('abc', 2)).toEqual({ kind: 'error', message: INVALID_NUMBER })
  })

  it('reports an invalid expression', () => {
    expect(parseAmount('=', 2)).toEqual({ kind: 'error', message: INVALID_EXPRESSION })
    expect(parseAmount('=1/0', 2)).toEqual({ kind: 'error', message: INVALID_EXPRESSION })
  })
})
