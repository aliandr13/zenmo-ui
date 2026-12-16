<script setup lang="ts">
/**
 * Money input (#26): a plain number, or an expression that starts with `=` (`=200+123` → 323), evaluated on blur or
 * Enter and rounded to the currency's minor unit. `v-model` holds the number: `undefined` when empty, `NaN` while the
 * text is invalid (the field then shows "Invalid expression" and the form must not save). Enter on an expression only
 * evaluates it; it doesn't submit the form in the same keystroke.
 *
 * Other attributes (`id`, `class`, `required`, …) go to the `<input>`. With `show-currency` the input is wrapped in an
 * input group with the currency code after it.
 */
import { computed, ref, useAttrs, useId, useTemplateRef, watch, watchEffect } from 'vue'
import { parseAmount, type AmountParse } from '@/composables/useAmountExpression'
import { currencyFractionDigits } from '@/composables/useAccountTableFormatters'

defineOptions({ inheritAttrs: false })

const props = defineProps<{
  /** ISO code; decides the rounding (2 decimals when empty or unknown). */
  currency?: string
  /** Shows the currency code in an input group after the field. */
  showCurrency?: boolean
}>()

const model = defineModel<number | undefined>()

const input = useTemplateRef<HTMLInputElement>('input')
const text = ref(toText(model.value))
const error = ref('')

const attrs = useAttrs()
const errorId = useId()
/** Links the error message to the input, so a screen reader reads it, not only "invalid" (keeps a passed-in id). */
const describedBy = computed(() => {
  const ids = [attrs['aria-describedby'], error.value ? errorId : undefined].filter(Boolean)
  return ids.length > 0 ? ids.join(' ') : undefined
})

const fractionDigits = computed(() => currencyFractionDigits(props.currency ?? ''))

function toText(v: number | undefined): string {
  return v == null || Number.isNaN(v) ? '' : String(v)
}

function isExpression(s: string): boolean {
  return s.trim().startsWith('=')
}

// A value set by the parent (prefill, reset) replaces the text, unless the text already means that value.
watch(model, (v) => {
  if (v != null && Number.isNaN(v)) return
  const p = parseAmount(text.value, fractionDigits.value)
  if (v == null ? p.kind === 'empty' : p.kind === 'value' && !p.expression && p.value === v) return
  text.value = toText(v)
  error.value = ''
})

// Native validation (forms without `novalidate`) blocks submitting while the text is invalid.
watchEffect(() => input.value?.setCustomValidity(error.value))

function onInput(e: Event) {
  text.value = (e.target as HTMLInputElement).value
  error.value = ''
  if (isExpression(text.value)) return // evaluated on blur / Enter
  const p = parseAmount(text.value, fractionDigits.value)
  model.value = p.kind === 'empty' ? undefined : p.kind === 'value' ? p.value : NaN
}

/** Evaluates the text: sets the model and either shows the result or the error. */
function commit(): AmountParse {
  const p = parseAmount(text.value, fractionDigits.value)
  if (p.kind === 'empty') {
    model.value = undefined
    error.value = ''
  } else if (p.kind === 'value') {
    model.value = p.value
    error.value = ''
    if (p.expression || Number(text.value.trim().replace('−', '-')) !== p.value) text.value = String(p.value)
  } else {
    model.value = NaN
    error.value = p.message
  }
  return p
}

function onEnter(e: KeyboardEvent) {
  const expression = isExpression(text.value)
  const p = commit()
  if (expression || p.kind === 'error') e.preventDefault()
}
</script>

<template>
  <div v-if="showCurrency && currency" class="input-group has-validation">
    <input
      v-bind="$attrs"
      ref="input"
      :value="text"
      type="text"
      inputmode="decimal"
      autocomplete="off"
      :class="{ 'is-invalid': error }"
      :aria-invalid="error ? 'true' : undefined"
      :aria-describedby="describedBy"
      @input="onInput"
      @blur="commit"
      @keydown.enter="onEnter"
    />
    <span class="input-group-text">{{ currency }}</span>
    <div v-if="error" :id="errorId" class="invalid-feedback">{{ error }}</div>
  </div>
  <template v-else>
    <input
      v-bind="$attrs"
      ref="input"
      :value="text"
      type="text"
      inputmode="decimal"
      autocomplete="off"
      :class="{ 'is-invalid': error }"
      :aria-invalid="error ? 'true' : undefined"
      :aria-describedby="describedBy"
      @input="onInput"
      @blur="commit"
      @keydown.enter="onEnter"
    />
    <div v-if="error" :id="errorId" class="invalid-feedback">{{ error }}</div>
  </template>
</template>
