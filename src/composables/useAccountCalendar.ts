import type { AccountResponse } from '@/types/api'
import {
  dateUrgencyLevel,
  dayOfMonthIn,
  daysFromToday,
  daysUntilPaymentDue,
  formatMoney,
  hasStatementBalanceOwed,
  isClosingDateQuiet,
  loanNextPayment,
  moreUrgent,
  statementRemaining,
  type DateUrgency,
} from '@/composables/useAccountTableFormatters'

/** One date on the calendar: a card's payment due or statement closing day, or a loan's payment due day (#22). */
export interface CalendarEvent {
  accountId: string
  accountName: string
  kind: 'due' | 'closing'
  /** Red/yellow exactly as in the account tables; null for a plain (not urgent, or past) date. */
  urgency: DateUrgency | null
  /** Tooltip / list text, e.g. "Chase — payment due · $1,234.56", "Amex — closing" or "Car loan — loan payment". */
  label: string
}

/** One cell of the month grid. */
export interface CalendarDay {
  date: Date
  /** Day of month, 1–31. */
  day: number
  /** False for the leading/trailing days of the neighbouring months that fill the first and last week. */
  inMonth: boolean
  isToday: boolean
  isPast: boolean
  /** Events on this day; empty for days outside the month. */
  events: CalendarEvent[]
  /** Most urgent level of the day's events ('danger' beats 'warning'); null if none is urgent. */
  urgency: DateUrgency | null
}

/** Weekday names for the header, Monday first (short form from the browser locale, e.g. "Mon"). */
export function weekdayLabels(): string[] {
  const fmt = new Intl.DateTimeFormat(undefined, { weekday: 'short' })
  // 2024-01-01 was a Monday.
  return Array.from({ length: 7 }, (_, i) => fmt.format(new Date(2024, 0, 1 + i)))
}

/** Month title, e.g. "December 2026". `month` is 0-based. */
export function monthTitle(year: number, month: number): string {
  return new Intl.DateTimeFormat(undefined, { month: 'long', year: 'numeric' }).format(new Date(year, month, 1))
}

/**
 * Payment due and closing days of credit accounts that fall on each day of the given month. Monthly days are
 * clamped to short months (31 → Feb 28). Urgency follows the account tables: a due date counts only with a
 * statement balance left to pay, a closing date only when it is not quiet (`isClosingDateQuiet`); past dates are never
 * urgent. The remaining amount is shown on the next due date only.
 */
function eventsByDay(
  accounts: AccountResponse[],
  year: number,
  month: number,
  loanLastPaymentDates?: ReadonlyMap<string, string | null>,
): Map<number, CalendarEvent[]> {
  const byDay = new Map<number, CalendarEvent[]>()
  const add = (day: number, event: CalendarEvent) => {
    const list = byDay.get(day)
    if (list) list.push(event)
    else byDay.set(day, [event])
  }

  for (const a of accounts) {
    if (a.type === 'LOAN') {
      const event = loanEvent(a, year, month, loanLastPaymentDates?.get(a.id))
      if (event) add(event.day, event.event)
      continue
    }
    if (a.type !== 'CREDIT') continue
    if (a.paymentDueDay != null) {
      const day = dayOfMonthIn(year, month, a.paymentDueDay)
      const days = daysFromToday(new Date(year, month, day))
      // The remaining statement balance is what is owed on the *next* due date only (the one the table shows); on
      // past or later months' due dates it would read as that month's bill, so those show no amount and no urgency.
      const nextDueOwed = days === daysUntilPaymentDue(a) && hasStatementBalanceOwed(a)
      const amount = nextDueOwed ? ` · ${formatMoney(statementRemaining(a), a.currency)}` : ''
      add(day, {
        accountId: a.id,
        accountName: a.name,
        kind: 'due',
        urgency: nextDueOwed ? dateUrgencyLevel(days) : null,
        label: `${a.name} — payment due${amount}`,
      })
    }
    if (a.closingDay != null) {
      const day = dayOfMonthIn(year, month, a.closingDay)
      add(day, {
        accountId: a.id,
        accountName: a.name,
        kind: 'closing',
        urgency: isClosingDateQuiet(a) ? null : dateUrgencyLevel(daysFromToday(new Date(year, month, day))),
        label: `${a.name} — closing`,
      })
    }
  }

  for (const list of byDay.values()) {
    list.sort((x, y) => x.accountName.localeCompare(y.accountName, undefined, { sensitivity: 'base' }))
  }
  return byDay
}

/**
 * A loan's payment due day in the given month, like the Loans table (`loanNextPayment`): the next payment has the
 * monthly payment amount and the urgency colours; a coming due date already covered by a payment says "paid"; other
 * dates are plain. None before the loan's start date, without a due day, or once the loan is paid off.
 */
function loanEvent(
  a: AccountResponse,
  year: number,
  month: number,
  lastPaymentDate: string | null | undefined,
): { day: number; event: CalendarEvent } | null {
  const next = loanNextPayment(a, lastPaymentDate)
  if (!next || a.paymentDueDay == null) return null
  const day = dayOfMonthIn(year, month, a.paymentDueDay)
  const date = new Date(year, month, day)
  if (a.loanStartDate) {
    const [y, m, d] = a.loanStartDate.split('-').map(Number)
    if (date < new Date(y!, m! - 1, d!)) return null
  }
  const days = daysFromToday(date)
  const isNext = days === next.days
  const amount = isNext && a.monthlyPayment ? ` · ${formatMoney(a.monthlyPayment, a.currency)}` : ''
  const paid = days >= 0 && days < next.days ? ' · paid' : ''
  return {
    day,
    event: {
      accountId: a.id,
      accountName: a.name,
      kind: 'due',
      urgency: isNext ? dateUrgencyLevel(days) : null,
      label: `${a.name} — loan payment${amount}${paid}`,
    },
  }
}

/**
 * Weeks (Monday first) of the given month for the calendar card, each a row of 7 days, padded with the days of the
 * neighbouring months. `month` is 0-based. `loanLastPaymentDates`: each loan's newest payment date (see
 * `loanNextPayment`).
 */
export function buildCalendarMonth(
  accounts: AccountResponse[],
  year: number,
  month: number,
  loanLastPaymentDates?: ReadonlyMap<string, string | null>,
): CalendarDay[][] {
  const events = eventsByDay(accounts, year, month, loanLastPaymentDates)
  // getDay(): 0 = Sunday … 6 = Saturday → offset from Monday 0 … 6.
  const leading = (new Date(year, month, 1).getDay() + 6) % 7
  const lastDay = new Date(year, month + 1, 0).getDate()
  const cellCount = Math.ceil((leading + lastDay) / 7) * 7

  const weeks: CalendarDay[][] = []
  for (let i = 0; i < cellCount; i++) {
    const date = new Date(year, month, 1 - leading + i)
    const inMonth = date.getMonth() === month
    const offset = daysFromToday(date)
    const dayEvents = inMonth ? (events.get(date.getDate()) ?? []) : []
    const cell: CalendarDay = {
      date,
      day: date.getDate(),
      inMonth,
      isToday: offset === 0,
      isPast: offset < 0,
      events: dayEvents,
      urgency: dayEvents.reduce<DateUrgency | null>((acc, e) => moreUrgent(acc, e.urgency), null),
    }
    if (i % 7 === 0) weeks.push([])
    weeks[weeks.length - 1]!.push(cell)
  }
  return weeks
}
