import type { AccountResponse, BillResponse } from '@/types/api'
import {
  hasStatementBalanceOwed,
  loanNextPayment,
  paymentDueNext,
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
  next: UpcomingDate
  /** null when unknown: a loan without a monthly payment. */
  amount: number | null
  currency: string
}

function inWindow(next: UpcomingDate | null): next is UpcomingDate {
  return next != null && next.days >= 0 && next.days <= UPCOMING_WINDOW_DAYS
}

/**
 * Everything due from today through {@link UPCOMING_WINDOW_DAYS} days ahead, soonest first (then by name):
 * - credit cards with something left on the latest statement (the Payment colour's rule); amount = what's left;
 * - bills; amount = expected amount, date = the server's `nextDueDate` (due today still counts);
 * - loans with a next payment; amount = monthly payment.
 *
 * Archived accounts are left out. There is no paid state for bills yet (#38): a bill stays until its due date
 * passes. Keep this the only place that decides what is upcoming, so #38 changes only this function.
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
      if (!hasStatementBalanceOwed(a)) continue
      const next = paymentDueNext(a)
      if (!inWindow(next)) continue
      rows.push({
        key: `card-${a.id}`,
        kind: 'card',
        name: a.name,
        accountId: a.id,
        next,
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
        amount: a.monthlyPayment ?? null,
        currency: a.currency,
      })
    }
  }
  for (const b of bills) {
    const next = upcomingFromIso(b.nextDueDate)
    if (!inWindow(next)) continue
    rows.push({
      key: `bill-${b.id}`,
      kind: 'bill',
      name: b.name,
      accountId: null,
      next,
      amount: b.expectedAmount,
      currency: b.currency,
    })
  }
  return rows.sort(
    (x, y) => x.next.days - y.next.days || x.name.localeCompare(y.name, undefined, { sensitivity: 'base' }),
  )
}
