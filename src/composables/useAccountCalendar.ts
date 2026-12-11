import type { AccountResponse } from '@/types/api'
import {
  dateUrgencyLevel,
  dayOfMonthIn,
  daysFromToday,
  daysUntilPaymentDue,
  formatMoney,
  hasStatementBalanceOwed,
  isClosingDateQuiet,
  statementRemaining,
  type DateUrgency,
} from '@/composables/useAccountTableFormatters'

/** One credit-card date on the calendar: a payment due day or a statement closing day of an account. */
export interface CalendarEvent {
  accountId: string
  accountName: string
  kind: 'due' | 'closing'
  /** Red/yellow exactly as in the account tables; null for a plain (not urgent, or past) date. */
  urgency: DateUrgency | null
  /** Tooltip / list text, e.g. "Chase — payment due · $1,234.56" or "Amex — closing". */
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

function moreUrgent(a: DateUrgency | null, b: DateUrgency | null): DateUrgency | null {
  if (a === 'danger' || b === 'danger') return 'danger'
  return a ?? b
}

/**
 * Payment due and closing days of credit accounts that fall on each day of the given month. Monthly days are
 * clamped to short months (31 → Feb 28). Urgency follows the account tables: a due date counts only with a
 * statement balance left to pay, a closing date only when it is not quiet (`isClosingDateQuiet`); past dates are never
 * urgent. The remaining amount is shown on the next due date only.
 */
function eventsByDay(accounts: AccountResponse[], year: number, month: number): Map<number, CalendarEvent[]> {
  const byDay = new Map<number, CalendarEvent[]>()
  const add = (day: number, event: CalendarEvent) => {
    const list = byDay.get(day)
    if (list) list.push(event)
    else byDay.set(day, [event])
  }

  for (const a of accounts) {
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
 * Weeks (Monday first) of the given month for the calendar card, each a row of 7 days, padded with the days of the
 * neighbouring months. `month` is 0-based.
 */
export function buildCalendarMonth(accounts: AccountResponse[], year: number, month: number): CalendarDay[][] {
  const events = eventsByDay(accounts, year, month)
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
