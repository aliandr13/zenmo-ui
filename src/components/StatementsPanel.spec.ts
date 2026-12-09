import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import type { AccountResponse, StatementSuggestion } from '@/types/api'
import { createStatement, getStatementSuggestion } from '@/api/statements'
import StatementsPanel from './StatementsPanel.vue'

vi.mock('@/api/statements')

const suggestionApi = vi.mocked(getStatementSuggestion)
const createApi = vi.mocked(createStatement)

const ACCOUNT_ID = 'acc-1'

function account(statementMissing: boolean): AccountResponse {
  return {
    id: ACCOUNT_ID,
    name: 'AmEx',
    type: 'CREDIT',
    currency: 'USD',
    creditLimit: 5000,
    currentBalance: 432.1,
    closingDay: 15,
    paymentDueDay: 10,
    archived: false,
    createdAt: '2026-01-01T00:00:00Z',
    lastStatement: null,
    statementMissing,
  }
}

/** A promise the test resolves itself, to control the order of overlapping responses. */
function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((r) => {
    resolve = r
  })
  return { promise, resolve }
}

function mountPanel(statementMissing: boolean): VueWrapper {
  return mount(StatementsPanel, { props: { account: account(statementMissing) } })
}

function addButton(wrapper: VueWrapper) {
  const button = wrapper.findAll('button').find((b) => b.text() === 'Add statement')
  if (!button) throw new Error('"Add statement" button not found')
  return button
}

function input(wrapper: VueWrapper, id: 'closing' | 'due' | 'balance') {
  return wrapper.find<HTMLInputElement>(`#stmt-${id}`)
}

/** Picks a closing date; `setValue` fires `input` (v-model) and then `change`, like the browser. */
async function pickClosingDate(wrapper: VueWrapper, date: string) {
  await input(wrapper, 'closing').setValue(date)
}

describe('StatementsPanel', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(2026, 11, 9, 12, 0))
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  describe('latest statement already entered', () => {
    it('"Add statement" opens an empty form without requesting a suggestion', async () => {
      const wrapper = mountPanel(false)
      await flushPromises()

      await addButton(wrapper).trigger('click')
      await flushPromises()

      expect(wrapper.find('form h3').text()).toBe('New statement')
      expect(input(wrapper, 'closing').element.value).toBe('')
      expect(input(wrapper, 'due').element.value).toBe('')
      expect(input(wrapper, 'balance').element.value).toBe('')
      expect(suggestionApi).not.toHaveBeenCalled()
    })

    it('picking a closing date prefills the due date and the balance', async () => {
      suggestionApi.mockResolvedValue({ closingDate: '2026-11-15', dueDate: '2026-12-10', balance: 432.1 })
      const wrapper = mountPanel(false)
      await addButton(wrapper).trigger('click')

      await pickClosingDate(wrapper, '2026-11-15')
      await flushPromises()

      expect(suggestionApi).toHaveBeenCalledExactlyOnceWith(ACCOUNT_ID, '2026-11-15')
      expect(input(wrapper, 'due').element.value).toBe('2026-12-10')
      expect(input(wrapper, 'balance').element.value).toBe('432.1')
    })

    it('a future closing date requests no suggestion', async () => {
      const wrapper = mountPanel(false)
      await addButton(wrapper).trigger('click')

      await pickClosingDate(wrapper, '2026-12-20')
      await flushPromises()

      expect(suggestionApi).not.toHaveBeenCalled()
    })

    it('ignores the response for a closing date the user has changed since', async () => {
      const first = deferred<StatementSuggestion>()
      const second = deferred<StatementSuggestion>()
      suggestionApi.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise)
      const wrapper = mountPanel(false)
      await addButton(wrapper).trigger('click')

      await pickClosingDate(wrapper, '2026-11-15')
      await pickClosingDate(wrapper, '2026-11-16')
      first.resolve({ closingDate: '2026-11-15', dueDate: '2026-12-10', balance: 1 })
      await flushPromises()

      expect(input(wrapper, 'due').element.value).toBe('')
      expect(input(wrapper, 'balance').element.value).toBe('')

      second.resolve({ closingDate: '2026-11-16', dueDate: '2026-12-11', balance: 2 })
      await flushPromises()

      expect(input(wrapper, 'due').element.value).toBe('2026-12-11')
      expect(input(wrapper, 'balance').element.value).toBe('2')
    })

    it('rejects a due date before the closing date without saving', async () => {
      suggestionApi.mockResolvedValue({ closingDate: '2026-11-15', dueDate: '2026-12-10', balance: 432.1 })
      const wrapper = mountPanel(false)
      await addButton(wrapper).trigger('click')
      await pickClosingDate(wrapper, '2026-11-15')
      await flushPromises()

      await input(wrapper, 'due').setValue('2026-11-10')
      await wrapper.find('form').trigger('submit')
      await flushPromises()

      expect(wrapper.find('[role="alert"]').text()).toBe('Due date must not be before the closing date')
      expect(createApi).not.toHaveBeenCalled()
    })
  })

  describe('latest statement missing', () => {
    it('shows the missing closing date and opens the form prefilled', async () => {
      suggestionApi.mockResolvedValue({ closingDate: '2026-11-15', dueDate: '2026-12-10', balance: 432.1 })
      const wrapper = mountPanel(true)
      await flushPromises()

      expect(suggestionApi).toHaveBeenCalledExactlyOnceWith(ACCOUNT_ID)
      expect(wrapper.find('[role="status"]').text()).toMatch(/^Statement closed .+ is not entered yet\./)

      await addButton(wrapper).trigger('click')
      await flushPromises()

      expect(input(wrapper, 'closing').element.value).toBe('2026-11-15')
      expect(input(wrapper, 'due').element.value).toBe('2026-12-10')
      expect(input(wrapper, 'balance').element.value).toBe('432.1')
      expect(suggestionApi).toHaveBeenCalledTimes(1)
    })
  })
})
