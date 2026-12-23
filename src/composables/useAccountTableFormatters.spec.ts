import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AccountResponse, StatementResponse } from '@/types/api'
import {
  accountOptionLabel,
  cardNextPayment,
  cardUrgency,
  closingUrgencyClass,
  creditUtilizationByCurrency,
  daysUntilPaymentDue,
  dueCell,
  dueDaysLeft,
  formatDayHeader,
  formatPercent,
  formatUtilizationLines,
  loanNextPayment,
  loanNextPaymentCell,
  loanNextPaymentDaysLeft,
  loanNextPaymentUrgencyClass,
  loanPaidPercent,
  loanRemaining,
  paymentDueUrgencyClass,
  typeLabel,
  isClosingDateQuiet,
  remainingUrgencyClass,
  sortByNeedsAttention,
  utilizationClass,
  utilizationCell,
  utilizationLevel,
  utilizationValue,
  upcomingDaysLeft,
  upcomingFromIso,
  upcomingUrgencyClass,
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

/** A statement with everything still owed, due on the given day of December 2026 (the fixed today's month). */
function owedDueOn(day: number): StatementResponse {
  return paidStatement({ dueDate: `2026-12-${String(day).padStart(2, '0')}`, paid: 0, remaining: 300, status: 'DUE' })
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

describe('accountOptionLabel (#51)', () => {
  it('puts the type first, so the type-sorted pickers line up', () => {
    expect(accountOptionLabel({ name: 'AmEx', type: 'CREDIT' })).toBe('Credit - AmEx')
    expect(accountOptionLabel({ name: 'My Bank', type: 'CHECKING' })).toBe('Checking - My Bank')
    expect(accountOptionLabel({ name: 'Car', type: 'LOAN' })).toBe('Loan - Car')
  })
})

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

  it('has no value for a negative limit and is not capped above 100%', () => {
    expect(utilizationValue(-250, -1000)).toBeNull()
    expect(utilizationValue(-1200, 1000)).toBe(1.2)
  })
})

describe('creditUtilizationByCurrency (#7)', () => {
  function card(currency: string, currentBalance: number, creditLimit?: number): AccountResponse {
    return {
      id: `${currency}-${currentBalance}`,
      name: 'Card',
      type: 'CREDIT',
      currency,
      creditLimit,
      currentBalance,
      archived: false,
      createdAt: '2026-01-01T00:00:00Z',
    } as AccountResponse
  }

  it('leaves out cards without a usable limit (the issue example: 5%, not 15%)', () => {
    const util = creditUtilizationByCurrency([card('USD', -50, 1000), card('USD', -100), card('USD', -30, 0)])
    expect(util).toEqual(new Map([['USD', 0.05]]))
  })

  it('counts an overpaid card as 0 owed, but its limit still counts', () => {
    expect(creditUtilizationByCurrency([card('USD', 200, 1000), card('USD', -100, 1000)])).toEqual(
      new Map([['USD', 0.05]]),
    )
  })

  it('groups by currency and skips other account types', () => {
    const checking = { ...card('USD', -500, 1000), type: 'CHECKING' } as AccountResponse
    const util = creditUtilizationByCurrency([card('USD', -100, 1000), card('EUR', -600, 500), checking])
    expect(util).toEqual(
      new Map([
        ['USD', 0.1],
        ['EUR', 1.2],
      ]),
    )
  })

  it('is empty when no card has a limit', () => {
    expect(creditUtilizationByCurrency([card('USD', -100)]).size).toBe(0)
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

  const red = 'text-danger fw-semibold'
  const yellow = 'text-warning fw-semibold'

  it('takes the red of a due date within 3 days', () => {
    expect(remainingUrgencyClass(card({ lastStatement: owedDueOn(13), paymentDueDay: 13, closingDay: 25 }))).toBe(red)
  })

  it('takes the yellow of a closing date under 7 days', () => {
    expect(remainingUrgencyClass(card({ lastStatement: owedDueOn(25), paymentDueDay: 25, closingDay: 16 }))).toBe(
      yellow,
    )
  })

  it.each([
    ['due red, closing yellow', 13, 16],
    ['due yellow, closing red', 16, 13],
  ])('uses the stronger colour when both are coloured (%s)', (_, paymentDueDay, closingDay) => {
    expect(remainingUrgencyClass(card({ lastStatement: owedDueOn(paymentDueDay), paymentDueDay, closingDay }))).toBe(
      red,
    )
  })

  it('is uncoloured when neither date is', () => {
    expect(remainingUrgencyClass(card({ lastStatement: owedDueOn(25), paymentDueDay: 25, closingDay: 26 }))).toBe('')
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
    expect(remainingUrgencyClass(card({ type: 'CHECKING', lastStatement: owedDueOn(13), paymentDueDay: 13 }))).toBe('')
  })
})

describe('cardUrgency / sortByNeedsAttention (#20)', () => {
  // Today is Dec 11: day 12 is red (1 day), day 13 red (2 days), day 16 yellow (5 days), day 25 uncoloured (14 days).
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(2026, 11, 11, 12))
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  /** A card owing on its statement, due and closing on the given days. */
  const owing = (name: string, paymentDueDay: number, closingDay: number) =>
    card({ id: name, name, lastStatement: owedDueOn(paymentDueDay), paymentDueDay, closingDay })
  /** A quiet card (paid, 5% used): only its closing date could be near, and it is not coloured. */
  const quiet = (name: string, closingDay: number) => card({ id: name, name, paymentDueDay: 25, closingDay })
  const order = (...cards: AccountResponse[]) => sortByNeedsAttention(cards).map((a) => a.name)

  describe('cardUrgency', () => {
    it('takes a coloured due date', () => {
      expect(cardUrgency(owing('A', 13, 25))).toEqual({ level: 'danger', days: 2 })
    })

    it('takes a coloured closing date', () => {
      expect(cardUrgency(owing('A', 25, 16))).toEqual({ level: 'warning', days: 5 })
    })

    it('takes the stronger colour and the nearer coloured date when both are coloured', () => {
      expect(cardUrgency(owing('A', 16, 13))).toEqual({ level: 'danger', days: 2 })
      expect(cardUrgency(owing('A', 13, 12))).toEqual({ level: 'danger', days: 1 })
    })

    it('is null for a quiet card closing soon', () => {
      expect(cardUrgency(quiet('A', 13))).toBeNull()
    })

    it('is null when neither date is coloured, whatever the utilization', () => {
      expect(cardUrgency(owing('A', 25, 26))).toBeNull()
      expect(cardUrgency({ ...owing('A', 25, 26), currentBalance: -900 })).toBeNull() // 90% used
    })

    it('is null for a non-credit account', () => {
      expect(cardUrgency(card({ type: 'CHECKING', lastStatement: owedDueOn(13), paymentDueDay: 13 }))).toBeNull()
    })
  })

  describe('sortByNeedsAttention', () => {
    it('puts a red card before a yellow one', () => {
      expect(order(owing('Yellow', 16, 25), owing('Red', 13, 25))).toEqual(['Red', 'Yellow'])
    })

    it('puts a yellow card before a quiet one closing sooner', () => {
      expect(order(quiet('Quiet', 12), owing('Yellow', 16, 25))).toEqual(['Yellow', 'Quiet'])
    })

    it('orders red cards by their coloured date, then by name', () => {
      expect(order(owing('b-later', 13, 25), owing('Zed', 12, 25), owing('Alpha', 13, 25))).toEqual([
        'Zed',
        'Alpha',
        'b-later',
      ])
    })

    it('orders a colour by its coloured date, not a nearer uncoloured one', () => {
      // Paid but 50% used: the due date on the 12th is uncoloured (nothing owed), the closing date on the 16th yellow.
      const paidHighUse = card({ id: 'Paid', name: 'Paid', currentBalance: -500, paymentDueDay: 12, closingDay: 16 })
      const closesOn15 = owing('Owing', 25, 15) // yellow, 4 days
      expect(cardUrgency(paidHighUse)).toEqual({ level: 'warning', days: 5 })
      expect(order(paidHighUse, closesOn15)).toEqual(['Owing', 'Paid'])
    })

    it('puts archived cards after active ones, even red ones, in the same order among themselves', () => {
      const archivedRed = { ...owing('ArchivedRed', 12, 25), archived: true }
      const archivedQuiet = { ...quiet('ArchivedQuiet', 26), archived: true }
      expect(order(archivedQuiet, archivedRed, quiet('Quiet', 28), owing('Yellow', 16, 25))).toEqual([
        'Yellow',
        'Quiet',
        'ArchivedRed',
        'ArchivedQuiet',
      ])
    })

    it('returns a new array and leaves the input as it was', () => {
      const input = [quiet('Quiet', 13), owing('Red', 12, 25)]
      expect(sortByNeedsAttention(input)).not.toBe(input)
      expect(input.map((a) => a.name)).toEqual(['Quiet', 'Red'])
    })

    it('keeps the nearest-date order for uncoloured cards, no date last, ties by name', () => {
      const noDates = { ...quiet('NoDates', 26), paymentDueDay: undefined, closingDay: undefined }
      expect(order(noDates, owing('Late', 25, 28), quiet('b-quiet', 13), quiet('A-quiet', 13))).toEqual([
        'A-quiet',
        'b-quiet',
        'Late',
        'NoDates',
      ])
    })
  })
})

describe('formatDayHeader (#19)', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(2026, 11, 15, 12))
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  const dayOptions: Intl.DateTimeFormatOptions = { weekday: 'short', month: 'short', day: 'numeric' }

  it('shows weekday and date without the year in the current year, parsed as a local date', () => {
    // A UTC parse would give Sunday the 13th west of UTC.
    expect(formatDayHeader('2026-12-14')).toBe(new Date(2026, 11, 14).toLocaleDateString(undefined, dayOptions))
    expect(formatDayHeader('2026-12-14')).not.toContain('2026')
  })

  it('adds the year for another year', () => {
    expect(formatDayHeader('2025-11-28')).toBe(
      new Date(2025, 10, 28).toLocaleDateString(undefined, { ...dayOptions, year: 'numeric' }),
    )
    expect(formatDayHeader('2025-11-28')).toContain('2025')
  })

  it('returns the text unchanged when it is not a date', () => {
    expect(formatDayHeader('n/a')).toBe('n/a')
  })
})

describe('formatUtilizationLines (ZEN-079)', () => {
  it('colors each currency line by its utilization', () => {
    const lines = formatUtilizationLines(
      new Map([
        ['USD', 0.25],
        ['EUR', 0.1],
        ['CAD', 0.125],
      ]),
    )
    expect(lines).toEqual([
      { text: '12.5% (CAD)', cls: 'text-warning fw-semibold' },
      { text: '10% (EUR)', cls: '' },
      { text: '25% (USD)', cls: 'text-danger fw-semibold' },
    ])
  })
})

describe('loans (#22)', () => {
  function loan(overrides: Partial<AccountResponse> = {}): AccountResponse {
    return {
      id: 'loan-1',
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

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(2026, 11, 14, 12))
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('labels the type', () => {
    expect(typeLabel('LOAN')).toBe('Loan')
  })

  it('remaining is the negated balance, never below 0, and only for loans', () => {
    expect(loanRemaining(loan())).toBe(3929.93)
    expect(loanRemaining(loan({ currentBalance: 0.004 }))).toBe(0)
    expect(loanRemaining(card())).toBeUndefined()
  })

  it('paid % is the posted principal over the amount, kept within 0–100', () => {
    expect(formatPercent(loanPaidPercent(loan()))).toBe('87.78%')
    expect(loanPaidPercent(loan({ loanPrincipalPaid: null }))).toBe(0)
    expect(loanPaidPercent(loan({ loanAmount: null }))).toBeUndefined()
    expect(loanPaidPercent(card())).toBeUndefined()
  })

  it('formats a missing percentage as —', () => {
    expect(formatPercent(undefined)).toBe('—')
    expect(formatPercent(Number.NaN)).toBe('—')
  })

  it("leaves loans out of the cards' due date helpers", () => {
    expect(dueCell(loan())).toBe('—')
    expect(paymentDueUrgencyClass(loan())).toBe('')
  })

  it("without a payment this period, the next payment is this month's due date, coloured when near", () => {
    const next = loanNextPayment(loan(), null)
    expect(loanNextPaymentCell(next)).toBe('December 16')
    expect(loanNextPaymentCell(next, true)).toBe('12/16')
    expect(loanNextPaymentDaysLeft(next)).toBe('In 2 days')
    expect(loanNextPaymentUrgencyClass(next)).toBe('text-danger fw-semibold')
  })

  it("once this period's payment is in (after the previous due date), shows next month's, not coloured", () => {
    for (const paid of ['2026-12-13', '2026-11-17']) {
      const next = loanNextPayment(loan(), paid)
      expect(loanNextPaymentCell(next)).toBe('January 16')
      expect(next?.days).toBe(33)
      expect(loanNextPaymentUrgencyClass(next)).toBe('')
    }
  })

  it('counts a payment on the previous due date for that installment, not the next one', () => {
    expect(loanNextPaymentCell(loanNextPayment(loan(), '2026-11-16'))).toBe('December 16')
  })

  it("on the due date itself, that day's payment moves it to next month", () => {
    vi.setSystemTime(new Date(2026, 11, 16, 12))
    expect(loanNextPaymentDaysLeft(loanNextPayment(loan(), null))).toBe('Today')
    expect(loanNextPaymentCell(loanNextPayment(loan(), '2026-12-16'))).toBe('January 16')
  })

  it('clamps a due day past the month end, also when moving to the next month', () => {
    vi.setSystemTime(new Date(2027, 0, 20, 12))
    const due31 = loan({ paymentDueDay: 31 })
    expect(loanNextPaymentCell(loanNextPayment(due31, null))).toBe('January 31')
    expect(loanNextPaymentCell(loanNextPayment(due31, '2027-01-02'))).toBe('February 28')
    // Previous due date of Feb 28 is Jan 31.
    vi.setSystemTime(new Date(2027, 1, 10, 12))
    expect(loanNextPaymentCell(loanNextPayment(due31, '2027-01-31'))).toBe('February 28')
  })

  it('has no next payment without a due day, once paid off, or for other types', () => {
    expect(loanNextPayment(loan({ paymentDueDay: undefined }))).toBeNull()
    expect(loanNextPayment(loan({ currentBalance: 0 }))).toBeNull()
    expect(loanNextPayment(card())).toBeNull()
    expect(loanNextPaymentCell(null)).toBe('—')
    expect(loanNextPaymentDaysLeft(null)).toBeUndefined()
  })
})

describe('upcoming date helpers', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(2026, 11, 16, 12))
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it.each([
    ['2026-12-16', 'Today', 'text-danger fw-semibold'],
    ['2026-12-17', 'In 1 day', 'text-danger fw-semibold'],
    ['2026-12-22', 'In 6 days', 'text-warning fw-semibold'],
    ['2026-12-23', 'In 7 days', ''],
    ['2026-12-15', 'Overdue by 1 day', 'text-danger fw-semibold'],
    ['2026-11-16', 'Overdue by 30 days', 'text-danger fw-semibold'],
  ])('%s → "%s", "%s"', (iso, label, cls) => {
    const next = upcomingFromIso(iso)
    expect(upcomingDaysLeft(next)).toBe(label)
    expect(upcomingUrgencyClass(next)).toBe(cls)
  })

  it('returns nothing for a malformed date', () => {
    expect(upcomingFromIso('soon')).toBeNull()
    expect(upcomingDaysLeft(null)).toBeUndefined()
    expect(upcomingUrgencyClass(null)).toBe('')
  })
})

describe('card payment date from an overdue statement (#43)', () => {
  // Today is Dec 21; the card is due on the 20th, so the next due day is January 20.
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(2026, 11, 21, 12))
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  const visa = (lastStatement: StatementResponse | null, overrides: Partial<AccountResponse> = {}) =>
    card({ id: 'visa', name: 'Visa', paymentDueDay: 20, closingDay: 25, lastStatement, ...overrides })
  const owedDec20 = paidStatement({ dueDate: '2026-12-20', paid: 50, remaining: 250, status: 'OVERDUE' })

  it("dates an unpaid statement by its own due date, in red, even once it's past", () => {
    const a = visa(owedDec20)
    expect(cardNextPayment(a)).toEqual({ date: new Date(2026, 11, 20), days: -1 })
    expect(dueCell(a)).toBe('December 20')
    expect(dueCell(a, true)).toBe('12/20')
    expect(dueDaysLeft(a)).toBe('Overdue by 1 day')
    expect(daysUntilPaymentDue(a)).toBe(-1)
    expect(paymentDueUrgencyClass(a)).toBe('text-danger fw-semibold')
    expect(remainingUrgencyClass(a)).toBe('text-danger fw-semibold')
    expect(cardUrgency(a)).toEqual({ level: 'danger', days: -1 })
  })

  it('falls back to the next due day once the statement is paid', () => {
    const a = visa(paidStatement({ dueDate: '2026-12-20' }))
    expect(dueCell(a)).toBe('January 20')
    expect(dueDaysLeft(a)).toBe('In 30 days')
    expect(daysUntilPaymentDue(a)).toBe(30)
    expect(paymentDueUrgencyClass(a)).toBe('')
  })

  it('falls back to the next due day without a statement', () => {
    expect(dueCell(visa(null))).toBe('January 20')
  })

  it("uses an unpaid statement's due date even when it isn't the card's due day", () => {
    const a = visa(paidStatement({ dueDate: '2026-12-23', paid: 0, remaining: 300, status: 'DUE' }))
    expect(dueCell(a)).toBe('December 23')
    expect(dueDaysLeft(a)).toBe('In 2 days')
    expect(paymentDueUrgencyClass(a)).toBe('text-danger fw-semibold')
  })

  it('dates an unpaid statement by its due date when the card has no due day', () => {
    expect(dueCell(visa(owedDec20, { paymentDueDay: undefined }))).toBe('December 20')
  })

  it('has no payment date for other types', () => {
    const a = visa(owedDec20, { type: 'CHECKING' })
    expect(cardNextPayment(a)).toBeNull()
    expect(dueCell(a)).toBe('—')
    expect(dueDaysLeft(a)).toBeUndefined()
    expect(paymentDueUrgencyClass(a)).toBe('')
  })

  it('puts an overdue card first in the default order, before one due sooner', () => {
    const dueTomorrow = card({
      id: 'amex',
      name: 'AmEx',
      paymentDueDay: 22,
      closingDay: 28,
      lastStatement: paidStatement({ dueDate: '2026-12-22', paid: 0, remaining: 300, status: 'DUE' }),
    })
    expect(sortByNeedsAttention([dueTomorrow, visa(owedDec20)]).map((a) => a.name)).toEqual(['Visa', 'AmEx'])
  })
})
