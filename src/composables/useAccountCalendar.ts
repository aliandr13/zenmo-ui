import type { AccountResponse, BillResponse } from '@/types/api'
import {
  cardNextPayment,
  dateUrgencyLevel,
  dayOfMonthIn,
  daysFromToday,
  formatMoney,
  hasStatementBalanceOwed,
  isClosingDateQuiet,
  loanNextPayment,
  moreUrgent,
  statementRemaining,
  upcomingDateCell,
  upcomingFromIso,
  upcomingUrgencyLevel,
  type DateUrgency,
} from '@/composables/useAccountTableFormatters'

/**
 * One date on the calendar: a card's payment due or statement closing day, a loan's payment due day (#22) or a bill's
 * next due date (#41).
 */
export interface CalendarEvent {
  /** The account's id, or the bill's for `kind: 'bill'`. */
  id: string
  /** Account or bill name: the sort key of a day's events. */
  name: string
  kind: 'due' | 'closing' | 'bill'
  /** Red/yellow exactly as in the account and bill tables; null for a plain (not urgent, or past) date. */
  urgency: DateUrgency | null
  /**
   * Tooltip / list text, e.g. "Chase — payment due · $1,234.56", "Amex — closing", "Car loan — loan payment" or
   * "Rent — bill · $1,200.00".
   */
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
 * urgent, except an overdue bill's (see {@link billEvents}) and an overdue statement's. A card's remaining statement
 * balance is shown on its payment date (`cardNextPayment`: the statement's own due date while something is owed, #43)
 * only; the card's other due days are plain.
 * Bills are added on their next due date (an overdue one also on the coming one) when it falls in the month.
 */
function eventsByDay(
  accounts: AccountResponse[],
  year: number,
  month: number,
  loanLastPaymentDates?: ReadonlyMap<string, string | null>,
  bills?: readonly BillResponse[],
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
    // The remaining statement balance is what is owed on the payment date the table shows (the statement's due date,
    // even when past); on other months' due days it would read as that month's bill, so those show no amount and no
    // urgency. An overdue statement from last month isn't flagged again on this month's due day: that one belongs to
    // the next statement, not closed yet.
    const next = cardNextPayment(a)
    const owed = next && hasStatementBalanceOwed(a) ? next : null
    if (a.paymentDueDay != null) {
      const day = dayOfMonthIn(year, month, a.paymentDueDay)
      if (owed?.date.getTime() !== new Date(year, month, day).getTime()) {
        add(day, { id: a.id, name: a.name, kind: 'due', urgency: null, label: `${a.name} — payment due` })
      }
    }
    if (owed && owed.date.getFullYear() === year && owed.date.getMonth() === month) {
      add(owed.date.getDate(), {
        id: a.id,
        name: a.name,
        kind: 'due',
        urgency: upcomingUrgencyLevel(owed),
        label: `${a.name} — payment due · ${formatMoney(statementRemaining(a), a.currency)}`,
      })
    }
    if (a.closingDay != null) {
      const day = dayOfMonthIn(year, month, a.closingDay)
      add(day, {
        id: a.id,
        name: a.name,
        kind: 'closing',
        urgency: isClosingDateQuiet(a) ? null : dateUrgencyLevel(daysFromToday(new Date(year, month, day))),
        label: `${a.name} — closing`,
      })
    }
  }

  for (const b of bills ?? []) {
    for (const { day, event } of billEvents(b, year, month)) add(day, event)
  }

  for (const list of byDay.values()) {
    list.sort((x, y) => x.name.localeCompare(y.name, undefined, { sensitivity: 'base' }))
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
      id: a.id,
      name: a.name,
      kind: 'due',
      urgency: isNext ? dateUrgencyLevel(days) : null,
      label: `${a.name} — loan payment${amount}${paid}`,
    },
  }
}

/**
 * A bill's dates in the given month; colours as in the Bills table, the label carries the expected amount:
 * - `DUE`: the server's `nextDueDate` (read as a local date), red/yellow as it nears, red once past;
 * - `PAID`: `nextDueDate` (next month's), plain;
 * - `OVERDUE`: `nextDueDate` is the missed due date, before today and often in last month, so the current cycle's due
 *   date (`dueDay` in the month after it, clamped) is shown too: both red, the missed one "overdue", the coming one
 *   "overdue since <missed date>". One of the two always falls in the current month.
 */
function billEvents(b: BillResponse, year: number, month: number): { day: number; event: CalendarEvent }[] {
  const next = upcomingFromIso(b.nextDueDate)
  if (!next) return []
  const amount = formatMoney(b.expectedAmount, b.currency)
  const dates: { date: Date; urgency: DateUrgency | null; suffix: string }[] = []
  if (b.status === 'OVERDUE') {
    dates.push({ date: next.date, urgency: 'danger', suffix: ' · overdue' })
    const y = next.date.getFullYear()
    const m = next.date.getMonth() + 1
    const current = new Date(y, m, dayOfMonthIn(y, m, b.dueDay))
    dates.push({ date: current, urgency: 'danger', suffix: ` · overdue since ${upcomingDateCell(next)}` })
  } else {
    // A DUE date only goes past while the page stays open over midnight (the bills aren't reloaded): red, like the
    // Bills table, not plain.
    let urgency: DateUrgency | null = null
    if (b.status === 'DUE') urgency = upcomingUrgencyLevel(next)
    dates.push({ date: next.date, urgency, suffix: '' })
  }
  return dates
    .filter(({ date }) => date.getFullYear() === year && date.getMonth() === month)
    .map(({ date, urgency, suffix }) => ({
      day: date.getDate(),
      event: { id: b.id, name: b.name, kind: 'bill', urgency, label: `${b.name} — bill · ${amount}${suffix}` },
    }))
}

/**
 * Weeks (Monday first) of the given month for the calendar card, each a row of 7 days, padded with the days of the
 * neighbouring months. `month` is 0-based. `loanLastPaymentDates`: each loan's newest payment date (see
 * `loanNextPayment`). `bills`: the user's bills (#41), see {@link billEvents}.
 */
export function buildCalendarMonth(
  accounts: AccountResponse[],
  year: number,
  month: number,
  loanLastPaymentDates?: ReadonlyMap<string, string | null>,
  bills?: readonly BillResponse[],
): CalendarDay[][] {
  const events = eventsByDay(accounts, year, month, loanLastPaymentDates, bills)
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
