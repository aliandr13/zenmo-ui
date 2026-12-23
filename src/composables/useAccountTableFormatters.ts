import type { AccountResponse, AccountType, StatementStatus } from '@/types/api'

export function typeLabel(t: AccountType): string {
  switch (t) {
    case 'CHECKING':
      return 'Checking'
    case 'CASH':
      return 'Cash'
    case 'SAVINGS':
      return 'Savings'
    case 'CREDIT':
      return 'Credit'
    case 'LOAN':
      return 'Loan'
    default:
      return t
  }
}

export function formatMoney(value: number | undefined, currency: string): string {
  if (value == null || Number.isNaN(value)) return '—'
  try {
    return new Intl.NumberFormat(undefined, { style: 'currency', currency }).format(value)
  } catch {
    return `${value} ${currency}`
  }
}

/**
 * Balance without its sign; the sign is shown by color instead (see `balanceClass`).
 * Credit balances are stored negative (owed), so they display as a red positive amount.
 */
export function formatBalanceAbs(value: number | undefined, currency: string): string {
  if (value == null || Number.isNaN(value)) return formatMoney(value, currency)
  return formatMoney(Math.abs(value), currency)
}

/** Decimals of the currency's minor unit (2 for USD, 0 for JPY); 2 when the code is unknown or incomplete. */
export function currencyFractionDigits(currency: string): number {
  try {
    return (
      new Intl.NumberFormat(undefined, { style: 'currency', currency }).resolvedOptions().maximumFractionDigits ?? 2
    )
  } catch {
    return 2
  }
}

/**
 * Sign of an amount as displayed: rounded to the currency's minor unit first, so floating-point noise from summing
 * (e.g. -5.5e-17 for a total that nets to zero) counts as 0, not negative. Returns -1, 0 or 1 (0 for missing/NaN).
 */
export function displayedSign(value: number | undefined, currency: string): -1 | 0 | 1 {
  if (value == null || Number.isNaN(value)) return 0
  const factor = 10 ** currencyFractionDigits(currency)
  const rounded = Math.round(value * factor) / factor
  return rounded < 0 ? -1 : rounded > 0 ? 1 : 0
}

/** Bootstrap text class for a signed balance: red if negative, green if positive, none for zero/missing. */
export function balanceClass(value: number | undefined, currency: string): string {
  const sign = displayedSign(value, currency)
  if (sign === 0) return ''
  return sign < 0 ? 'text-danger' : 'text-success'
}

/**
 * What is left to pay on a credit card's latest statement (ZEN-063); undefined when it isn't a credit card or has no
 * statement yet.
 */
export function statementRemaining(a: AccountResponse): number | undefined {
  if (a.type !== 'CREDIT' || !a.lastStatement) return undefined
  return Number(a.lastStatement.remaining)
}

/**
 * Remaining amount of a credit card's latest statement in its currency ($0.00 once paid); "—" without a statement
 * (ZEN-078).
 */
export function remainingCell(a: AccountResponse): string {
  return formatMoney(statementRemaining(a), a.currency)
}

/**
 * What is left to pay on a loan (#21): its balance is negative while owed, so this is `-currentBalance` (0 once paid
 * off, also after rounding noise); undefined for other types.
 */
export function loanRemaining(a: AccountResponse): number | undefined {
  if (a.type !== 'LOAN' || a.currentBalance == null) return undefined
  const owed = -Number(a.currentBalance)
  return owed > 0 ? owed : 0
}

/** Share of a loan's amount paid off (POSTED principal), 0–100; undefined for other types or without an amount. */
export function loanPaidPercent(a: AccountResponse): number | undefined {
  if (a.type !== 'LOAN' || !a.loanAmount) return undefined
  const pct = (Number(a.loanPrincipalPaid ?? 0) / Number(a.loanAmount)) * 100
  return Math.min(100, Math.max(0, pct))
}

/** A percentage with up to two decimals ("87.78%"), "—" when missing. */
export function formatPercent(value: number | undefined | null): string {
  if (value == null || Number.isNaN(value)) return '—'
  return `${new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 }).format(value)}%`
}

/**
 * A `YYYY-MM-DD` date from the API as "Nov 28" (with the year when it isn't this year, "Nov 28, 2025"). Parsed as a
 * local date: `new Date('2026-11-28')` would be UTC midnight, the day before in time zones west of UTC.
 */
export function formatIsoDate(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number)
  if (!y || !m || !d) return iso
  const date = new Date(y, m - 1, d)
  const sameYear = y === new Date().getFullYear()
  return new Intl.DateTimeFormat(undefined, {
    month: 'short',
    day: 'numeric',
    ...(sameYear ? {} : { year: 'numeric' }),
  }).format(date)
}

/**
 * Day header of the transaction list (#19), e.g. "Mon, Dec 14"; the year is added when it isn't this year
 * ("Fri, Nov 28, 2025"). Parsed as a local date, like {@link formatIsoDate}.
 */
export function formatDayHeader(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number)
  if (!y || !m || !d) return iso
  const date = new Date(y, m - 1, d)
  const sameYear = y === new Date().getFullYear()
  return new Intl.DateTimeFormat(undefined, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    ...(sameYear ? {} : { year: 'numeric' }),
  }).format(date)
}

const STATEMENT_STATUS_LABELS: Record<StatementStatus, string> = {
  PAID: 'Paid',
  PARTIAL: 'Partially paid',
  DUE: 'Due',
  OVERDUE: 'Overdue',
}

export function statementStatusLabel(status: StatementStatus): string {
  return STATEMENT_STATUS_LABELS[status] ?? status
}

/** Bootstrap badge colour of a statement status. */
export function statementStatusVariant(status: StatementStatus): 'success' | 'info' | 'secondary' | 'danger' {
  switch (status) {
    case 'PAID':
      return 'success'
    case 'PARTIAL':
      return 'info'
    case 'OVERDUE':
      return 'danger'
    default:
      return 'secondary'
  }
}

/**
 * Tooltip of a Remaining cell: the statement it comes from, e.g. "Statement $450.00 · closed Nov 28 · due Dec 22 ·
 * paid $100.00". Mentions a missing newer statement. Undefined when there is nothing to say.
 */
export function statementHint(a: AccountResponse): string | undefined {
  if (a.type !== 'CREDIT') return undefined
  const parts: string[] = []
  const s = a.lastStatement
  if (s) {
    parts.push(`Statement ${formatMoney(s.balance, a.currency)}`)
    parts.push(`closed ${formatIsoDate(s.closingDate)}`)
    parts.push(`due ${formatIsoDate(s.dueDate)}`)
    if (displayedSign(s.paid, a.currency) > 0) parts.push(`paid ${formatMoney(s.paid, a.currency)}`)
  }
  const text = parts.join(' · ')
  if (!a.statementMissing) return text || undefined
  const missing = 'The latest statement is not entered yet'
  return text ? `${text}. ${missing}` : missing
}

export function limitCell(a: AccountResponse): string {
  if (a.type !== 'CREDIT' || a.creditLimit == null) return '—'
  return formatMoney(a.creditLimit, a.currency)
}

/**
 * Utilization as a fraction (0.25 = 25%) of a credit limit; null when there is no usable limit (missing, 0 or
 * negative). A card in credit (overpaid) counts as 0 owed, so it shows 0%, never a negative value. Not capped: a card
 * over its limit shows more than 100%.
 */
export function utilizationValue(currentBalance: number | undefined, creditLimit: number | undefined): number | null {
  const limit = Number(creditLimit)
  if (!Number.isFinite(limit) || limit <= 0) return null
  return owedOn(currentBalance) / limit
}

/** Amount owed on a credit card: its balance is negative when money is owed (-200 = 200 owed); overpaid = 0. */
function owedOn(currentBalance: number | undefined): number {
  return Math.max(0, -(Number(currentBalance) || 0))
}

/** Utilization of one credit account, from its current balance; null if it has no limit. */
export function creditUtilization(a: AccountResponse): number | null {
  if (a.type !== 'CREDIT') return null
  return utilizationValue(a.currentBalance, a.creditLimit)
}

/**
 * Total utilization per currency (#7), as fractions: what the cards owe ÷ their limits, counting only CREDIT accounts
 * with a usable limit (see `utilizationValue`); a card without one has no utilization and is left out. Shared by the
 * Dashboard tile and the Accounts credit table Total, so both show the same value.
 */
export function creditUtilizationByCurrency(accounts: AccountResponse[]): Map<string, number> {
  const agg = new Map<string, { owed: number; limit: number }>()
  for (const a of accounts) {
    if (creditUtilization(a) == null) continue
    const row = agg.get(a.currency) ?? { owed: 0, limit: 0 }
    row.owed += owedOn(a.currentBalance)
    row.limit += Number(a.creditLimit)
    agg.set(a.currency, row)
  }
  return new Map([...agg].map(([currency, { owed, limit }]) => [currency, owed / limit]))
}

export function utilizationCell(value: number | null): string {
  if (value == null || Number.isNaN(value)) return '—'
  return new Intl.NumberFormat(undefined, {
    style: 'percent',
    maximumFractionDigits: 1,
  }).format(value)
}

/** One utilization line (Dashboard tile, Accounts table Total with several currencies), e.g. "12.5% (USD)", with its color class (ZEN-079). */
export interface UtilizationLine {
  text: string
  cls: string
}

/**
 * Utilization lines (fractions from `creditUtilizationByCurrency`) sorted by currency code, formatted by
 * `utilizationCell` and colored by `utilizationClass` (yellow above 10%, red above 20%), like the table rows.
 */
export function formatUtilizationLines(util: Map<string, number>): UtilizationLine[] {
  return [...util.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([currency, value]) => ({ text: `${utilizationCell(value)} (${currency})`, cls: utilizationClass(value) }))
}

/**
 * Urgency of a credit utilization (fraction, 0.25 = 25%): 'danger' (red) above 20%, 'warning' (yellow) above 10%, null
 * otherwise or when unknown (ZEN-079). Single source of the thresholds. Compared as displayed (rounded to 0.1%, like
 * `utilizationCell`), so a value shown as "10%" is never yellow.
 */
export function utilizationLevel(value: number | null | undefined): DateUrgency | null {
  if (value == null || !Number.isFinite(value)) return null
  const permille = Math.round(value * 1000)
  if (permille > 200) return 'danger'
  if (permille > 100) return 'warning'
  return null
}

/** Bootstrap text classes for a utilization: red above 20%, yellow above 10%, none otherwise. */
export function utilizationClass(value: number | null | undefined): string {
  const level = utilizationLevel(value)
  return level ? `text-${level} fw-semibold` : ''
}

/** Credit still available: limit minus what is owed (balance is negative when owed); null if not credit/no limit. */
export function availableCredit(a: AccountResponse): number | null {
  if (a.type !== 'CREDIT' || a.creditLimit == null) return null
  return a.creditLimit + (Number(a.currentBalance) || 0)
}

function calendarDaysBetweenUtc(y1: number, m1: number, d1: number, y2: number, m2: number, d2: number): number {
  const ms = Date.UTC(y2, m2, d2) - Date.UTC(y1, m1, d1)
  return Math.round(ms / 86400000)
}

/** Number of days in a month (`month` is 0-based, like `Date.getMonth()`). */
export function daysInMonth(year: number, month: number): number {
  return new Date(year, month + 1, 0).getDate()
}

/**
 * Day of month on which a monthly `dayOfMonth` (1–31) falls in the given month: the same day, or the month's last
 * day when the month is shorter (31 → Feb 28/29, 31 → Apr 30).
 */
export function dayOfMonthIn(year: number, month: number, dayOfMonth: number): number {
  return Math.min(dayOfMonth, daysInMonth(year, month))
}

/** Calendar days from today (local date) to the given local date; negative for past dates. */
export function daysFromToday(date: Date): number {
  const now = new Date()
  return calendarDaysBetweenUtc(
    now.getFullYear(),
    now.getMonth(),
    now.getDate(),
    date.getFullYear(),
    date.getMonth(),
    date.getDate(),
  )
}

/**
 * Next calendar occurrence of `dayOfMonth` (1–31): this month if it has not passed yet, else next month. Clamped to
 * the month's last day when the month is shorter, so day 31 is Feb 28 rather than rolling over into March.
 */
function nextDayOfMonthInfo(dayOfMonth: number): {
  date: Date
  days: number
  dateStr: string
  monthNum: number
  dayNum: number
} {
  const now = new Date()
  const todayY = now.getFullYear()
  const todayM = now.getMonth()
  const todayD = now.getDate()

  let targetY = todayY
  let targetM = todayM
  if (todayD > dayOfMonthIn(todayY, todayM, dayOfMonth)) {
    targetM += 1
    if (targetM > 11) {
      targetM = 0
      targetY += 1
    }
  }

  const targetDate = new Date(targetY, targetM, dayOfMonthIn(targetY, targetM, dayOfMonth))
  const dateStr = new Intl.DateTimeFormat(undefined, {
    month: 'long',
    day: 'numeric',
  }).format(targetDate)

  const ty = targetDate.getFullYear()
  const tm = targetDate.getMonth()
  const td = targetDate.getDate()
  const days = calendarDaysBetweenUtc(todayY, todayM, todayD, ty, tm, td)
  const monthNum = tm + 1

  return { date: targetDate, days, dateStr, monthNum, dayNum: td }
}

/** Next occurrence of `dayOfMonth` as a date only ("December 5", or "12/5" when compact); days left go in a tooltip. */
function formatNextDayOfMonth(dayOfMonth: number, compact: boolean): string {
  const { dateStr, monthNum, dayNum } = nextDayOfMonthInfo(dayOfMonth)
  return compact ? `${monthNum}/${dayNum}` : dateStr
}

/** Tooltip text with the days left until the next occurrence of `dayOfMonth`: "Today", "In 1 day", "In 5 days". */
function daysLeftText(dayOfMonth: number): string {
  const { days } = nextDayOfMonthInfo(dayOfMonth)
  if (days === 0) return 'Today'
  return `In ${days} day${days === 1 ? '' : 's'}`
}

/**
 * When a credit card's payment is due (#43): while something is left to pay on the latest statement, that statement's
 * own `dueDate` (read as a local date, so it can be past: overdue); otherwise the next occurrence of `paymentDueDay`.
 * Null for other types (loans have `loanNextPayment`) and for a card with neither. Single source of the Payment date,
 * colour and sort order of the Accounts table, the summary card, the Dashboard and the calendar.
 */
export function cardNextPayment(a: AccountResponse): UpcomingDate | null {
  if (a.type !== 'CREDIT') return null
  if (a.lastStatement && hasStatementBalanceOwed(a)) {
    const fromStatement = upcomingFromIso(a.lastStatement.dueDate)
    if (fromStatement) return fromStatement
  }
  if (a.paymentDueDay == null) return null
  const { date, days } = nextDayOfMonthInfo(a.paymentDueDay)
  return { date, days }
}

/** Payment due date of a card ("December 5", or "12/5" when compact; see `cardNextPayment`); "—" when none. */
export function dueCell(a: AccountResponse, compact = false): string {
  return upcomingDateCell(cardNextPayment(a), compact)
}

/**
 * Days left until the payment due date ("In 3 days"), or past it ("Overdue by 2 days"), for a tooltip or a second
 * line; undefined when there is no date, so no tooltip is shown.
 */
export function dueDaysLeft(a: AccountResponse): string | undefined {
  return upcomingDaysLeft(cardNextPayment(a))
}

/** Days until the payment due date (`cardNextPayment`), negative when overdue; null if N/A. Sort by this. */
export function daysUntilPaymentDue(a: AccountResponse): number | null {
  return cardNextPayment(a)?.days ?? null
}

/** Days until next calendar occurrence of statement closing day; null if not credit. */
export function daysUntilClosingDay(a: AccountResponse): number | null {
  if (a.type !== 'CREDIT' || a.closingDay == null) return null
  return nextDayOfMonthInfo(a.closingDay).days
}

export type DateUrgency = 'danger' | 'warning'

/** A coming date (local midnight) and the calendar days until it (0 = today). */
export interface UpcomingDate {
  date: Date
  days: number
}

/** The next payment of a loan (#22): its date and the calendar days until it (0 = today). */
export type LoanNextPayment = UpcomingDate

/**
 * A `YYYY-MM-DD` date from the API (e.g. a bill's `nextDueDate`) as a local date with the days until it; null when
 * malformed. Parsed as a local date: `new Date(iso)` is UTC midnight, the day before west of UTC.
 */
export function upcomingFromIso(iso: string): UpcomingDate | null {
  const [y, m, d] = iso.split('-').map(Number)
  if (!y || !m || !d) return null
  const date = new Date(y, m - 1, d)
  return { date, days: daysFromToday(date) }
}

/** A coming date as "December 16", or "12/16" when compact; "—" when there is none. */
export function upcomingDateCell(next: UpcomingDate | null, compact = false): string {
  if (!next) return '—'
  if (compact) return `${next.date.getMonth() + 1}/${next.date.getDate()}`
  return new Intl.DateTimeFormat(undefined, { month: 'long', day: 'numeric' }).format(next.date)
}

/**
 * Days left until a coming date ("Today", "In 1 day", "In 3 days"), or past it ("Overdue by 2 days"), for a tooltip;
 * undefined when there is none.
 */
export function upcomingDaysLeft(next: UpcomingDate | null): string | undefined {
  if (!next) return undefined
  if (next.days === 0) return 'Today'
  const n = Math.abs(next.days)
  const span = `${n} day${n === 1 ? '' : 's'}`
  return next.days < 0 ? `Overdue by ${span}` : `In ${span}`
}

/** Urgency of a coming date: red within 3 days or past, yellow under 7; null otherwise or when there is none. */
export function upcomingUrgencyLevel(next: UpcomingDate | null): DateUrgency | null {
  if (!next) return null
  return next.days < 0 ? 'danger' : dateUrgencyLevel(next.days)
}

/** Card urgency colours for a coming date (red within 3 days or past, yellow under 7); none when there is none. */
export function upcomingUrgencyClass(next: UpcomingDate | null): string {
  return urgencyClass(upcomingUrgencyLevel(next))
}

/** Local date as `YYYY-MM-DD`. */
function isoDate(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

/** The date `dayOfMonth` falls on `monthOffset` months after the given year/month (clamped to the month's end). */
function dueDateIn(year: number, month: number, monthOffset: number, dayOfMonth: number): Date {
  const first = new Date(year, month + monthOffset, 1)
  return new Date(
    first.getFullYear(),
    first.getMonth(),
    dayOfMonthIn(first.getFullYear(), first.getMonth(), dayOfMonth),
  )
}

/**
 * Next payment of a loan: the next occurrence of its due day (today or later), or the one after it when this
 * period is already paid, i.e. `lastPaymentDate` (the newest payment, pending included) is after the previous due
 * date. A payment on a due date pays that date's installment, so it doesn't count for the next one. Null for other
 * types, without a due day, or once nothing is left to pay.
 */
export function loanNextPayment(a: AccountResponse, lastPaymentDate?: string | null): LoanNextPayment | null {
  if (a.type !== 'LOAN' || a.paymentDueDay == null) return null
  if (displayedSign(loanRemaining(a), a.currency) <= 0) return null
  const now = new Date()
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  let due = dueDateIn(today.getFullYear(), today.getMonth(), 0, a.paymentDueDay)
  if (due < today) due = dueDateIn(today.getFullYear(), today.getMonth(), 1, a.paymentDueDay)
  const previous = dueDateIn(due.getFullYear(), due.getMonth(), -1, a.paymentDueDay)
  if (lastPaymentDate && lastPaymentDate > isoDate(previous)) {
    due = dueDateIn(due.getFullYear(), due.getMonth(), 1, a.paymentDueDay)
  }
  return { date: due, days: daysFromToday(due) }
}

/** A loan's next payment date ("December 16", or "12/16" when compact); "—" when there is none. */
export function loanNextPaymentCell(next: LoanNextPayment | null, compact = false): string {
  return upcomingDateCell(next, compact)
}

/** Days left until a loan's next payment ("In 3 days"), for a tooltip; undefined when there is none. */
export function loanNextPaymentDaysLeft(next: LoanNextPayment | null): string | undefined {
  return upcomingDaysLeft(next)
}

/** Card urgency colours for a loan's next payment (red within 3 days, yellow under 7); none when there is none. */
export function loanNextPaymentUrgencyClass(next: LoanNextPayment | null): string {
  return upcomingUrgencyClass(next)
}

/**
 * Urgency of a date `days` away: 'danger' (red) within 3 days, 'warning' (yellow) under 7, null otherwise or when
 * the date has passed. Single source of the thresholds for the account tables and the calendar card.
 */
export function dateUrgencyLevel(days: number): DateUrgency | null {
  if (days < 0) return null
  if (days <= 3) return 'danger'
  if (days < 7) return 'warning'
  return null
}

/** The stronger of two urgency levels ('danger' beats 'warning'); null when neither is urgent. */
export function moreUrgent(a: DateUrgency | null, b: DateUrgency | null): DateUrgency | null {
  if (a === 'danger' || b === 'danger') return 'danger'
  return a ?? b
}

/** True when a payment due date should be flagged at all: something is left to pay on the latest statement. */
export function hasStatementBalanceOwed(a: AccountResponse): boolean {
  return displayedSign(statementRemaining(a), a.currency) > 0
}

/** Bootstrap text classes for an urgency level ('text-danger fw-semibold'), none for null. */
function urgencyClass(level: DateUrgency | null): string {
  return level ? `text-${level} fw-semibold` : ''
}

/**
 * Urgency of the payment due date (`cardNextPayment`): red within 3 days or overdue, yellow under 7; null when it
 * isn't soon or nothing is left to pay on the latest statement.
 */
export function paymentDueUrgencyLevel(a: AccountResponse): DateUrgency | null {
  if (!hasStatementBalanceOwed(a)) return null
  return upcomingUrgencyLevel(cardNextPayment(a))
}

/** Bootstrap text classes when payment is soon and something is left to pay on the latest statement. */
export function paymentDueUrgencyClass(a: AccountResponse): string {
  return urgencyClass(paymentDueUrgencyLevel(a))
}

/**
 * True when a coming closing date needs no attention (ZEN-079): the card's utilization is low (≤ 10%, see
 * `utilizationLevel`) and its latest statement is paid (entered, not missing, nothing left to pay). A card without a
 * limit or without any statement is never quiet.
 */
export function isClosingDateQuiet(a: AccountResponse): boolean {
  if (a.type !== 'CREDIT' || !a.lastStatement || a.statementMissing) return false
  const utilization = creditUtilization(a)
  if (utilization == null || !Number.isFinite(utilization) || utilizationLevel(utilization) != null) return false
  return !hasStatementBalanceOwed(a)
}

/**
 * Urgency of the statement closing date (same thresholds as payment due); null when it isn't soon or is quiet
 * (`isClosingDateQuiet`).
 */
export function closingUrgencyLevel(a: AccountResponse): DateUrgency | null {
  if (a.type !== 'CREDIT' || a.closingDay == null) return null
  if (isClosingDateQuiet(a)) return null
  return dateUrgencyLevel(nextDayOfMonthInfo(a.closingDay).days)
}

/** Bootstrap text classes when the statement closing day is soon; none when the closing date is quiet. */
export function closingUrgencyClass(a: AccountResponse): string {
  return urgencyClass(closingUrgencyLevel(a))
}

/**
 * Bootstrap text classes for the Remaining amount of the latest statement (#17): the colour of the Payment or Closing
 * date, the stronger one when both are coloured (red over yellow). None when nothing is left to pay ($0.00, or no
 * statement), so a coloured closing date on a paid card doesn't show a red $0.00. Used by the Accounts table and the
 * account summary card.
 */
export function remainingUrgencyClass(a: AccountResponse): string {
  if (!hasStatementBalanceOwed(a)) return ''
  return urgencyClass(cardUrgency(a)?.level ?? null)
}

/**
 * How urgent a credit card is (#20): the stronger colour of its Payment and Closing cells (red over yellow) and the
 * days until the nearer of its coloured dates. Null when neither cell is coloured; utilization alone never counts.
 * Single source for the Remaining colour and the default "needs attention first" order.
 */
export function cardUrgency(a: AccountResponse): { level: DateUrgency; days: number } | null {
  const dueLevel = paymentDueUrgencyLevel(a)
  const closingLevel = closingUrgencyLevel(a)
  const level = moreUrgent(dueLevel, closingLevel)
  if (!level) return null
  const colouredDays = [dueLevel ? daysUntilPaymentDue(a) : null, closingLevel ? daysUntilClosingDay(a) : null]
  return { level, days: Math.min(...colouredDays.filter((d): d is number => d != null)) }
}

/** Sort rank of an urgency: red 0, yellow 1, uncoloured 2. */
function urgencyRank(u: { level: DateUrgency } | null): number {
  if (u?.level === 'danger') return 0
  if (u?.level === 'warning') return 1
  return 2
}

/** Ascending numbers with null (no date) last. */
function compareDays(a: number | null, b: number | null): number {
  if (a == null && b == null) return 0
  if (a == null) return 1
  if (b == null) return -1
  return a - b
}

/**
 * Default order of the Credit accounts table (#20), returned as a new array: active cards before archived ones (an
 * archived card with an old balance shouldn't push out the ones that need attention); within each, cards with a
 * coloured Payment / Closing cell first, red before yellow, then by the nearest coloured date; then the other cards
 * by the nearest payment due / closing date (no date last); ties by name (A→Z, ignoring case). Each card's dates are
 * worked out once, not per comparison.
 */
export function sortByNeedsAttention(list: AccountResponse[]): AccountResponse[] {
  const keyed = list.map((a) => {
    const urgency = cardUrgency(a)
    return {
      a,
      archived: a.archived ? 1 : 0,
      rank: urgencyRank(urgency),
      days: urgency ? urgency.days : daysUntilNextDate(a),
    }
  })
  keyed.sort(
    (x, y) =>
      x.archived - y.archived ||
      x.rank - y.rank ||
      compareDays(x.days, y.days) ||
      x.a.name.localeCompare(y.a.name, undefined, { sensitivity: 'base' }),
  )
  return keyed.map((k) => k.a)
}

/**
 * Days until the account's next payment due or closing day, whichever comes first; null if it has neither.
 * Used for the default "needs action first" order of credit accounts.
 */
export function daysUntilNextDate(a: AccountResponse): number | null {
  const due = daysUntilPaymentDue(a)
  const closing = daysUntilClosingDay(a)
  if (due == null) return closing
  if (closing == null) return due
  return Math.min(due, closing)
}

export function closingCell(a: AccountResponse, compact = false): string {
  if (a.type !== 'CREDIT' || a.closingDay == null) return '—'
  return formatNextDayOfMonth(a.closingDay, compact)
}

/** Days left until the closing date ("In 3 days"), for a tooltip or a second line; undefined when there is no date, so no tooltip is shown. */
export function closingDaysLeft(a: AccountResponse): string | undefined {
  if (a.type !== 'CREDIT' || a.closingDay == null) return undefined
  return daysLeftText(a.closingDay)
}

/** Display order of account types in account pickers: credit first, loans last. */
const PICKER_TYPE_ORDER: Record<AccountType, number> = {
  CREDIT: 0,
  CHECKING: 1,
  CASH: 2,
  SAVINGS: 3,
  LOAN: 4,
}

/**
 * Picker label that tells apart accounts with the same name, type first so the groups of the type-sorted pickers line
 * up (#51), e.g. "Credit - AmEx".
 */
export function accountOptionLabel(a: Pick<AccountResponse, 'name' | 'type'>): string {
  return `${typeLabel(a.type)} - ${a.name}`
}

/** Accounts ordered for pickers: by type (Credit, Checking, Cash, Savings, Loan), then by name. Returns a new array. */
export function sortAccountsForPicker<T extends Pick<AccountResponse, 'name' | 'type'>>(accounts: T[]): T[] {
  return [...accounts].sort(
    (a, b) =>
      (PICKER_TYPE_ORDER[a.type] ?? 99) - (PICKER_TYPE_ORDER[b.type] ?? 99) ||
      a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }),
  )
}

/** Sum of the account's PENDING transactions (ZEN-062); 0 when the API sent none. */
export function pendingAmount(a: Pick<AccountResponse, 'pendingTotal'>): number {
  return Number(a.pendingTotal) || 0
}

/**
 * Tooltip for a Pending cell (ZEN-062): the balance with pending transactions included, e.g. "With pending: $1,285
 * (owed)". Shown without a minus sign like the balances; "(owed)" marks a negative result. Undefined when the pending
 * amount displays as zero, since it would only repeat the current balance, and when the balance is missing (its cell
 * shows "—"), since the total would be made up.
 */
export function withPendingHint(
  currentBalance: number | undefined,
  pending: number | undefined,
  currency: string,
): string | undefined {
  if (displayedSign(pending, currency) === 0) return undefined
  if (currentBalance == null || Number.isNaN(Number(currentBalance))) return undefined
  const total = Number(currentBalance) + (Number(pending) || 0)
  const owed = displayedSign(total, currency) < 0 ? ' (owed)' : ''
  return `With pending: ${formatBalanceAbs(total, currency)}${owed}`
}
