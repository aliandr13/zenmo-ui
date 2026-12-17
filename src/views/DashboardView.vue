<script setup lang="ts">
import { ref, computed, onMounted } from 'vue'
import { RouterLink } from 'vue-router'
import { listAccounts } from '@/api/accounts'
import { listBills } from '@/api/bills'
import type { AccountResponse, AccountType, BillResponse } from '@/types/api'
import {
  closingCell,
  closingDaysLeft,
  closingUrgencyClass,
  creditUtilizationByCurrency,
  dueCell,
  dueDaysLeft,
  formatMoney,
  formatUtilizationLines,
  paymentDueUrgencyClass,
  typeLabel,
  upcomingDateCell,
  upcomingDaysLeft,
  upcomingUrgencyClass,
} from '@/composables/useAccountTableFormatters'
import { loadLoanLastPaymentDates } from '@/composables/loanLastPaymentDates'
import {
  UPCOMING_KIND_LABELS,
  UPCOMING_WINDOW_DAYS,
  upcomingPayments,
  type UpcomingPayment,
} from '@/composables/useUpcomingPayments'
import { useNarrowViewport } from '@/composables/useNarrowViewport'
import {
  nearestClosingAccount,
  nearestPaymentDueAccount,
  totalsCheckingCashByCurrency,
  totalsLiquidByCurrency,
  totalsCreditRemainingByCurrency,
  currencyTotalEntries,
  formatCurrencyTotals,
} from '@/composables/useDashboardSummaries'
import ErrorAlert from '@/components/ErrorAlert.vue'
import SignedAmount from '@/components/SignedAmount.vue'

const isNarrowViewport = useNarrowViewport()
const accounts = ref<AccountResponse[]>([])
const loading = ref(true)
const error = ref('')
const bills = ref<BillResponse[]>([])
/** Bills couldn't be loaded: shown in the Upcoming card only, the rest of the dashboard still works. */
const billsError = ref('')
/**
 * Newest payment date per loan; null until loaded. Loaded after the page shows (one request per loan), and loans
 * stay out of the Upcoming card until then: without the dates a loan already paid this month would show as due.
 */
const loanLastPaymentDates = ref<Map<string, string | null> | null>(null)

const upcoming = computed(() => {
  const dates = loanLastPaymentDates.value
  const list = dates ? accounts.value : accounts.value.filter((a) => a.type !== 'LOAN')
  return upcomingPayments(list, bills.value, dates ?? new Map())
})

/** Where an Upcoming row leads: the account's transactions, or the Bills page. */
function upcomingLink(p: UpcomingPayment) {
  return p.accountId ? accountTransactionsLink({ id: p.accountId }) : { name: 'Bills' }
}

const nearestClosing = computed(() => nearestClosingAccount(accounts.value))
const nearestDue = computed(() => nearestPaymentDueAccount(accounts.value))
const checkingCashLines = computed(() => currencyTotalEntries(totalsCheckingCashByCurrency(accounts.value)))
const liquidLines = computed(() => currencyTotalEntries(totalsLiquidByCurrency(accounts.value)))
const creditRemainingLines = computed(() => formatCurrencyTotals(totalsCreditRemainingByCurrency(accounts.value)))
const utilizationLines = computed(() => formatUtilizationLines(creditUtilizationByCurrency(accounts.value)))

/** Transactions page with this account selected (summary card + last 30 days, ZEN-012). */
function accountTransactionsLink(a: Pick<AccountResponse, 'id'>) {
  return { name: 'Transactions', query: { accountId: a.id } }
}

const typeCounts = computed(() => {
  const m = new Map<AccountType, number>()
  for (const a of accounts.value) {
    m.set(a.type, (m.get(a.type) ?? 0) + 1)
  }
  return m
})

const overviewBadges = computed(() => {
  // Every type, so the lines add up to the total above them (a loan is only counted here; #22).
  const order: AccountType[] = ['CREDIT', 'CHECKING', 'CASH', 'SAVINGS', 'LOAN']
  return order
    .filter((t) => (typeCounts.value.get(t) ?? 0) > 0)
    .map((t) => ({ type: t, label: typeLabel(t), count: typeCounts.value.get(t) ?? 0 }))
})

onMounted(async () => {
  const [accountsResult, billsResult] = await Promise.allSettled([listAccounts(), listBills()])
  if (billsResult.status === 'fulfilled') bills.value = billsResult.value
  else billsError.value = billsResult.reason instanceof Error ? billsResult.reason.message : 'Failed to load bills'
  if (accountsResult.status === 'fulfilled') {
    accounts.value = accountsResult.value
    // Not awaited: one slow loan history must not hold up the whole page.
    loadLoanLastPaymentDates(accounts.value).then((dates) => (loanLastPaymentDates.value = dates))
  } else {
    error.value = accountsResult.reason instanceof Error ? accountsResult.reason.message : 'Failed to load'
  }
  loading.value = false
})
</script>

<template>
  <div class="dashboard">
    <div class="pricing-header px-3 py-3 pt-md-4 pb-md-4 mx-auto text-center">
      <h1 class="display-6 fw-normal">Dashboard</h1>
      <p class="text-muted">Balances, due dates, and utilization at a glance.</p>
    </div>

    <ErrorAlert v-model="error" class="mb-3" />

    <template v-if="loading">
      <p class="text-muted text-center">Loading…</p>
    </template>
    <template v-else>
      <div class="row justify-content-center mb-4">
        <div class="col-12 col-lg-10 col-xxl-8">
          <div class="card rounded-3 shadow-sm upcoming-card">
            <div class="card-header py-3 text-center">
              <h4 class="my-0 fw-normal">Upcoming payments</h4>
            </div>
            <div class="card-body">
              <ErrorAlert v-model="billsError" variant="warning" class="mb-3" />
              <div v-if="upcoming.length" class="table-responsive">
                <table class="table table-sm align-middle mb-0 upcoming-table">
                  <thead>
                    <tr>
                      <th scope="col">Name</th>
                      <th scope="col">Date</th>
                      <th scope="col" class="text-end">Amount</th>
                      <th scope="col" class="text-end">Kind</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr v-for="p in upcoming" :key="p.key">
                      <td class="text-truncate upcoming-name">
                        <RouterLink :to="upcomingLink(p)" class="link-body-emphasis text-decoration-none">{{
                          p.name
                        }}</RouterLink>
                      </td>
                      <td :class="upcomingUrgencyClass(p.next)" :title="upcomingDaysLeft(p.next)">
                        {{ upcomingDateCell(p.next, isNarrowViewport) }}
                        <span v-if="p.overdue" class="badge text-bg-danger ms-1">Overdue</span>
                      </td>
                      <td class="text-end">{{ formatMoney(p.amount ?? undefined, p.currency) }}</td>
                      <td class="text-end">
                        <span class="badge text-bg-secondary">{{ UPCOMING_KIND_LABELS[p.kind] }}</span>
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
              <p v-else class="text-muted text-center mb-0">Nothing due in the next {{ UPCOMING_WINDOW_DAYS }} days</p>
            </div>
          </div>
        </div>
      </div>

      <p v-if="!accounts.length" class="text-muted text-center mb-4">
        No accounts yet.
        <RouterLink to="/accounts" class="link-secondary">Add one</RouterLink>.
      </p>

      <div v-else class="row row-cols-1 row-cols-lg-2 row-cols-xxl-3 gx-4 gy-4 mb-3 text-center">
        <div class="col">
          <div class="card rounded-3 shadow-sm h-100">
            <div class="card-header py-3">
              <h4 class="my-0 fw-normal">Payment due</h4>
            </div>
            <div class="card-body">
              <template v-if="nearestDue">
                <h1 class="card-title pricing-card-title text-truncate px-1">
                  <RouterLink
                    :to="accountTransactionsLink(nearestDue)"
                    class="stretched-link link-body-emphasis text-decoration-none"
                    title="Show transactions"
                    >{{ nearestDue.name }}</RouterLink
                  >
                </h1>
                <p class="mb-0 mt-2" :class="paymentDueUrgencyClass(nearestDue)">
                  {{ dueCell(nearestDue, isNarrowViewport) }}
                </p>
                <p class="small mb-0" :class="paymentDueUrgencyClass(nearestDue) || 'text-muted'">
                  {{ dueDaysLeft(nearestDue) }}
                </p>
              </template>
              <template v-else>
                <h1 class="card-title pricing-card-title text-body-secondary">—</h1>
                <p class="text-muted small mb-0 mt-2">No credit account with a payment due day.</p>
              </template>
            </div>
          </div>
        </div>

        <div class="col">
          <div class="card rounded-3 shadow-sm h-100">
            <div class="card-header py-3">
              <h4 class="my-0 fw-normal">Nearest closing</h4>
            </div>
            <div class="card-body">
              <template v-if="nearestClosing">
                <h1 class="card-title pricing-card-title text-truncate px-1">
                  <RouterLink
                    :to="accountTransactionsLink(nearestClosing)"
                    class="stretched-link link-body-emphasis text-decoration-none"
                    title="Show transactions"
                    >{{ nearestClosing.name }}</RouterLink
                  >
                </h1>
                <p class="mb-0 mt-2" :class="closingUrgencyClass(nearestClosing) || 'text-muted'">
                  {{ closingCell(nearestClosing, isNarrowViewport) }}
                </p>
                <p class="small mb-0" :class="closingUrgencyClass(nearestClosing) || 'text-muted'">
                  {{ closingDaysLeft(nearestClosing) }}
                </p>
              </template>
              <template v-else>
                <h1 class="card-title pricing-card-title text-body-secondary">—</h1>
                <p class="text-muted small mb-0 mt-2">No credit accounts.</p>
              </template>
            </div>
          </div>
        </div>

        <div class="col">
          <div class="card rounded-3 shadow-sm h-100">
            <div class="card-header py-3">
              <h4 class="my-0 fw-normal">Checking + cash</h4>
            </div>
            <div class="card-body">
              <p class="text-muted small text-start mb-3">Sum of current balances (checking and cash).</p>
              <ul v-if="checkingCashLines.length" class="list-unstyled mt-3 mb-4">
                <li v-for="line in checkingCashLines" :key="line.currency">
                  <SignedAmount :value="line.total" :currency="line.currency" />
                </li>
              </ul>
              <p v-else class="text-muted small mb-0">No checking or cash accounts.</p>
            </div>
          </div>
        </div>

        <div class="col">
          <div class="card rounded-3 shadow-sm h-100">
            <div class="card-header py-3">
              <h4 class="my-0 fw-normal">Credit (due now)</h4>
            </div>
            <div class="card-body">
              <p class="text-muted small text-start mb-3">Left to pay on the latest statements of your credit cards.</p>
              <ul v-if="creditRemainingLines.length" class="list-unstyled mt-3 mb-4">
                <li v-for="(line, i) in creditRemainingLines" :key="i">{{ line }}</li>
              </ul>
              <p v-else class="text-muted small mb-0">No credit accounts.</p>
            </div>
          </div>
        </div>

        <div class="col">
          <div class="card rounded-3 shadow-sm h-100">
            <div class="card-header py-3">
              <h4 class="my-0 fw-normal">Liquid assets</h4>
            </div>
            <div class="card-body">
              <p class="text-muted small text-start mb-3">Checking, cash, and savings (current balance).</p>
              <ul v-if="liquidLines.length" class="list-unstyled mt-3 mb-4">
                <li v-for="line in liquidLines" :key="line.currency">
                  <SignedAmount :value="line.total" :currency="line.currency" />
                </li>
              </ul>
              <p v-else class="text-muted small mb-0">No checking, cash, or savings accounts.</p>
            </div>
          </div>
        </div>

        <div class="col">
          <div class="card rounded-3 shadow-sm h-100">
            <div class="card-header py-3">
              <h4 class="my-0 fw-normal">Utilization</h4>
            </div>
            <div class="card-body">
              <p class="text-muted small text-start mb-3">Owed now (current balance) ÷ credit limit (per currency).</p>
              <ul v-if="utilizationLines.length" class="list-unstyled mt-3 mb-4">
                <li v-for="(line, i) in utilizationLines" :key="i" :class="line.cls">{{ line.text }}</li>
              </ul>
              <p v-else class="text-muted small mb-0">No credit cards with a limit set.</p>
            </div>
          </div>
        </div>

        <div class="col">
          <div class="card rounded-3 shadow-sm h-100">
            <div class="card-header py-3">
              <h4 class="my-0 fw-normal">Accounts</h4>
            </div>
            <div class="card-body">
              <h1 class="card-title pricing-card-title">{{ accounts.length }}</h1>
              <p class="text-muted small mb-3">Total linked accounts</p>
              <ul class="list-unstyled mt-3 mb-4 text-start">
                <li v-for="b in overviewBadges" :key="b.type">{{ b.label }}: {{ b.count }}</li>
              </ul>
            </div>
          </div>
        </div>
      </div>

      <div class="row justify-content-center mb-4">
        <div class="col-12 col-md-8 col-lg-6">
          <div class="d-grid gap-2 d-sm-flex justify-content-sm-center">
            <RouterLink to="/accounts" class="w-100 btn btn-lg btn-outline-primary"> View all accounts </RouterLink>
            <RouterLink to="/transactions" class="w-100 btn btn-lg btn-outline-secondary">
              View transactions
            </RouterLink>
          </div>
        </div>
      </div>
    </template>
  </div>
</template>

<style scoped>
/* Mirrors Bootstrap’s pricing example headline scale (see https://getbootstrap.com/docs/5.3/examples/pricing/) */
.pricing-header {
  max-width: 700px;
}

.pricing-card-title {
  font-size: 2rem;
  font-weight: 600;
  line-height: 1.2;
  margin-bottom: 0;
}

@media (min-width: 992px) {
  .pricing-card-title {
    font-size: 2.5rem;
  }
}

.dashboard {
  width: 100%;
}

/*
 * Cards that open an account: the stretched link makes the whole card clickable. Its overlay covers the card, so a
 * title on any other element never shows; the days left are shown as a line under the date instead.
 */
.card:has(.stretched-link):hover {
  border-color: var(--bs-primary-border-subtle);
}

.upcoming-name {
  max-width: 14rem;
}
</style>
