import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import type { AccountResponse, BillResponse } from '@/types/api'
import { listAccounts } from '@/api/accounts'
import { createBill, deleteBill, listBills, updateBill } from '@/api/bills'
import BillsView from './BillsView.vue'

vi.mock('@/api/accounts')
vi.mock('@/api/bills')

const accountsApi = vi.mocked(listAccounts)
const listApi = vi.mocked(listBills)
const createApi = vi.mocked(createBill)
const updateApi = vi.mocked(updateBill)
const deleteApi = vi.mocked(deleteBill)

function account(id: string, name: string, overrides: Partial<AccountResponse> = {}): AccountResponse {
  return {
    id,
    name,
    type: 'CHECKING',
    currency: 'USD',
    currentBalance: 1000,
    archived: false,
    createdAt: '2026-01-01T00:00:00Z',
    ...overrides,
  }
}

const ACCOUNTS: AccountResponse[] = [
  account('chase', 'Chase'),
  account('amex', 'AmEx', { type: 'CREDIT' }),
  account('old', 'Old checking', { archived: true }),
  account('euro', 'Euro account', { currency: 'eur' }), // lower-case until #40
  account('car', 'Car loan', { type: 'LOAN' }),
]

function bill(id: string, name: string, nextDueDate: string, overrides: Partial<BillResponse> = {}): BillResponse {
  return {
    id,
    name,
    dueDay: Number(nextDueDate.slice(8)),
    expectedAmount: 80,
    currency: 'USD',
    accountId: null,
    nextDueDate,
    status: 'DUE',
    paidThisCycle: 0,
    lastPaidDate: null,
    createdAt: '2026-01-01T00:00:00Z',
    ...overrides,
  }
}

// Today is Dec 16, 2026 (fake timers): next due dates are today or later, as the server computes them.
const RENT = bill('rent', 'Rent', '2027-01-01', { dueDay: 1, expectedAmount: 1500, accountId: 'chase' })
const PHONE = bill('phone', 'Phone', '2026-12-18', { accountId: 'old' })
const GYM = bill('gym', 'gym', '2026-12-16')

/** Renders the delete modal inline while open (the real one teleports to the body behind a transition). */
const ModalStub = {
  props: ['modelValue'],
  emits: ['update:modelValue'],
  template: `<div v-if="modelValue" class="modal-stub"><slot /><slot name="footer" :hide="() => $emit('update:modelValue', false)" /></div>`,
}

async function mountView(bills: BillResponse[] = [RENT, PHONE, GYM]): Promise<VueWrapper> {
  // The API returns name order.
  listApi.mockResolvedValue([...bills].sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' })))
  const wrapper = mount(BillsView, { global: { stubs: { BModal: ModalStub } } })
  await flushPromises()
  return wrapper
}

function rows(wrapper: VueWrapper) {
  return wrapper.findAll('table.bill-table tbody tr').map((tr) => tr.findAll('td').map((td) => td.text()))
}

function button(wrapper: VueWrapper, text: string) {
  const found = wrapper.findAll('button').find((b) => b.text() === text)
  if (!found) throw new Error(`"${text}" button not found`)
  return found
}

function accountOptions(wrapper: VueWrapper) {
  return wrapper.findAll('#bill-account option').map((o) => o.text())
}

async function openRow(wrapper: VueWrapper, name: string) {
  const row = wrapper.findAll('table.bill-table tbody tr').find((tr) => tr.find('td').text() === name)!
  await row.trigger('click')
}

async function fillForm(
  wrapper: VueWrapper,
  values: { name?: string; dueDay?: string; amount?: string; account?: string; currency?: string },
) {
  if (values.name != null) await wrapper.get('#bill-name').setValue(values.name)
  if (values.dueDay != null) await wrapper.get('#bill-due-day').setValue(values.dueDay)
  if (values.amount != null) {
    await wrapper.get('#bill-amount').setValue(values.amount)
    await wrapper.get('#bill-amount').trigger('blur')
  }
  if (values.account != null) await wrapper.get('#bill-account').setValue(values.account)
  if (values.currency != null) await wrapper.get('#bill-currency').setValue(values.currency)
}

async function save(wrapper: VueWrapper) {
  await wrapper.get('form.bill-form').trigger('submit')
  await flushPromises()
}

describe('BillsView', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(2026, 11, 16, 12))
    localStorage.clear()
    accountsApi.mockReset()
    listApi.mockReset()
    createApi.mockReset()
    updateApi.mockReset()
    deleteApi.mockReset()
    accountsApi.mockResolvedValue(ACCOUNTS)
    createApi.mockImplementation(async (body) => bill('new', body.name, '2026-12-20', { ...body, accountId: null }))
    updateApi.mockImplementation(async (id, body) => bill(id, body.name, '2026-12-20', { ...body, accountId: null }))
    deleteApi.mockResolvedValue(undefined)
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  describe('table', () => {
    it('lists the bills by next due date with amount and paying account', async () => {
      const wrapper = await mountView()

      expect(rows(wrapper)).toEqual([
        ['gym', 'December 16', 'Due', '$80.00', '—'],
        ['Phone', 'December 18', 'Due', '$80.00', 'Old checking (archived)'],
        ['Rent', 'January 1', 'Due', '$1,500.00', 'Chase'],
      ])
    })

    it('shows the paid state and puts paid bills after unpaid ones', async () => {
      const wrapper = await mountView([
        RENT,
        bill('phone', 'Phone', '2027-01-18', {
          status: 'PAID',
          paidThisCycle: 75.5,
          lastPaidDate: '2026-12-10',
        }),
        // An amount shows only next to Paid: next to Overdue it would read as the amount overdue.
        bill('water', 'Water', '2026-12-10', { status: 'OVERDUE', paidThisCycle: 40, lastPaidDate: '2026-11-08' }),
      ])

      expect(rows(wrapper).map((r) => r.slice(0, 3))).toEqual([
        ['Water', 'December 10', 'Overdue'],
        ['Rent', 'January 1', 'Due'],
        ['Phone', 'January 18', 'Paid$75.50'], // badge + amount (spaced by margin)
      ])
      expect(wrapper.findAll('.bill-paid').map((e) => e.text())).toEqual(['$75.50'])
      const cells = wrapper.findAll('table.bill-table tbody tr td')
      const status = wrapper.findAll('td.bill-status')
      expect(status[0]!.get('.badge').classes()).toContain('text-bg-danger')
      expect(status[0]!.attributes('title')).toBe('Last paid November 8')
      expect(status[1]!.attributes('title')).toBe('No payment linked yet')
      expect(status[2]!.get('.badge').classes()).toContain('text-bg-success')
      expect(cells[1]!.classes()).toContain('text-danger') // overdue date
      // A paid bill's date is next month's: no urgency colour.
      const paidDue = wrapper.findAll('table.bill-table tbody tr')[2]!.findAll('td')[1]!
      expect(paidDue.classes()).toEqual([])
    })

    it('colours the due date by urgency and tells the days left', async () => {
      const wrapper = await mountView()

      const due = wrapper.findAll('table.bill-table tbody tr td:nth-child(2)')
      expect(due[0]!.classes()).toContain('text-danger')
      expect(due[0]!.attributes('title')).toBe('Today · day 16 of each month')
      expect(due[2]!.classes()).not.toContain('text-danger')
    })

    it('shows — for a deleted paying account', async () => {
      const wrapper = await mountView([bill('b', 'Water', '2026-12-20', { accountId: 'deleted' })])

      expect(rows(wrapper)[0]![4]).toBe('—')
    })

    it('shows an empty state with an Add bill button', async () => {
      const wrapper = await mountView([])

      expect(wrapper.get('.bills-empty').text()).toContain('No bills yet')
      await wrapper.get('.bills-empty button').trigger('click')
      expect(wrapper.find('#bill-form').exists()).toBe(true)
    })

    it('shows a load error', async () => {
      listApi.mockRejectedValue(new Error('Please retry'))
      const wrapper = mount(BillsView)
      await flushPromises()

      expect(wrapper.text()).toContain('Please retry')
    })
  })

  describe('add', () => {
    it('creates a bill and reloads the list', async () => {
      const wrapper = await mountView()
      await button(wrapper, 'Add bill').trigger('click')
      await fillForm(wrapper, { name: '  Internet ', dueDay: '31', amount: '=50+9.99' })
      await save(wrapper)

      expect(createApi).toHaveBeenCalledWith({
        name: 'Internet',
        dueDay: 31,
        expectedAmount: 59.99,
        currency: 'USD',
        accountId: null,
      })
      expect(listApi).toHaveBeenCalledTimes(2)
      expect(wrapper.find('#bill-form').exists()).toBe(false)
    })

    it("sets the currency to the paying account's and locks it", async () => {
      const wrapper = await mountView()
      await button(wrapper, 'Add bill').trigger('click')
      await fillForm(wrapper, { name: 'Netflix', dueDay: '3', amount: '12', account: 'euro' })

      const currency = wrapper.get<HTMLInputElement>('#bill-currency')
      expect(currency.element.value).toBe('EUR')
      expect(currency.attributes('disabled')).toBeDefined()

      await save(wrapper)
      expect(createApi).toHaveBeenCalledWith(expect.objectContaining({ currency: 'EUR', accountId: 'euro' }))
    })

    it('defaults the currency to the last one saved', async () => {
      const wrapper = await mountView()
      await button(wrapper, 'Add bill').trigger('click')
      await fillForm(wrapper, { name: 'Rent abroad', dueDay: '1', amount: '900', currency: 'chf' })
      await save(wrapper)
      expect(createApi).toHaveBeenCalledWith(expect.objectContaining({ currency: 'CHF' }))

      await button(wrapper, 'Add bill').trigger('click')
      expect(wrapper.get<HTMLInputElement>('#bill-currency').element.value).toBe('CHF')
    })

    it("defaults the currency to the accounts' most common one", async () => {
      accountsApi.mockResolvedValue([
        account('e1', 'E1', { currency: 'EUR' }),
        account('e2', 'E2', { currency: 'eur' }),
        account('u', 'U'),
      ])
      const wrapper = await mountView()
      await button(wrapper, 'Add bill').trigger('click')

      expect(wrapper.get<HTMLInputElement>('#bill-currency').element.value).toBe('EUR')
    })

    it('offers neither loans nor archived accounts', async () => {
      const wrapper = await mountView()
      await button(wrapper, 'Add bill').trigger('click')

      expect(accountOptions(wrapper)).toEqual(['None', 'AmEx - Credit', 'Chase - Checking', 'Euro account - Checking'])
    })
  })

  describe('validation', () => {
    it.each([
      [{ name: ' ', dueDay: '5', amount: '10' }, 'Name is required'],
      [{ name: 'Water', dueDay: '', amount: '10' }, 'Due day must be a whole number from 1 to 31'],
      [{ name: 'Water', dueDay: '32', amount: '10' }, 'Due day must be a whole number from 1 to 31'],
      [{ name: 'Water', dueDay: '0', amount: '10' }, 'Due day must be a whole number from 1 to 31'],
      [{ name: 'Water', dueDay: '5', amount: '' }, 'Expected amount is required'],
      [{ name: 'Water', dueDay: '5', amount: '0' }, 'Expected amount must be greater than 0'],
      [{ name: 'Water', dueDay: '5', amount: '=1+' }, 'Expected amount is not a valid number'],
      [{ name: 'Water', dueDay: '5', amount: '10', currency: 'US' }, 'Currency must be 3 letters, e.g. USD'],
    ])('rejects %o with "%s" before calling the API', async (values, message) => {
      const wrapper = await mountView()
      await button(wrapper, 'Add bill').trigger('click')
      await fillForm(wrapper, values)
      await save(wrapper)

      expect(createApi).not.toHaveBeenCalled()
      expect(wrapper.get('#bill-form').text()).toContain(message)
    })

    it.each([
      ['Bill with this name already exists'],
      ['A loan cannot pay a bill'],
      ["Bill currency must match the paying account's currency"],
    ])('shows the server error "%s" in the form', async (message) => {
      createApi.mockRejectedValue(new Error(message))
      const wrapper = await mountView()
      await button(wrapper, 'Add bill').trigger('click')
      await fillForm(wrapper, { name: 'Rent', dueDay: '1', amount: '100' })
      await save(wrapper)

      expect(wrapper.get('#bill-form').text()).toContain(message)
    })
  })

  describe('edit', () => {
    it('prefills the form and sends every field back', async () => {
      const wrapper = await mountView()
      await openRow(wrapper, 'Rent')

      expect(wrapper.get<HTMLInputElement>('#bill-name').element.value).toBe('Rent')
      expect(wrapper.get<HTMLSelectElement>('#bill-account').element.value).toBe('chase')
      await fillForm(wrapper, { amount: '1550' })
      await save(wrapper)

      expect(updateApi).toHaveBeenCalledWith('rent', {
        name: 'Rent',
        dueDay: 1,
        expectedAmount: 1550,
        currency: 'USD',
        accountId: 'chase',
      })
    })

    it('sends accountId null when the paying account is cleared, and unlocks the currency', async () => {
      const wrapper = await mountView()
      await openRow(wrapper, 'Rent')
      await fillForm(wrapper, { account: '' })

      expect(wrapper.get('#bill-currency').attributes('disabled')).toBeUndefined()
      await save(wrapper)
      expect(updateApi).toHaveBeenCalledWith('rent', expect.objectContaining({ accountId: null }))
    })

    it("keeps the bill's own archived account among the choices", async () => {
      const wrapper = await mountView()
      await openRow(wrapper, 'Phone')

      expect(accountOptions(wrapper)).toContain('Old checking - Checking (archived)')
      expect(wrapper.get<HTMLSelectElement>('#bill-account').element.value).toBe('old')
      await save(wrapper)
      expect(updateApi).toHaveBeenCalledWith('phone', expect.objectContaining({ accountId: 'old' }))
    })

    it('does not offer an archived account to another bill', async () => {
      const wrapper = await mountView()
      await openRow(wrapper, 'Rent')

      expect(accountOptions(wrapper)).not.toContain('Old checking - Checking (archived)')
    })

    it('shows a 404 when the bill was deleted meanwhile', async () => {
      updateApi.mockRejectedValue(new Error('Bill not found'))
      const wrapper = await mountView()
      await openRow(wrapper, 'gym')
      await save(wrapper)

      expect(wrapper.get('#bill-form').text()).toContain('Bill not found')
    })
  })

  describe('delete', () => {
    it('deletes after confirmation and reloads the list', async () => {
      const wrapper = await mountView()
      await openRow(wrapper, 'Rent')
      await button(wrapper, 'Delete').trigger('click')
      expect(deleteApi).not.toHaveBeenCalled()
      const modal = wrapper.get('.modal-stub')
      expect(modal.text()).toContain('Rent')

      await modal
        .findAll('button')
        .find((b) => b.text() === 'Delete')!
        .trigger('click')
      await flushPromises()

      expect(deleteApi).toHaveBeenCalledWith('rent')
      expect(listApi).toHaveBeenCalledTimes(2)
      expect(wrapper.find('#bill-form').exists()).toBe(false)
      expect(wrapper.find('.modal-stub').exists()).toBe(false)
    })

    it('shows a delete failure in the modal', async () => {
      deleteApi.mockRejectedValue(new Error('Please retry'))
      const wrapper = await mountView()
      await openRow(wrapper, 'Rent')
      await button(wrapper, 'Delete').trigger('click')
      const modal = wrapper.get('.modal-stub')
      await modal
        .findAll('button')
        .find((b) => b.text() === 'Delete')!
        .trigger('click')
      await flushPromises()

      expect(wrapper.get('.modal-stub').text()).toContain('Please retry')
    })
  })
})
