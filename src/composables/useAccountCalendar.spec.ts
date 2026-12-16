import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AccountResponse } from '@/types/api'
import { buildCalendarMonth } from './useAccountCalendar'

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
    lastStatement: {
      id: 'stmt-1',
      accountId: 'acc-1',
      closingDate: '2026-11-13',
      dueDate: '2026-12-08',
      balance: 300,
      paid: 300,
      remaining: 0,
      status: 'PAID',
    },
    statementMissing: false,
    ...overrides,
  }
}

describe('buildCalendarMonth — closing days (ZEN-079)', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(2026, 11, 11, 12))
  })
  afterEach(() => {
    vi.useRealTimers()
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

describe('buildCalendarMonth — loan payment days (#22)', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(2026, 11, 14, 12))
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  function loan(overrides: Partial<AccountResponse> = {}): AccountResponse {
    return {
      id: 'car',
      name: 'Car loan',
      type: 'LOAN',
      currency: 'USD',
      currentBalance: -3929.93,
      paymentDueDay: 16,
      archived: false,
      createdAt: '2024-03-16T00:00:00Z',
      loanAmount: 32159.3,
      loanStartDate: '2024-03-16',
      monthlyPayment: 545.86,
      loanPrincipalPaid: 28229.37,
      loanInterestPaid: 2746.42,
      ...overrides,
    }
  }

  /** Events of the given month as `day: label (urgency)`. */
  function events(a: AccountResponse, year: number, month: number, lastPayment?: string | null) {
    const dates = lastPayment === undefined ? undefined : new Map([[a.id, lastPayment]])
    return buildCalendarMonth([a], year, month, dates)
      .flat()
      .filter((d) => d.inMonth)
      .flatMap((d) => d.events.map((e) => `${d.day}: ${e.label} (${e.urgency})`))
  }

  it('shows the next payment with its amount, coloured like the Loans table', () => {
    expect(events(loan(), 2026, 11, null)).toEqual(['16: Car loan — loan payment · $545.86 (danger)'])
    expect(events(loan(), 2027, 0, null)).toEqual(['16: Car loan — loan payment (null)'])
  })

  it("marks this month's date paid once the payment is in, and moves the amount to next month's", () => {
    expect(events(loan(), 2026, 11, '2026-12-13')).toEqual(['16: Car loan — loan payment · paid (null)'])
    expect(events(loan(), 2027, 0, '2026-12-13')).toEqual(['16: Car loan — loan payment · $545.86 (null)'])
  })

  it('keeps past dates plain', () => {
    expect(events(loan(), 2026, 10, null)).toEqual(['16: Car loan — loan payment (null)'])
  })

  it('shows nothing before the start date, without a due day, or once paid off', () => {
    expect(events(loan(), 2024, 1)).toEqual([])
    expect(events(loan({ paymentDueDay: undefined }), 2026, 11)).toEqual([])
    expect(events(loan({ currentBalance: 0 }), 2026, 11)).toEqual([])
  })
})
