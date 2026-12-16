import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import type { AccountResponse, StatementResponse, StatementSuggestion } from '@/types/api'
import { createStatement, getStatementSuggestion, listStatements, updateStatement } from '@/api/statements'
import StatementsPanel from './StatementsPanel.vue'

vi.mock('@/api/statements')

const suggestionApi = vi.mocked(getStatementSuggestion)
const createApi = vi.mocked(createStatement)
const listApi = vi.mocked(listStatements)
const updateApi = vi.mocked(updateStatement)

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

function statement(overrides: Partial<StatementResponse> = {}): StatementResponse {
  return {
    id: 'stmt-1',
    accountId: ACCOUNT_ID,
    closingDate: '2026-10-15',
    dueDate: '2026-11-10',
    balance: 300,
    paid: 300,
    remaining: 0,
    status: 'PAID',
    ...overrides,
  }
}

function button(wrapper: VueWrapper, text: string) {
  const found = wrapper.findAll('button').find((b) => b.text() === text)
  if (!found) throw new Error(`"${text}" button not found`)
  return found
}

function addButton(wrapper: VueWrapper) {
  return button(wrapper, 'Add statement')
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

  describe('saving', () => {
    it('creates the statement with a numeric balance, closes the form and emits changed', async () => {
      suggestionApi.mockResolvedValue({ closingDate: '2026-11-15', dueDate: '2026-12-10', balance: 432.1 })
      createApi.mockResolvedValue(statement({ id: 'stmt-2', closingDate: '2026-11-15', balance: 500.25 }))
      const wrapper = mountPanel(false)
      await addButton(wrapper).trigger('click')
      await pickClosingDate(wrapper, '2026-11-15')
      await flushPromises()

      await input(wrapper, 'balance').setValue('500.25')
      await wrapper.find('form').trigger('submit')
      await flushPromises()

      expect(createApi).toHaveBeenCalledExactlyOnceWith(ACCOUNT_ID, {
        closingDate: '2026-11-15',
        dueDate: '2026-12-10',
        balance: 500.25,
      })
      expect(wrapper.find('form').exists()).toBe(false)
      expect(wrapper.emitted('changed')).toHaveLength(1)
      expect(listApi).not.toHaveBeenCalled()
    })

    it('saves the result of an = expression in the balance', async () => {
      suggestionApi.mockResolvedValue({ closingDate: '2026-11-15', dueDate: '2026-12-10', balance: 432.1 })
      createApi.mockResolvedValue(statement({ id: 'stmt-2', closingDate: '2026-11-15', balance: 323 }))
      const wrapper = mountPanel(false)
      await addButton(wrapper).trigger('click')
      await pickClosingDate(wrapper, '2026-11-15')
      await flushPromises()

      await input(wrapper, 'balance').setValue('=200+123')
      await input(wrapper, 'balance').trigger('blur')
      await wrapper.find('form').trigger('submit')
      await flushPromises()

      expect(createApi).toHaveBeenCalledExactlyOnceWith(ACCOUNT_ID, {
        closingDate: '2026-11-15',
        dueDate: '2026-12-10',
        balance: 323,
      })
    })

    it('does not save while the balance holds an invalid expression', async () => {
      suggestionApi.mockResolvedValue({ closingDate: '2026-11-15', dueDate: '2026-12-10', balance: 432.1 })
      const wrapper = mountPanel(false)
      await addButton(wrapper).trigger('click')
      await pickClosingDate(wrapper, '2026-11-15')
      await flushPromises()

      await input(wrapper, 'balance').setValue('=1/0')
      await input(wrapper, 'balance').trigger('blur')
      await wrapper.find('form').trigger('submit')
      await flushPromises()

      expect(wrapper.find('.invalid-feedback').text()).toBe('Invalid expression')
      expect(wrapper.find('[role="alert"]').text()).toBe('Statement balance is not a valid amount')
      expect(createApi).not.toHaveBeenCalled()
    })

    it('edits a statement from the history without requesting a suggestion', async () => {
      listApi.mockResolvedValue([statement()])
      updateApi.mockResolvedValue(statement({ closingDate: '2026-10-14', balance: 310 }))
      const wrapper = mountPanel(false)
      await button(wrapper, 'Statement history').trigger('click')
      await flushPromises()

      await button(wrapper, 'Edit').trigger('click')

      expect(wrapper.find('form h3').text()).toBe('Edit statement')
      expect(input(wrapper, 'closing').element.value).toBe('2026-10-15')
      expect(input(wrapper, 'due').element.value).toBe('2026-11-10')
      expect(input(wrapper, 'balance').element.value).toBe('300')

      await pickClosingDate(wrapper, '2026-10-14')
      await input(wrapper, 'balance').setValue('310')
      await wrapper.find('form').trigger('submit')
      await flushPromises()

      expect(suggestionApi).not.toHaveBeenCalled()
      expect(createApi).not.toHaveBeenCalled()
      expect(updateApi).toHaveBeenCalledExactlyOnceWith(ACCOUNT_ID, 'stmt-1', {
        closingDate: '2026-10-14',
        dueDate: '2026-11-10',
        balance: 310,
      })
      expect(wrapper.find('form').exists()).toBe(false)
      expect(listApi).toHaveBeenCalledTimes(2)
      expect(wrapper.emitted('changed')).toHaveLength(1)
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
