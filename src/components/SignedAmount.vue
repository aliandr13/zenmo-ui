<script setup lang="ts">
import { computed } from 'vue'
import { balanceClass, displayedSign, formatBalanceAbs } from '@/composables/useAccountTableFormatters'

/**
 * Signed money amount shown without the minus sign: red when negative, green when positive.
 * Negative amounts keep a screen-reader / tooltip hint so the sign isn't conveyed by color alone.
 */
const props = withDefaults(
  defineProps<{
    value: number | undefined
    currency: string
    /** What a negative amount means here, e.g. "negative (owed)" for balances, "expense" for transactions. */
    negativeLabel?: string
    /** Extra tooltip text; for a negative amount it follows the negative label ("Expense · <hint>"). */
    hint?: string
  }>(),
  { negativeLabel: 'negative (owed)' },
)

const isNegative = computed(() => displayedSign(props.value, props.currency) < 0)
const negativeTitle = computed(() => props.negativeLabel.charAt(0).toUpperCase() + props.negativeLabel.slice(1))
/** The negative label stays in the tooltip even with a hint, so the sign isn't conveyed by color alone. */
const title = computed(() => {
  if (!isNegative.value) return props.hint
  return props.hint ? `${negativeTitle.value} · ${props.hint}` : negativeTitle.value
})
</script>

<template>
  <span :class="balanceClass(value, currency)" :title="title"
    >{{ formatBalanceAbs(value, currency) }}<span v-if="isNegative" class="visually-hidden">
      ({{ negativeLabel }})</span
    ></span
  >
</template>
