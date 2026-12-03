<script setup lang="ts">
/**
 * Dismissible alert bound to an error message: shown while the message is non-empty; the × clears it, so the same
 * error shows again on the next failure. Usage: `<ErrorAlert v-model="formError" class="mb-3" />`.
 */
import { BAlert } from 'bootstrap-vue-next'

const message = defineModel<string>({ required: true })

withDefaults(defineProps<{ variant?: 'danger' | 'warning' }>(), { variant: 'danger' })

function onVisibleChange(visible: boolean | number) {
  if (!visible) message.value = ''
}
</script>

<template>
  <BAlert :model-value="!!message" :variant="variant" dismissible @update:model-value="onVisibleChange">
    {{ message }}
  </BAlert>
</template>
