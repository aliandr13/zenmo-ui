import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { defineComponent, ref } from 'vue'
import DateInput from './DateInput.vue'

function mountInput(initial = '', props: Record<string, unknown> = {}) {
  const value = ref(initial)
  const Host = defineComponent({
    components: { DateInput },
    setup: () => ({ value, props }),
    template: `<DateInput id="d" v-model="value" label="Date" v-bind="props" />`,
  })
  const wrapper = mount(Host, { attachTo: document.body })
  return { wrapper, value }
}

type Wrapper = ReturnType<typeof mountInput>['wrapper']

async function openCalendar(wrapper: Wrapper) {
  await wrapper.get('.b-date-picker-trigger').trigger('click')
  await flushPromises()
}

/** The calendar is rendered at the end of <body>, outside the wrapper. */
function popup(): HTMLElement | null {
  return document.querySelector('.b-date-picker-content')
}

async function click(el: Element | null | undefined) {
  if (!el) throw new Error('Nothing to click')
  el.dispatchEvent(new MouseEvent('click', { bubbles: true }))
  await flushPromises()
}

function day(iso: string) {
  return popup()?.querySelector(`[data-value="${iso}"]`)
}

function popupButton(text: string): HTMLButtonElement | undefined {
  return [...(popup()?.querySelectorAll('button') ?? [])].find((b) => b.textContent?.trim() === text)
}

async function type(wrapper: Wrapper, part: string, keys: string) {
  const segment = wrapper.get(`[data-reka-date-field-segment="${part}"]`)
  await segment.trigger('focusin')
  for (const key of keys) await segment.trigger('keydown', { key })
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 11, 30, 12) })
  vi.spyOn(navigator, 'language', 'get').mockReturnValue('en-US')
})

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('DateInput', () => {
  it('shows the date and picks another one in the calendar', async () => {
    const { wrapper, value } = mountInput('2026-12-30')
    expect(wrapper.text()).toContain('12/30/2026')
    expect(wrapper.get<HTMLInputElement>('#d').element.value).toBe('2026-12-30')

    await openCalendar(wrapper)
    await click(day('2026-12-16'))

    expect(value.value).toBe('2026-12-16')
    expect(popup()).toBeNull()
  })

  it('keeps the date and closes when the selected day is clicked again', async () => {
    const { wrapper, value } = mountInput('2026-12-30')
    await openCalendar(wrapper)
    await click(day('2026-12-30'))
    expect(value.value).toBe('2026-12-30')
    expect(popup()).toBeNull()
  })

  it.each([
    ['Enter', 'Enter'],
    ['Space', ' '],
  ])('closes when %s is pressed on the selected day, and picks another day', async (code, key) => {
    const { wrapper, value } = mountInput('2026-12-30')
    const press = async (iso: string) => {
      day(iso)!.dispatchEvent(new KeyboardEvent('keydown', { key, code, bubbles: true, cancelable: true }))
      await flushPromises()
    }
    await openCalendar(wrapper)
    await press('2026-12-30')
    expect(popup()).toBeNull()
    expect(value.value).toBe('2026-12-30')

    await openCalendar(wrapper)
    await press('2026-12-16')
    expect(popup()).toBeNull()
    expect(value.value).toBe('2026-12-16')
  })

  it('names the calendar button, and so the calendar it opens', async () => {
    const { wrapper } = mountInput()
    const trigger = wrapper.get('.b-date-picker-trigger')
    expect(trigger.text()).toBe('Choose date')
    await openCalendar(wrapper)
    expect(popup()?.getAttribute('aria-labelledby')).toBe(trigger.attributes('id'))
  })

  describe('month shown when the calendar opens', () => {
    const month = () => popup()?.querySelector('[data-reka-calendar-cell-trigger]:not([data-outside-view])')
    const shownMonth = () => month()?.getAttribute('data-value')?.slice(0, 7)

    async function browseBackAndReopen(wrapper: Wrapper) {
      await openCalendar(wrapper)
      for (let i = 0; i < 6; i++) await click(popup()?.querySelector('[aria-label="Previous month"]'))
      expect(shownMonth()).not.toBe('2026-12')
      await wrapper.get('.b-date-picker-trigger').trigger('click')
      await flushPromises()
      expect(popup()).toBeNull()
      await openCalendar(wrapper)
    }

    it("is the date's, also after browsing away and closing", async () => {
      const { wrapper } = mountInput('2026-10-05')
      await browseBackAndReopen(wrapper)
      expect(shownMonth()).toBe('2026-10')
    })

    it('is the current one without a date', async () => {
      const { wrapper } = mountInput()
      await browseBackAndReopen(wrapper)
      expect(shownMonth()).toBe('2026-12')
    })

    it('is the current one while the year is half-typed', async () => {
      const { wrapper } = mountInput()
      await type(wrapper, 'month', '03')
      await type(wrapper, 'day', '16')
      await type(wrapper, 'year', '2')
      await openCalendar(wrapper)
      expect(shownMonth()).toBe('2026-12')
      expect(wrapper.text()).toContain('3/16/2')
    })

    it('is the nearest allowed one when today is outside the limits', async () => {
      const { wrapper } = mountInput('', { max: '2026-08-20' })
      await openCalendar(wrapper)
      expect(shownMonth()).toBe('2026-08')
    })
  })

  it('clears a half-typed date', async () => {
    const { wrapper, value } = mountInput()
    const empty = wrapper.get('.b-date-picker-field').text()
    await type(wrapper, 'month', '03')
    await type(wrapper, 'day', '16')
    expect(wrapper.get('.b-date-picker-field').text()).not.toBe(empty)

    await openCalendar(wrapper)
    await click(popupButton('Clear'))
    expect(wrapper.get('.b-date-picker-field').text()).toBe(empty)
    expect(value.value).toBe('')
    expect(popup()).toBeNull()
  })

  it('has Today and, for an optional date, Clear', async () => {
    const { wrapper, value } = mountInput('2026-11-02')
    await openCalendar(wrapper)
    await click(popupButton('Today'))
    expect(value.value).toBe('2026-12-30')

    await openCalendar(wrapper)
    await click(popupButton('Clear'))
    expect(value.value).toBe('')
    expect(wrapper.get<HTMLInputElement>('#d').element.value).toBe('')
  })

  it('has no Clear for a required date, and no Today outside the limits', async () => {
    const { wrapper } = mountInput('2026-11-02', { required: true, max: '2026-12-01' })
    await openCalendar(wrapper)
    expect(popupButton('Clear')).toBeUndefined()
    expect(popupButton('Today')?.disabled).toBe(true)
  })

  it('does not pick days outside min and max', async () => {
    const { wrapper, value } = mountInput('2026-12-15', { min: '2026-12-10', max: '2026-12-20' })
    await openCalendar(wrapper)
    await click(day('2026-12-09'))
    await click(day('2026-12-21'))
    expect(value.value).toBe('2026-12-15')
    expect(wrapper.get('#d').attributes()).toMatchObject({ min: '2026-12-10', max: '2026-12-20' })
  })

  it('takes a typed date, and is empty until the year is complete', async () => {
    const { wrapper, value } = mountInput()
    await type(wrapper, 'month', '03')
    await type(wrapper, 'day', '16')
    await type(wrapper, 'year', '202')
    expect(value.value).toBe('')
    await type(wrapper, 'year', '6')
    expect(value.value).toBe('2026-03-16')
  })

  it('follows a value set by the parent', async () => {
    const { wrapper, value } = mountInput('2026-12-30')
    value.value = '2025-01-02'
    await flushPromises()
    expect(wrapper.text()).toContain('1/2/2025')
    value.value = ''
    await flushPromises()
    expect(wrapper.get<HTMLInputElement>('#d').element.value).toBe('')
  })

  it('can not be opened or typed into while disabled', async () => {
    const { wrapper, value } = mountInput('2026-12-30', { disabled: true })
    await openCalendar(wrapper)
    await type(wrapper, 'day', '11')
    expect(popup()).toBeNull()
    expect(value.value).toBe('2026-12-30')
  })

  it('is the native input on touch devices', async () => {
    vi.spyOn(window, 'matchMedia').mockImplementation(
      (query) =>
        ({
          matches: query === '(pointer: coarse)',
          addEventListener: vi.fn(),
          removeEventListener: vi.fn(),
        }) as unknown as MediaQueryList,
    )
    const { wrapper, value } = mountInput('2026-12-30', { required: true, min: '2026-12-01' })
    const input = wrapper.get<HTMLInputElement>('input#d')
    expect(input.attributes()).toMatchObject({ type: 'date', min: '2026-12-01', 'aria-label': 'Date' })
    expect(wrapper.find('.b-date-picker-trigger').exists()).toBe(false)
    await input.setValue('2026-12-16')
    expect(value.value).toBe('2026-12-16')
  })
})
