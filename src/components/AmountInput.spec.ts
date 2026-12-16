import { describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { defineComponent, ref } from 'vue'
import AmountInput from './AmountInput.vue'

/** A form with one AmountInput bound to `amount`, so tests can check the v-model value and whether it submitted. */
function mountForm(initial: number | undefined = undefined, props: Record<string, unknown> = {}) {
  const onSubmit = vi.fn()
  const amount = ref<number | undefined>(initial)
  const Host = defineComponent({
    components: { AmountInput },
    setup: () => ({ amount, onSubmit, props }),
    template: `<form @submit.prevent="onSubmit"><AmountInput id="amt" v-model="amount" class="form-control" v-bind="props" /></form>`,
  })
  const wrapper = mount(Host, { attachTo: document.body })
  return { wrapper, amount, onSubmit, input: () => wrapper.find<HTMLInputElement>('#amt') }
}

/** Presses Enter like a browser: keydown, then an implicit submit unless the keydown was cancelled. */
async function pressEnter(el: HTMLInputElement, form: HTMLFormElement) {
  const event = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })
  el.dispatchEvent(event)
  if (!event.defaultPrevented) form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
  await Promise.resolve()
}

describe('AmountInput', () => {
  it('is a text field with a decimal keypad and passes attributes to the input', () => {
    const { input } = mountForm(12.5, { required: true })
    expect(input().attributes('type')).toBe('text')
    expect(input().attributes('inputmode')).toBe('decimal')
    expect(input().attributes('required')).toBeDefined()
    expect(input().classes()).toContain('form-control')
    expect(input().element.value).toBe('12.5')
  })

  it('updates the model while a plain number is typed', async () => {
    const { input, amount } = mountForm()
    await input().setValue('42.1')
    expect(amount.value).toBe(42.1)
    expect(input().element.value).toBe('42.1')
    await input().setValue('')
    expect(amount.value).toBeUndefined()
  })

  it('evaluates an expression on blur and shows the result', async () => {
    const { input, amount } = mountForm(5)
    await input().setValue('=200+123')
    expect(amount.value).toBe(5) // not evaluated while typing
    await input().trigger('blur')
    expect(amount.value).toBe(323)
    expect(input().element.value).toBe('323')
  })

  it('rounds the result to the currency minor unit', async () => {
    const { input, amount } = mountForm(undefined, { currency: 'JPY' })
    await input().setValue('=10/4')
    await input().trigger('blur')
    expect(amount.value).toBe(3)

    const usd = mountForm(undefined, { currency: 'USD' })
    await usd.input().setValue('=(45.50+12)/7')
    await usd.input().trigger('blur')
    expect(usd.amount.value).toBe(8.21)
    expect(usd.input().element.value).toBe('8.21')
  })

  it('evaluates on Enter without submitting the form', async () => {
    const { wrapper, input, amount, onSubmit } = mountForm()
    await input().setValue('=6×7')
    await pressEnter(input().element, wrapper.find('form').element)
    expect(amount.value).toBe(42)
    expect(input().element.value).toBe('42')
    expect(onSubmit).not.toHaveBeenCalled()

    // The next Enter, on the evaluated number, submits as usual.
    await pressEnter(input().element, wrapper.find('form').element)
    expect(onSubmit).toHaveBeenCalledOnce()
  })

  it('shows "Invalid expression" and sets NaN for a bad expression, keeping the text', async () => {
    const { wrapper, input, amount, onSubmit } = mountForm(10)
    await input().setValue('=(1+2')
    await pressEnter(input().element, wrapper.find('form').element)
    expect(onSubmit).not.toHaveBeenCalled()
    expect(Number.isNaN(amount.value)).toBe(true)
    expect(input().element.value).toBe('=(1+2')
    expect(input().classes()).toContain('is-invalid')
    expect(input().attributes('aria-invalid')).toBe('true')
    expect(input().element.validationMessage).toBe('Invalid expression')
    expect(wrapper.find('.invalid-feedback').text()).toBe('Invalid expression')
  })

  it('links the error message to the input with aria-describedby', async () => {
    const { wrapper, input } = mountForm()
    expect(input().attributes('aria-describedby')).toBeUndefined()

    await input().setValue('=1/0')
    await input().trigger('blur')
    const feedback = wrapper.get('.invalid-feedback')
    expect(feedback.attributes('id')).toBeTruthy()
    expect(input().attributes('aria-describedby')).toBe(feedback.attributes('id'))

    await input().setValue('5')
    expect(input().attributes('aria-describedby')).toBeUndefined()
  })

  it('keeps a passed-in aria-describedby next to the error id', async () => {
    const { wrapper, input } = mountForm(undefined, { 'aria-describedby': 'hint', currency: 'USD', showCurrency: true })
    expect(input().attributes('aria-describedby')).toBe('hint')

    await input().setValue('=(')
    await input().trigger('blur')
    expect(input().attributes('aria-describedby')).toBe(`hint ${wrapper.get('.invalid-feedback').attributes('id')}`)
  })

  it('rejects an expression without =', async () => {
    const { wrapper, input, amount } = mountForm()
    await input().setValue('200+123')
    expect(Number.isNaN(amount.value)).toBe(true)
    expect(wrapper.find('.invalid-feedback').exists()).toBe(false) // shown on blur, not while typing
    await input().trigger('blur')
    expect(wrapper.find('.invalid-feedback').text()).toContain('Enter a number')
  })

  it('clears the error when the text is edited', async () => {
    const { wrapper, input, amount } = mountForm()
    await input().setValue('=1/0')
    await input().trigger('blur')
    expect(wrapper.find('.invalid-feedback').exists()).toBe(true)
    await input().setValue('7')
    expect(wrapper.find('.invalid-feedback').exists()).toBe(false)
    expect(input().element.validationMessage).toBe('')
    expect(amount.value).toBe(7)
  })

  it('shows a value set by the parent', async () => {
    const { input, amount } = mountForm(1)
    amount.value = 99.95
    await Promise.resolve()
    expect(input().element.value).toBe('99.95')
    amount.value = undefined
    await Promise.resolve()
    expect(input().element.value).toBe('')
  })

  it('keeps partially typed text that already means the model value', async () => {
    const { input, amount } = mountForm()
    await input().setValue('3.')
    expect(amount.value).toBe(3)
    expect(input().element.value).toBe('3.')
  })

  it('wraps the field in an input group with the currency code when asked', () => {
    const { wrapper, input } = mountForm(1, { currency: 'EUR', showCurrency: true })
    expect(wrapper.find('.input-group .input-group-text').text()).toBe('EUR')
    expect(input().element.parentElement?.classList.contains('input-group')).toBe(true)
  })

  it('has no input group without a currency', () => {
    const { wrapper } = mountForm(1, { currency: '', showCurrency: true })
    expect(wrapper.find('.input-group').exists()).toBe(false)
  })
})
