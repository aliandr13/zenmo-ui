<script setup lang="ts">
import { computed } from 'vue'
import type { AccountResponse } from '@/types/api'
import SignedAmount from '@/components/SignedAmount.vue'
import {
  availableCredit,
  closingCell,
  closingDaysLeft,
  closingUrgencyClass,
  creditUtilization,
  displayedSign,
  dueCell,
  dueDaysLeft,
  formatMoney,
  limitCell,
  paymentDueUrgencyClass,
  statementBalanceCell,
  typeLabel,
  utilizationCell,
} from '@/composables/useAccountTableFormatters'

/** Account details shown above the transaction list when one account is selected (ZEN-012). */
const props = defineProps<{ account: AccountResponse }>()

const isCredit = computed(() => props.account.type === 'CREDIT')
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
        <RouterLink
          :to="{ name: 'Accounts', query: { edit: account.id } }"
          class="btn btn-sm btn-outline-secondary"
        >
          Edit account
        </RouterLink>
      </div>

      <dl class="row row-cols-2 row-cols-md-4 g-3 mb-0">
        <div class="col">
          <dt>Current balance</dt>
          <dd><SignedAmount :value="account.currentBalance" :currency="account.currency" /></dd>
        </div>
        <div v-if="hasPending" class="col">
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
            <dt>Statement balance</dt>
            <dd>{{ statementBalanceCell(account) }}</dd>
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
            <dd>{{ utilizationCell(creditUtilization(account)) }}</dd>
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
