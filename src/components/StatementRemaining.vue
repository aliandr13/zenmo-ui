<script setup lang="ts">
import { computed } from 'vue'
import type { AccountResponse } from '@/types/api'
import StatementStatusBadges from '@/components/StatementStatusBadges.vue'
import { remainingCell, statementHint } from '@/composables/useAccountTableFormatters'

/**
 * What is left to pay on a credit card's latest statement (ZEN-063) in one line, for the account summary card: the
 * amount ($0.00 once paid, "—" without a statement) followed by its status badges. The Accounts table shows the same
 * two parts in separate columns (ZEN-078). The tooltip names the statement (balance, closing and due dates, paid so
 * far).
 */
const props = defineProps<{ account: AccountResponse }>()

const hint = computed(() => statementHint(props.account))
</script>

<template>
  <span class="statement-remaining" :title="hint">
    {{ remainingCell(account) }}
    <StatementStatusBadges :account="account" class="ms-1" />
  </span>
</template>

<style scoped>
.statement-remaining {
  white-space: nowrap;
}
</style>
