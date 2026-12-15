import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AccountResponse, StatementResponse } from '@/types/api'
import {
  closingUrgencyClass,
  isClosingDateQuiet,
  remainingUrgencyClass,
  utilizationClass,
  utilizationCell,
  utilizationLevel,
  utilizationValue,
} from './useAccountTableFormatters'

function paidStatement(overrides: Partial<StatementResponse> = {}): StatementResponse {
  return {
    id: 'stmt-1',
    accountId: 'acc-1',
    closingDate: '2026-11-13',
    dueDate: '2026-12-08',
    balance: 300,
    paid: 300,
    remaining: 0,
    status: 'PAID',
    ...overrides,
  }
}

/** Credit card closing on the 13th (2 days after the fixed today), 5% used and its latest statement paid. */
function card(overrides: Partial<AccountResponse> = {}): AccountResponse {
  return {
    id: 'acc-1',
    name: 'AmEx',
    type: 'CREDIT',
    currency: 'USD',
    creditLimit: 1000,
    currentBalance: -50,
    closingDay: 13,
    paymentDueDay: 8,
    archived: false,
    createdAt: '2026-01-01T00:00:00Z',
    lastStatement: paidStatement(),
    statementMissing: false,
    ...overrides,
  }
}

describe('utilizationLevel / utilizationClass (ZEN-079)', () => {
  it.each([
    [null, null],
    [undefined, null],
    [Number.NaN, null],
    [-0.5, null],
    [0, null],
    [0.1, null],
    [0.10004, null], // displayed as 10%
    [0.1001, null], // displayed as 10%
    [0.101, 'warning'],
    [0.2, 'warning'],
    [0.20004, 'warning'], // displayed as 20%
    [0.2001, 'warning'], // displayed as 20%
    [0.201, 'danger'],
    [1.5, 'danger'],
  ])('%s → %s', (value, level) => {
    expect(utilizationLevel(value)).toBe(level)
  })

  it('maps the level to Bootstrap text classes', () => {
    expect(utilizationClass(0.05)).toBe('')
    expect(utilizationClass(0.15)).toBe('text-warning fw-semibold')
    expect(utilizationClass(0.25)).toBe('text-danger fw-semibold')
  })
})

describe('utilizationValue', () => {
  it('shows an overpaid card (balance in credit) as 0%, not negative', () => {
    expect(utilizationValue(20, 1000)).toBe(0)
    expect(utilizationCell(utilizationValue(20, 1000))).toBe('0%')
    expect(utilizationCell(utilizationValue(0, 1000))).toBe('0%')
    expect(utilizationValue(-250, 1000)).toBe(0.25)
    expect(utilizationValue(-250, 0)).toBeNull()
  })
})

describe('closing date marking (ZEN-079)', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(2026, 11, 11, 12))
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('is quiet when utilization is ≤ 10% and the latest statement is paid', () => {
    expect(isClosingDateQuiet(card())).toBe(true)
    expect(isClosingDateQuiet(card({ currentBalance: -100 }))).toBe(true) // exactly 10%
    expect(isClosingDateQuiet(card({ currentBalance: 20 }))).toBe(true) // card in credit
    expect(closingUrgencyClass(card())).toBe('')
  })

  it.each<[string, Partial<AccountResponse>]>([
    ['utilization above 10%', { currentBalance: -101 }],
    ['something left to pay', { lastStatement: paidStatement({ paid: 100, remaining: 200, status: 'PARTIAL' }) }],
    ['no statement entered', { lastStatement: null }],
    ['a newer statement is missing', { statementMissing: true }],
    ['no credit limit', { creditLimit: undefined }],
  ])('is still marked with %s', (_, overrides) => {
    const a = card(overrides)
    expect(isClosingDateQuiet(a)).toBe(false)
    expect(closingUrgencyClass(a)).toBe('text-danger fw-semibold')
  })

  it('is never quiet for a non-credit account', () => {
    expect(isClosingDateQuiet(card({ type: 'CHECKING' }))).toBe(false)
  })
})

describe('remainingUrgencyClass (#17)', () => {
  // Today is Dec 11: day 13 is red (2 days), day 16 yellow (5 days), day 25 uncoloured (14 days).
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(2026, 11, 11, 12))
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  const owed = paidStatement({ paid: 0, remaining: 300, status: 'DUE' })
  const red = 'text-danger fw-semibold'
  const yellow = 'text-warning fw-semibold'

  it('takes the red of a due date within 3 days', () => {
    expect(remainingUrgencyClass(card({ lastStatement: owed, paymentDueDay: 13, closingDay: 25 }))).toBe(red)
  })

  it('takes the yellow of a closing date under 7 days', () => {
    expect(remainingUrgencyClass(card({ lastStatement: owed, paymentDueDay: 25, closingDay: 16 }))).toBe(yellow)
  })

  it.each([
    ['due red, closing yellow', 13, 16],
    ['due yellow, closing red', 16, 13],
  ])('uses the stronger colour when both are coloured (%s)', (_, paymentDueDay, closingDay) => {
    expect(remainingUrgencyClass(card({ lastStatement: owed, paymentDueDay, closingDay }))).toBe(red)
  })

  it('is uncoloured when neither date is', () => {
    expect(remainingUrgencyClass(card({ lastStatement: owed, paymentDueDay: 25, closingDay: 26 }))).toBe('')
  })

  it('is uncoloured on a paid card even when its closing date is coloured', () => {
    const a = card({ currentBalance: -500 }) // 50% used, so the closing date (13th) is red
    expect(closingUrgencyClass(a)).toBe(red)
    expect(remainingUrgencyClass(a)).toBe('')
  })

  it('is uncoloured without a statement', () => {
    const a = card({ lastStatement: null, paymentDueDay: 13 })
    expect(closingUrgencyClass(a)).toBe(red)
    expect(remainingUrgencyClass(a)).toBe('')
  })

  it('is uncoloured for a non-credit account', () => {
    expect(remainingUrgencyClass(card({ type: 'CHECKING', lastStatement: owed, paymentDueDay: 13 }))).toBe('')
  })
})
