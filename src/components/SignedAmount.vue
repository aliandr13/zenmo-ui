<script setup lang="ts">
import { computed } from 'vue'
import { balanceClass, formatBalanceAbs } from '@/composables/useAccountTableFormatters'

/**
 * Signed money amount shown without the minus sign: red when negative, green when positive.
 * Negative amounts keep a screen-reader / tooltip hint so the sign isn't conveyed by color alone.
 */
const props = defineProps<{ value: number | undefined; currency: string }>()

const isNegative = computed(() => props.value != null && props.value < 0)
</script>

<template>
  <span :class="balanceClass(value)" :title="isNegative ? 'Negative (owed)' : undefined"
    >{{ formatBalanceAbs(value, currency) }}<span v-if="isNegative" class="visually-hidden"> (negative)</span></span
  >
</template>
