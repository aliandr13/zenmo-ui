import { listLoanPayments } from '@/api/loanPayments'
import type { AccountResponse } from '@/types/api'

/**
 * Date of each loan's newest payment (pending included; null without payments), which decides whether this month is
 * already paid (see `loanNextPayment`). Loads every loan's history in parallel; a loan whose history couldn't be
 * loaded is missing from the map (logged), so its next payment is this month's due date.
 */
export async function loadLoanLastPaymentDates(accounts: AccountResponse[]): Promise<Map<string, string | null>> {
  const loans = accounts.filter((a) => a.type === 'LOAN')
  const dates = new Map<string, string | null>()
  if (!loans.length) return dates
  const results = await Promise.allSettled(loans.map((a) => listLoanPayments(a.id)))
  results.forEach((r, i) => {
    // Newest first.
    if (r.status === 'fulfilled') dates.set(loans[i]!.id, r.value[0]?.paymentDate ?? null)
    else console.error('Could not load the payments of a loan', r.reason)
  })
  return dates
}
