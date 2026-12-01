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
  }>(),
  { negativeLabel: 'negative (owed)' },
)

const isNegative = computed(() => displayedSign(props.value, props.currency) < 0)
const negativeTitle = computed(() => props.negativeLabel.charAt(0).toUpperCase() + props.negativeLabel.slice(1))
</script>

<template>
  <span :class="balanceClass(value, currency)" :title="isNegative ? negativeTitle : undefined"
    >{{ formatBalanceAbs(value, currency) }}<span v-if="isNegative" class="visually-hidden">
      ({{ negativeLabel }})</span
    ></span
  >
</template>
