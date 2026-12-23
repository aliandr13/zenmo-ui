import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AccountResponse, BillResponse } from '@/types/api'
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

describe('buildCalendarMonth — overdue card statement (#43)', () => {
  // Today is Dec 21; the card is due on the 20th and $250 of the statement due Dec 20 is still owed.
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(2026, 11, 21, 12))
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  const owed = (dueDate: string) =>
    card({
      paymentDueDay: 20,
      closingDay: 25,
      lastStatement: {
        id: 'stmt-1',
        accountId: 'acc-1',
        closingDate: '2026-11-25',
        dueDate,
        balance: 300,
        paid: 50,
        remaining: 250,
        status: 'OVERDUE',
      },
    })
  const dueEvents = (a: AccountResponse, year: number, month: number) =>
    buildCalendarMonth([a], year, month)
      .flat()
      .filter((d) => d.inMonth)
      .flatMap((d) => d.events.filter((e) => e.kind === 'due').map((e) => `${d.day}: ${e.label} (${e.urgency})`))

  it("keeps the overdue statement's due date red with the amount, and the next due day plain", () => {
    expect(dueEvents(owed('2026-12-20'), 2026, 11)).toEqual(['20: AmEx — payment due · $250.00 (danger)'])
    expect(dueEvents(owed('2026-12-20'), 2027, 0)).toEqual(['20: AmEx — payment due (null)'])
  })

  it("doesn't flag this month's due day again for a statement overdue since last month", () => {
    expect(dueEvents(owed('2026-11-20'), 2026, 10)).toEqual(['20: AmEx — payment due · $250.00 (danger)'])
    expect(dueEvents(owed('2026-11-20'), 2026, 11)).toEqual(['20: AmEx — payment due (null)'])
  })

  it("shows a statement due on another day than the card's on its own date, next to the plain due day", () => {
    expect(dueEvents(owed('2026-12-23'), 2026, 11)).toEqual([
      '20: AmEx — payment due (null)',
      '23: AmEx — payment due · $250.00 (danger)',
    ])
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

describe('buildCalendarMonth — bill due days (#41)', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(2026, 11, 14, 12))
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  function bill(overrides: Partial<BillResponse> = {}): BillResponse {
    return {
      id: 'rent',
      name: 'Rent',
      dueDay: 16,
      expectedAmount: 1200,
      currency: 'USD',
      accountId: null,
      nextDueDate: '2026-12-16',
      status: 'DUE',
      paidThisCycle: 0,
      lastPaidDate: null,
      createdAt: '2026-01-01T00:00:00Z',
      ...overrides,
    }
  }

  /** Events of the given month as `day: label (urgency)`. */
  function events(bills: BillResponse[], year: number, month: number, accounts: AccountResponse[] = []) {
    return buildCalendarMonth(accounts, year, month, undefined, bills)
      .flat()
      .filter((d) => d.inMonth)
      .flatMap((d) => d.events.map((e) => `${d.day}: ${e.label} (${e.urgency})`))
  }

  it('shows a due bill on its next due date with the expected amount, coloured as it nears', () => {
    expect(events([bill()], 2026, 11)).toEqual(['16: Rent — bill · $1,200.00 (danger)'])
    expect(events([bill({ nextDueDate: '2026-12-19' })], 2026, 11)).toEqual(['19: Rent — bill · $1,200.00 (warning)'])
    expect(events([bill({ nextDueDate: '2026-12-25' })], 2026, 11)).toEqual(['25: Rent — bill · $1,200.00 (null)'])
  })

  it('keeps a due bill red once its date is past (page left open over midnight), like the Bills table', () => {
    expect(events([bill({ nextDueDate: '2026-12-13' })], 2026, 11)).toEqual(['13: Rent — bill · $1,200.00 (danger)'])
  })

  it('shows only the next due date, not the other months', () => {
    expect(events([bill()], 2027, 0)).toEqual([])
    expect(events([bill()], 2026, 10)).toEqual([])
  })

  it("shows a paid bill plain on next month's date", () => {
    const paid = bill({ status: 'PAID', nextDueDate: '2027-01-16', paidThisCycle: 1200, lastPaidDate: '2026-12-10' })
    expect(events([paid], 2026, 11)).toEqual([])
    expect(events([paid], 2027, 0)).toEqual(['16: Rent — bill · $1,200.00 (null)'])
  })

  it('keeps an overdue bill red on its missed date, which is in the past', () => {
    const overdue = bill({ status: 'OVERDUE', nextDueDate: '2026-12-01', dueDay: 1 })
    const day = buildCalendarMonth([], 2026, 11, undefined, [overdue])
      .flat()
      .find((d) => d.inMonth && d.day === 1)!
    expect(day.isPast).toBe(true)
    expect(day.urgency).toBe('danger')
    expect(day.events.map((e) => e.label)).toEqual(['Rent — bill · $1,200.00 · overdue'])
  })

  it("also shows an overdue bill on this cycle's due date, so a miss last month shows this month", () => {
    // Today is Dec 14 and Rent is due on the 25th, unpaid in November: the server sends the missed Nov 25.
    const overdue = bill({ status: 'OVERDUE', nextDueDate: '2026-11-25', dueDay: 25 })
    expect(events([overdue], 2026, 11)).toEqual(['25: Rent — bill · $1,200.00 · overdue since November 25 (danger)'])
    expect(events([overdue], 2026, 10)).toEqual(['25: Rent — bill · $1,200.00 · overdue (danger)'])
    expect(events([overdue], 2027, 0)).toEqual([])
  })

  it("clamps this cycle's due day to the month like the server", () => {
    // Due on the 31st: November's falls on the 30th, December's on the 31st.
    const overdue = bill({ status: 'OVERDUE', nextDueDate: '2026-11-30', dueDay: 31 })
    expect(events([overdue], 2026, 11)).toEqual(['31: Rent — bill · $1,200.00 · overdue since November 30 (danger)'])
  })

  it("rolls this cycle's due date over into January after a missed December", () => {
    // Today is Jan 5, 2027 and the bill is due on the 31st: the server sends the missed Dec 31.
    vi.setSystemTime(new Date(2027, 0, 5, 12))
    const overdue = bill({ status: 'OVERDUE', nextDueDate: '2026-12-31', dueDay: 31 })
    expect(events([overdue], 2027, 0)).toEqual(['31: Rent — bill · $1,200.00 · overdue since December 31 (danger)'])
    expect(events([overdue], 2026, 11)).toEqual(['31: Rent — bill · $1,200.00 · overdue (danger)'])
  })

  it('ignores a malformed date', () => {
    expect(events([bill({ nextDueDate: 'soon' })], 2026, 11)).toEqual([])
  })

  it("sorts a day's bills with the accounts by name", () => {
    const loanOnThe16th: AccountResponse = {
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
    }
    expect(
      events([bill({ id: 'water', name: 'Water', expectedAmount: 40 }), bill()], 2026, 11, [loanOnThe16th]),
    ).toEqual([
      '16: Car loan — loan payment · $545.86 (danger)',
      '16: Rent — bill · $1,200.00 (danger)',
      '16: Water — bill · $40.00 (danger)',
    ])
  })
})
