import type { AccountResponse } from '@/types/api'
import {
  daysUntilClosingDay,
  daysUntilPaymentDue,
  formatMoney,
  statementRemaining,
  utilizationClass,
} from '@/composables/useAccountTableFormatters'

function pickNearestByDays(
  accounts: AccountResponse[],
  daysFn: (a: AccountResponse) => number | null,
): AccountResponse | null {
  let best: AccountResponse | null = null
  let bestDays = Infinity
  for (const a of accounts) {
    const d = daysFn(a)
    if (d == null) continue
    if (d < bestDays || (d === bestDays && best && a.name.localeCompare(best.name) < 0)) {
      bestDays = d
      best = a
    }
  }
  return best
}

/** CREDIT account with the soonest next statement closing day. */
export function nearestClosingAccount(accounts: AccountResponse[]): AccountResponse | null {
  return pickNearestByDays(
    accounts.filter((a) => a.type === 'CREDIT'),
    daysUntilClosingDay,
  )
}

/** CREDIT account with payment due day set and the soonest next due date. */
export function nearestPaymentDueAccount(accounts: AccountResponse[]): AccountResponse | null {
  return pickNearestByDays(
    accounts.filter((a) => a.type === 'CREDIT' && a.paymentDueDay != null),
    daysUntilPaymentDue,
  )
}

function addBalance(map: Map<string, number>, a: AccountResponse, amount: number | undefined) {
  const v = amount ?? 0
  if (Number.isNaN(v)) return
  map.set(a.currency, (map.get(a.currency) ?? 0) + v)
}

/** Sum of current balances for CHECKING + CASH (per currency; do not mix currencies). */
export function totalsCheckingCashByCurrency(accounts: AccountResponse[]): Map<string, number> {
  const m = new Map<string, number>()
  for (const a of accounts) {
    if (a.type === 'CHECKING' || a.type === 'CASH') {
      addBalance(m, a, a.currentBalance)
    }
  }
  return m
}

/** Sum of current balances for CHECKING + CASH + SAVINGS (per currency). */
export function totalsLiquidByCurrency(accounts: AccountResponse[]): Map<string, number> {
  const m = new Map<string, number>()
  for (const a of accounts) {
    if (a.type === 'CHECKING' || a.type === 'CASH' || a.type === 'SAVINGS') {
      addBalance(m, a, a.currentBalance)
    }
  }
  return m
}

/**
 * Due now on credit cards: what is left to pay on each card's latest statement (ZEN-063), per currency. Cards without
 * a statement count as 0.
 */
export function totalsCreditRemainingByCurrency(accounts: AccountResponse[]): Map<string, number> {
  const m = new Map<string, number>()
  for (const a of accounts) {
    if (a.type === 'CREDIT') {
      addBalance(m, a, statementRemaining(a) ?? 0)
    }
  }
  return m
}

/**
 * Utilization % per currency: amount owed (from the current balance, which is negative when owed) ÷ credit limit, for
 * CREDIT accounts with a limit > 0. Like what card issuers report; a card in credit counts as 0 owed.
 */
export function creditUtilizationPercentByCurrency(accounts: AccountResponse[]): Map<string, number> {
  const agg = new Map<string, { owed: number; limit: number }>()
  for (const a of accounts) {
    if (a.type !== 'CREDIT' || a.creditLimit == null || a.creditLimit <= 0) continue
    const owed = Math.max(0, -(Number(a.currentBalance) || 0))
    const row = agg.get(a.currency) ?? { owed: 0, limit: 0 }
    row.owed += owed
    row.limit += a.creditLimit
    agg.set(a.currency, row)
  }
  const out = new Map<string, number>()
  for (const [cur, { owed, limit }] of agg) {
    if (limit > 0) {
      out.set(cur, Math.min(100, Math.round((owed / limit) * 1000) / 10))
    }
  }
  return out
}

/** Per-currency totals as `{ currency, total }`, sorted by currency code (for signed/colored display). */
export function currencyTotalEntries(totals: Map<string, number>): { currency: string; total: number }[] {
  return [...totals.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([currency, total]) => ({ currency, total }))
}

export function formatCurrencyTotals(totals: Map<string, number>): string[] {
  return currencyTotalEntries(totals).map(({ currency, total }) => formatMoney(total, currency))
}

/** One utilization line of the Dashboard, e.g. "12.5% (USD)", with its color class (ZEN-079). */
export interface UtilizationLine {
  text: string
  cls: string
}

/** Utilization lines sorted by currency code, colored by `utilizationClass` (yellow above 10%, red above 20%). */
export function formatUtilizationLines(util: Map<string, number>): UtilizationLine[] {
  const lines: UtilizationLine[] = []
  for (const [currency, pct] of [...util.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    lines.push({ text: `${pct}% (${currency})`, cls: utilizationClass(pct / 100) })
  }
  return lines
}
