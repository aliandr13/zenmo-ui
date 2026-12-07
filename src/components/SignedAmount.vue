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
    /** Tooltip shown instead of the negative-label one (the screen-reader hint stays). */
    hint?: string
  }>(),
  { negativeLabel: 'negative (owed)' },
)

const isNegative = computed(() => displayedSign(props.value, props.currency) < 0)
const negativeTitle = computed(() => props.negativeLabel.charAt(0).toUpperCase() + props.negativeLabel.slice(1))
const title = computed(() => props.hint ?? (isNegative.value ? negativeTitle.value : undefined))
</script>

<template>
  <span :class="balanceClass(value, currency)" :title="title"
    >{{ formatBalanceAbs(value, currency) }}<span v-if="isNegative" class="visually-hidden">
      ({{ negativeLabel }})</span
    ></span
  >
</template>
