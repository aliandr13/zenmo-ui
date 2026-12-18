import type { AccountResponse, BillResponse } from '@/types/api'
import {
  hasStatementBalanceOwed,
  loanNextPayment,
  statementRemaining,
  upcomingFromIso,
  type UpcomingDate,
} from './useAccountTableFormatters'

/** How far ahead the Dashboard's "Upcoming payments" card looks (#25): today plus the next 14 days. */
export const UPCOMING_WINDOW_DAYS = 14

export type UpcomingKind = 'card' | 'bill' | 'loan'

export const UPCOMING_KIND_LABELS: Record<UpcomingKind, string> = {
  card: 'Card',
  bill: 'Bill',
  loan: 'Loan',
}

/** One row of the "Upcoming payments" card. Amounts are in the row's own currency (never added across rows). */
export interface UpcomingPayment {
  /** Unique across kinds, for `:key`. */
  key: string
  kind: UpcomingKind
  name: string
  /** The account to open (cards and loans); null for a bill. */
  accountId: string | null
  /** `days` < 0 only for an overdue card statement. */
  next: UpcomingDate
  /** A card statement past its due date with something still owed (listed first, flagged). */
  overdue: boolean
  /** null when unknown: a loan without a monthly payment. */
  amount: number | null
  currency: string
}

function inWindow(next: UpcomingDate | null): next is UpcomingDate {
  return next != null && next.days >= 0 && next.days <= UPCOMING_WINDOW_DAYS
}

/**
 * Everything due from today through {@link UPCOMING_WINDOW_DAYS} days ahead, plus overdue card statements and bills,
 * soonest first (overdue ones on top), then by name:
 * - credit cards with something left on the latest statement (the Payment colour's rule); amount = what's left,
 *   date = that statement's due date. An overdue statement stays listed (flagged) until it is paid: money still
 *   owed after the due date is what matters most, and the next due day may be weeks away;
 * - unpaid bills; amount = expected amount, date = the server's `nextDueDate` (due today still counts). An `OVERDUE`
 *   bill stays listed (flagged) with its missed due date until a payment is linked (#38); a `PAID` one is left out
 *   (its `nextDueDate` is next month's anyway);
 * - loans with a next payment; amount = monthly payment.
 *
 * Archived accounts are left out. Keep this the only place that decides what is upcoming.
 *
 * @param loanLastPaymentDates newest payment date per loan (see `loadLoanLastPaymentDates`)
 */
export function upcomingPayments(
  accounts: AccountResponse[],
  bills: BillResponse[],
  loanLastPaymentDates: Map<string, string | null>,
): UpcomingPayment[] {
  const rows: UpcomingPayment[] = []
  for (const a of accounts) {
    if (a.archived) continue
    if (a.type === 'CREDIT') {
      if (!hasStatementBalanceOwed(a) || !a.lastStatement) continue
      const next = upcomingFromIso(a.lastStatement.dueDate)
      if (!next || next.days > UPCOMING_WINDOW_DAYS) continue
      rows.push({
        key: `card-${a.id}`,
        kind: 'card',
        name: a.name,
        accountId: a.id,
        next,
        overdue: next.days < 0,
        amount: statementRemaining(a) ?? null,
        currency: a.currency,
      })
    } else if (a.type === 'LOAN') {
      const next = loanNextPayment(a, loanLastPaymentDates.get(a.id))
      if (!inWindow(next)) continue
      rows.push({
        key: `loan-${a.id}`,
        kind: 'loan',
        name: a.name,
        accountId: a.id,
        next,
        overdue: false,
        amount: a.monthlyPayment ?? null,
        currency: a.currency,
      })
    }
  }
  for (const b of bills) {
    if (b.status === 'PAID') continue
    const next = upcomingFromIso(b.nextDueDate)
    const overdue = b.status === 'OVERDUE'
    if (!next || (!overdue && !inWindow(next))) continue
    rows.push({
      key: `bill-${b.id}`,
      kind: 'bill',
      name: b.name,
      accountId: null,
      next,
      overdue,
      amount: b.expectedAmount,
      currency: b.currency,
    })
  }
  return rows.sort(
    (x, y) => x.next.days - y.next.days || x.name.localeCompare(y.name, undefined, { sensitivity: 'base' }),
  )
}
