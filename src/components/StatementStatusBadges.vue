<script setup lang="ts">
import { computed } from 'vue'
import type { AccountResponse } from '@/types/api'
import { statementStatusLabel, statementStatusVariant } from '@/composables/useAccountTableFormatters'

/**
 * Status badges of a credit card's latest statement (ZEN-063, ZEN-078): "Paid", "Partially paid", "Due" or "Overdue"
 * (once the due date has passed), plus "New statement" when a closed period has no statement yet. Renders nothing for
 * other accounts or a card without statements.
 */
const props = defineProps<{ account: AccountResponse }>()

const isCredit = computed(() => props.account.type === 'CREDIT')
const statement = computed(() => (isCredit.value ? props.account.lastStatement : null))
const newStatement = computed(() => isCredit.value && props.account.statementMissing)
</script>

<template>
  <span v-if="statement || newStatement" class="statement-badges">
    <span
      v-if="statement"
      class="badge"
      :class="`text-bg-${statementStatusVariant(statement.status)}`"
      >{{ statementStatusLabel(statement.status) }}</span
    >
    <span v-if="newStatement" class="badge text-bg-warning">New statement</span>
  </span>
</template>

<style scoped>
.statement-badges {
  display: inline-flex;
  flex-wrap: nowrap;
  gap: 0.25rem;
  white-space: nowrap;
}
</style>
