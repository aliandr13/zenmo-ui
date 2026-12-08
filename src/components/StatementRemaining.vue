<script setup lang="ts">
import { computed } from 'vue'
import type { AccountResponse } from '@/types/api'
import {
  formatMoney,
  statementHint,
  statementStatusLabel,
  statementStatusVariant,
} from '@/composables/useAccountTableFormatters'

/**
 * What is left to pay on a credit card's latest statement (ZEN-063): a green "Paid" badge, or the amount with an
 * "Overdue" badge once the due date has passed. A "New statement" badge marks a closed period that has no statement
 * yet. The tooltip names the statement (balance, closing and due dates, paid so far).
 */
const props = defineProps<{ account: AccountResponse }>()

const statement = computed(() => (props.account.type === 'CREDIT' ? props.account.lastStatement : null))
const hint = computed(() => statementHint(props.account))
</script>

<template>
  <span class="statement-remaining" :title="hint">
    <template v-if="statement">
      <span v-if="statement.status === 'PAID'" class="badge text-bg-success">Paid</span>
      <template v-else>
        {{ formatMoney(statement.remaining, account.currency) }}
        <span
          v-if="statement.status === 'OVERDUE'"
          class="badge ms-1"
          :class="`text-bg-${statementStatusVariant(statement.status)}`"
          >{{ statementStatusLabel(statement.status) }}</span
        >
      </template>
    </template>
    <template v-else>—</template>
    <span v-if="account.statementMissing" class="badge text-bg-warning ms-1">New statement</span>
  </span>
</template>

<style scoped>
.statement-remaining {
  white-space: nowrap;
}
</style>
