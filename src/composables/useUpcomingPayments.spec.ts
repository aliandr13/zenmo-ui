import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AccountResponse, BillResponse, StatementResponse } from '@/types/api'
import { upcomingPayments } from './useUpcomingPayments'

function statement(remaining: number, dueDate: string): StatementResponse {
  return {
    id: 'stmt',
    accountId: 'card',
    closingDate: '2026-11-25',
    dueDate,
    balance: 450,
    paid: 450 - remaining,
    remaining,
    status: remaining > 0 ? 'DUE' : 'PAID',
  }
}

/** A card whose latest statement is due on Dec `paymentDueDay`, 2026 (unless `lastStatement` is overridden). */
function card(id: string, paymentDueDay: number, remaining: number, overrides: Partial<AccountResponse> = {}) {
  return {
    id,
    name: id,
    type: 'CREDIT',
    currency: 'USD',
    currentBalance: -remaining,
    paymentDueDay,
    closingDay: 25,
    archived: false,
    createdAt: '2026-01-01T00:00:00Z',
    lastStatement: statement(remaining, `2026-12-${String(paymentDueDay).padStart(2, '0')}`),
    ...overrides,
  } satisfies AccountResponse
}

function loan(id: string, paymentDueDay: number, overrides: Partial<AccountResponse> = {}): AccountResponse {
  return {
    id,
    name: id,
    type: 'LOAN',
    currency: 'USD',
    currentBalance: -5000,
    paymentDueDay,
    archived: false,
    createdAt: '2024-01-01T00:00:00Z',
    loanAmount: 10000,
    loanStartDate: '2024-01-16',
    monthlyPayment: 545.86,
    ...overrides,
  }
}

function bill(id: string, nextDueDate: string, overrides: Partial<BillResponse> = {}): BillResponse {
  return {
    id,
    name: id,
    dueDay: Number(nextDueDate.slice(8)),
    expectedAmount: 80,
    currency: 'USD',
    accountId: null,
    nextDueDate,
    status: 'DUE',
    paidThisCycle: 0,
    lastPaidDate: null,
    createdAt: '2026-01-01T00:00:00Z',
    ...overrides,
  }
}

const names = (rows: { name: string }[]) => rows.map((r) => r.name)

describe('upcomingPayments', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(2026, 11, 16, 12)) // Wed Dec 16, 2026
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('includes everything from today through 14 days ahead, not day 15', () => {
    const rows = upcomingPayments(
      [card('card-14', 30, 100), card('card-15', 31, 100)],
      [bill('today', '2026-12-16'), bill('bill-14', '2026-12-30'), bill('bill-15', '2026-12-31')],
      new Map(),
    )
    expect(names(rows)).toEqual(['today', 'bill-14', 'card-14'])
    expect(rows.map((r) => r.next.days)).toEqual([0, 14, 14])
  })

  it('includes only credit cards with something left on the latest statement', () => {
    const rows = upcomingPayments(
      [card('owed', 20, 120.5), card('paid', 20, 0), card('no-statement', 20, 0, { lastStatement: null })],
      [],
      new Map(),
    )
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ kind: 'card', name: 'owed', accountId: 'owed', amount: 120.5, currency: 'USD' })
  })

  it("dates a card by its statement's due date, not the due day setting", () => {
    const rows = upcomingPayments(
      [
        card('moved', 20, 100, { lastStatement: statement(100, '2026-12-18') }),
        card('no-due-day', 20, 100, { paymentDueDay: undefined }),
      ],
      [],
      new Map(),
    )
    expect(rows.map((r) => [r.name, r.next.date, r.overdue])).toEqual([
      ['moved', new Date(2026, 11, 18), false],
      ['no-due-day', new Date(2026, 11, 20), false],
    ])
  })

  it('keeps an overdue card statement listed, flagged and first, however long ago it was due', () => {
    const rows = upcomingPayments(
      [
        card('late', 20, 250, { lastStatement: statement(250, '2026-12-15') }),
        card('very-late', 20, 80, { lastStatement: statement(80, '2026-10-20') }),
        card('late-but-paid', 20, 0, { lastStatement: statement(0, '2026-12-15') }),
      ],
      [bill('today', '2026-12-16')],
      new Map(),
    )
    expect(rows.map((r) => [r.name, r.next.days, r.overdue, r.amount])).toEqual([
      ['very-late', -57, true, 80],
      ['late', -1, true, 250],
      ['today', 0, false, 80],
    ])
  })

  it('keeps an overdue bill listed and flagged, and leaves a paid one out (#38)', () => {
    const rows = upcomingPayments(
      [],
      [
        bill('missed', '2026-11-20', { status: 'OVERDUE' }),
        bill('paid', '2026-12-20', { status: 'PAID', paidThisCycle: 80 }),
        bill('due', '2026-12-18'),
      ],
      new Map(),
    )
    expect(rows.map((r) => [r.name, r.next.days, r.overdue])).toEqual([
      ['missed', -26, true],
      ['due', 2, false],
    ])
  })

  it('uses the bill expected amount and currency, with or without a paying account', () => {
    const rows = upcomingPayments(
      [],
      [
        bill('rent', '2026-12-20', { expectedAmount: 1500, currency: 'EUR', accountId: 'chase' }),
        bill('phone', '2026-12-18'),
      ],
      new Map(),
    )
    expect(rows.map((r) => [r.kind, r.name, r.amount, r.currency, r.accountId])).toEqual([
      ['bill', 'phone', 80, 'USD', null],
      ['bill', 'rent', 1500, 'EUR', null],
    ])
  })

  it('reads the bill date as a local date (not UTC midnight)', () => {
    const [row] = upcomingPayments([], [bill('rent', '2026-12-20')], new Map())
    expect(row!.next.date).toEqual(new Date(2026, 11, 20))
    expect(row!.next.days).toBe(4)
  })

  it('includes a loan payment with its monthly payment, unless this period is already paid', () => {
    const rows = upcomingPayments(
      [loan('car', 16), loan('home', 20, { monthlyPayment: null }), loan('paid-up', 18)],
      [],
      // paid-up: paid on Dec 1, after the previous due date (Nov 18) → next is Jan 18.
      new Map([['paid-up', '2026-12-01']]),
    )
    expect(rows.map((r) => [r.kind, r.name, r.amount, r.next.days])).toEqual([
      ['loan', 'car', 545.86, 0],
      ['loan', 'home', null, 4],
    ])
  })

  it('leaves out archived accounts and other account types', () => {
    const checking: AccountResponse = { ...loan('checking', 20), type: 'CHECKING' }
    const rows = upcomingPayments(
      [card('old', 20, 100, { archived: true }), loan('old-loan', 20, { archived: true }), checking],
      [],
      new Map(),
    )
    expect(rows).toEqual([])
  })

  it('sorts by date, then by name across kinds', () => {
    const rows = upcomingPayments(
      [card('Visa', 20, 100), loan('Car', 18)],
      [bill('rent', '2026-12-20'), bill('Gym', '2026-12-17')],
      new Map(),
    )
    expect(names(rows)).toEqual(['Gym', 'Car', 'rent', 'Visa'])
  })
})
