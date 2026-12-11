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
