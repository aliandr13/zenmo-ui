<script setup lang="ts">
import { computed } from 'vue'
import { balanceClass, displayedSign, formatBalanceAbs } from '@/composables/useAccountTableFormatters'

/**
 * Signed money amount shown without the minus sign: red when negative, green when positive.
 * Negative amounts (and positive ones when `positiveLabel` is set) keep a screen-reader / tooltip label, so the sign
 * isn't conveyed by color alone.
 */
const props = withDefaults(
  defineProps<{
    value: number | undefined
    currency: string
    /** What a negative amount means here, e.g. "negative (owed)" for balances, "expense" for transactions. */
    negativeLabel?: string
    /** What a positive amount means here, e.g. "income / refund"; no label when omitted. */
    positiveLabel?: string
    /** Extra tooltip text; it follows the sign label when there is one ("Expense · <hint>"). */
    hint?: string
  }>(),
  { negativeLabel: 'negative (owed)', positiveLabel: undefined, hint: undefined },
)

const sign = computed(() => displayedSign(props.value, props.currency))
const signLabel = computed(() => {
  if (sign.value < 0) return props.negativeLabel
  if (sign.value > 0) return props.positiveLabel
  return undefined
})
/** The sign label stays in the tooltip even with a hint. */
const title = computed(() => {
  const label = signLabel.value ? signLabel.value.charAt(0).toUpperCase() + signLabel.value.slice(1) : undefined
  if (label && props.hint) return `${label} · ${props.hint}`
  return label ?? props.hint
})
</script>

<template>
  <span :class="balanceClass(value, currency)" :title="title"
    >{{ formatBalanceAbs(value, currency) }}<span v-if="signLabel" class="visually-hidden">
      ({{ signLabel }})</span
    ></span
  >
</template>
