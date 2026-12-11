import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AccountResponse, StatementResponse } from '@/types/api'
import {
  closingUrgencyClass,
  isClosingDateQuiet,
  utilizationClass,
  utilizationCell,
  utilizationLevel,
  utilizationValue,
} from './useAccountTableFormatters'
import { buildCalendarMonth } from './useAccountCalendar'
import { formatUtilizationLines } from './useDashboardSummaries'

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

  it('leaves a quiet closing day plain on the calendar and keeps others urgent', () => {
    const closingUrgency = (a: AccountResponse) =>
      buildCalendarMonth([a], 2026, 11)
        .flat()
        .flatMap((d) => d.events)
        .find((e) => e.kind === 'closing')?.urgency
    expect(closingUrgency(card())).toBeNull()
    expect(closingUrgency(card({ currentBalance: -300 }))).toBe('danger')
  })
})

describe('formatUtilizationLines (ZEN-079)', () => {
  it('colors each currency line by its utilization', () => {
    const lines = formatUtilizationLines(new Map([['USD', 25], ['EUR', 10], ['CAD', 12.5]]))
    expect(lines).toEqual([
      { text: '12.5% (CAD)', cls: 'text-warning fw-semibold' },
      { text: '10% (EUR)', cls: '' },
      { text: '25% (USD)', cls: 'text-danger fw-semibold' },
    ])
  })
})
