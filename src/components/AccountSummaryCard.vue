<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import type { AccountResponse, CategoryResponse } from '@/types/api'
import SignedAmount from '@/components/SignedAmount.vue'
import StatementRemaining from '@/components/StatementRemaining.vue'
import StatementsPanel from '@/components/StatementsPanel.vue'
import LoanPaymentsPanel from '@/components/LoanPaymentsPanel.vue'
import {
  availableCredit,
  closingCell,
  closingDaysLeft,
  closingUrgencyClass,
  creditUtilization,
  displayedSign,
  dueCell,
  dueDaysLeft,
  formatIsoDate,
  formatMoney,
  formatPercent,
  limitCell,
  loanNextPayment,
  loanNextPaymentCell,
  loanNextPaymentDaysLeft,
  loanNextPaymentUrgencyClass,
  loanPaidPercent,
  loanRemaining,
  paymentDueUrgencyClass,
  typeLabel,
  utilizationCell,
  utilizationClass,
} from '@/composables/useAccountTableFormatters'

/**
 * Account details shown above the transaction list when one account is selected (ZEN-012); for a credit card also its
 * statements (ZEN-063), for a loan its payments (#22; `accounts` / `categories` are the page's lists for the payment
 * form, `loanEditRequest` opens a payment's edit form). Emits `changed` after a statement or payment was saved or
 * deleted, so the page reloads the account (and the transactions).
 */
const props = defineProps<{
  account: AccountResponse
  accounts?: AccountResponse[]
  categories?: CategoryResponse[]
  loanEditRequest?: { paymentId: string } | null
}>()
const emit = defineEmits<{ changed: [] }>()

const isCredit = computed(() => props.account.type === 'CREDIT')
const isLoan = computed(() => props.account.type === 'LOAN')
/** Date of the loan's newest payment, from its payments panel (undefined until the history has loaded). */
const loanLastPaymentDate = ref<string | null | undefined>(undefined)
watch(
  () => props.account.id,
  () => {
    loanLastPaymentDate.value = undefined
  },
)
/** Next payment of a loan: next month's once this month's payment is in (see `loanNextPayment`). */
const loanNext = computed(() => loanNextPayment(props.account, loanLastPaymentDate.value))
const hasPending = computed(() => displayedSign(props.account.pendingTotal, props.account.currency) !== 0)
const available = computed(() => availableCredit(props.account))
</script>

<template>
  <section class="card border mb-3" aria-labelledby="account-summary-title">
    <div class="card-body">
      <div class="d-flex justify-content-between align-items-start flex-wrap gap-2 mb-3">
        <h2 id="account-summary-title" class="h5 mb-0">
          {{ account.name }}
          <span class="text-body-secondary fw-normal">· {{ typeLabel(account.type) }} · {{ account.currency }}</span>
        </h2>
        <RouterLink :to="{ name: 'Accounts', query: { edit: account.id } }" class="btn btn-sm btn-outline-secondary">
          Edit account
        </RouterLink>
      </div>

      <dl class="row row-cols-2 row-cols-md-4 g-3 mb-0">
        <template v-if="isLoan">
          <div class="col">
            <dt>Remaining</dt>
            <dd>{{ formatMoney(loanRemaining(account), account.currency) }}</dd>
          </div>
          <div class="col">
            <dt>Paid off</dt>
            <dd>{{ formatPercent(loanPaidPercent(account)) }}</dd>
          </div>
          <div class="col">
            <dt>Loan amount</dt>
            <dd>{{ formatMoney(account.loanAmount ?? undefined, account.currency) }}</dd>
          </div>
          <div class="col">
            <dt>Start date</dt>
            <dd>{{ account.loanStartDate ? formatIsoDate(account.loanStartDate) : '—' }}</dd>
          </div>
          <div class="col">
            <dt>Principal paid</dt>
            <dd>{{ formatMoney(account.loanPrincipalPaid ?? undefined, account.currency) }}</dd>
          </div>
          <div class="col">
            <dt>Interest paid</dt>
            <dd>{{ formatMoney(account.loanInterestPaid ?? undefined, account.currency) }}</dd>
          </div>
          <div class="col">
            <dt>Monthly payment</dt>
            <dd>{{ formatMoney(account.monthlyPayment ?? undefined, account.currency) }}</dd>
          </div>
          <div class="col">
            <dt>Next payment</dt>
            <dd :class="loanNextPaymentUrgencyClass(loanNext)" :title="loanNextPaymentDaysLeft(loanNext)">
              {{ loanNextPaymentCell(loanNext) }}
            </dd>
          </div>
        </template>
        <div v-else class="col">
          <dt>Current balance</dt>
          <dd><SignedAmount :value="account.currentBalance" :currency="account.currency" /></dd>
        </div>
        <div v-if="hasPending && isLoan" class="col">
          <dt>Pending principal</dt>
          <dd>{{ formatMoney(account.pendingTotal, account.currency) }}</dd>
        </div>
        <div v-else-if="hasPending" class="col">
          <dt>Pending</dt>
          <dd>
            <SignedAmount
              :value="account.pendingTotal"
              :currency="account.currency"
              negative-label="expense"
              positive-label="income / refund"
            />
          </dd>
        </div>
        <template v-if="isCredit">
          <div class="col">
            <dt>Statement remaining</dt>
            <dd><StatementRemaining :account="account" /></dd>
          </div>
          <div class="col">
            <dt>Available credit</dt>
            <!-- Over the limit: shown red. -->
            <dd :class="{ 'text-danger': available != null && available < 0 }">
              {{ available == null ? '—' : formatMoney(available, account.currency) }}
            </dd>
          </div>
          <div class="col">
            <dt>Credit limit</dt>
            <dd>{{ limitCell(account) }}</dd>
          </div>
          <div class="col">
            <dt>Utilization</dt>
            <dd :class="utilizationClass(creditUtilization(account))">
              {{ utilizationCell(creditUtilization(account)) }}
            </dd>
          </div>
          <div class="col">
            <dt>Payment due</dt>
            <dd :class="paymentDueUrgencyClass(account)" :title="dueDaysLeft(account)">{{ dueCell(account) }}</dd>
          </div>
          <div class="col">
            <dt>Closing</dt>
            <dd :class="closingUrgencyClass(account)" :title="closingDaysLeft(account)">{{ closingCell(account) }}</dd>
          </div>
        </template>
      </dl>
      <StatementsPanel v-if="isCredit" :account="account" @changed="emit('changed')" />
      <LoanPaymentsPanel
        v-else-if="isLoan"
        :account="account"
        :accounts="accounts ?? []"
        :categories="categories ?? []"
        :edit-request="loanEditRequest"
        @changed="emit('changed')"
        @last-payment-date="loanLastPaymentDate = $event"
      />
    </div>
  </section>
</template>

<style scoped>
dt {
  font-size: 0.875rem;
  font-weight: normal;
  color: var(--bs-secondary-color);
}
dd {
  font-size: 1.15rem;
  margin-bottom: 0;
}
</style>
