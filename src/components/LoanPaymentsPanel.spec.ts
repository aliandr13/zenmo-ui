import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { setDate } from '@/test/dateInput'
import type { AccountResponse, CategoryResponse, LoanPaymentResponse } from '@/types/api'
import { createLoanPayment, deleteLoanPayment, listLoanPayments, updateLoanPayment } from '@/api/loanPayments'
import LoanPaymentsPanel from './LoanPaymentsPanel.vue'

vi.mock('@/api/loanPayments')

const listApi = vi.mocked(listLoanPayments)
const createApi = vi.mocked(createLoanPayment)
const updateApi = vi.mocked(updateLoanPayment)
const deleteApi = vi.mocked(deleteLoanPayment)

const LOAN_ID = 'loan-1'

const LOAN: AccountResponse = {
  id: LOAN_ID,
  name: 'Car loan',
  type: 'LOAN',
  currency: 'USD',
  currentBalance: -3929.93,
  paymentDueDay: 16,
  archived: false,
  createdAt: '2024-03-16T00:00:00Z',
  loanAmount: 32159.3,
  loanStartDate: '2024-03-16',
  monthlyPayment: 545.86,
  loanPrincipalPaid: 28229.37,
  loanInterestPaid: 2746.42,
}

function other(id: string, name: string, overrides: Partial<AccountResponse> = {}): AccountResponse {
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
  LOAN,
  other('chase', 'Chase'),
  other('boa', 'BoA'),
  other('old', 'Old checking', { archived: true }),
  other('eur', 'Euro account', { currency: 'EUR' }),
  other('loan-2', 'Home loan', { type: 'LOAN' }),
]

const CATEGORIES: CategoryResponse[] = [
  { id: 'cat-int', name: 'Interest', createdAt: '2026-01-01T00:00:00Z' },
  { id: 'cat-car', name: 'Car', createdAt: '2026-01-01T00:00:00Z' },
]

function payment(overrides: Partial<LoanPaymentResponse> = {}): LoanPaymentResponse {
  return {
    id: 'pay-1',
    accountId: LOAN_ID,
    paymentDate: '2026-11-16',
    postDate: '2026-11-17',
    status: 'POSTED',
    total: 545.86,
    interest: 25.12,
    principal: 520.74,
    remaining: 3929.93,
    paidPercent: 87.78,
    fromAccountId: null,
    transferId: null,
    interestCategoryId: null,
    incomplete: false,
    createdAt: '2026-11-16T12:00:00Z',
    ...overrides,
  }
}

function mountPanel(props: Partial<InstanceType<typeof LoanPaymentsPanel>['$props']> = {}): VueWrapper {
  return mount(LoanPaymentsPanel, {
    props: { account: LOAN, accounts: ACCOUNTS, categories: CATEGORIES, ...props },
  })
}

function button(wrapper: VueWrapper, text: string) {
  const found = wrapper.findAll('button').find((b) => b.text() === text)
  if (!found) throw new Error(`"${text}" button not found`)
  return found
}

async function setAmount(wrapper: VueWrapper, id: 'total' | 'interest', text: string) {
  const el = wrapper.get(`#loan-pay-${id}`)
  await el.setValue(text)
  await el.trigger('blur')
}

function rows(wrapper: VueWrapper) {
  return wrapper.findAll('table.loan-payment-table tbody tr').map((tr) => tr.findAll('td').map((td) => td.text()))
}

describe('LoanPaymentsPanel', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(2026, 11, 16, 12))
    listApi.mockReset()
    createApi.mockReset()
    updateApi.mockReset()
    deleteApi.mockReset()
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  describe('history', () => {
    it('lists the payments with total, interest, principal, remaining, paid % and the paying account', async () => {
      listApi.mockResolvedValue([
        payment({ id: 'pay-2', paymentDate: '2026-12-15', status: 'PENDING', postDate: null, fromAccountId: 'chase' }),
        payment(),
      ])
      const wrapper = mountPanel()
      await flushPromises()

      expect(listApi).toHaveBeenCalledWith(LOAN_ID)
      const [pending, posted] = rows(wrapper)
      expect(pending![0]).toContain('PENDING')
      expect(pending![6]).toBe('Chase')
      expect(posted!.slice(0, 7)).toEqual(['Nov 16', '$545.86', '$25.12', '$520.74', '$3,929.93', '87.78%', '—'])
    })

    it('shows the posted totals from the account', async () => {
      listApi.mockResolvedValue([payment()])
      const wrapper = mountPanel()
      await flushPromises()

      const foot = wrapper.get('tfoot').text()
      expect(foot).toContain('$2,746.42')
      expect(foot).toContain('$28,229.37')
    })

    it('reports the newest payment date (null without payments) whenever the history loads', async () => {
      listApi.mockResolvedValue([payment({ id: 'pay-2', paymentDate: '2026-12-13' }), payment()])
      const wrapper = mountPanel()
      await flushPromises()
      expect(wrapper.emitted('last-payment-date')).toEqual([['2026-12-13']])

      listApi.mockResolvedValue([])
      await wrapper.setProps({ account: { ...LOAN, id: 'loan-2' } })
      await flushPromises()
      expect(wrapper.emitted('last-payment-date')?.[1]).toEqual([null])
    })

    it('says when there are no payments yet', async () => {
      listApi.mockResolvedValue([])
      const wrapper = mountPanel()
      await flushPromises()

      expect(wrapper.text()).toContain('No payments yet.')
    })

    it('offers only Delete for an incomplete payment (its paying account was deleted)', async () => {
      listApi.mockResolvedValue([payment({ incomplete: true, transferId: 't-1' })])
      const wrapper = mountPanel()
      await flushPromises()

      const row = wrapper.get('table.loan-payment-table tbody tr')
      expect(row.text()).toContain('Deleted account')
      expect(row.findAll('button').map((b) => b.text())).toEqual(['Delete'])
    })
  })

  describe('add', () => {
    it('prefills the total from the monthly payment and the paying account and category last used', async () => {
      listApi.mockResolvedValue([
        payment({ id: 'pay-2', fromAccountId: 'boa', interestCategoryId: 'cat-int' }),
        payment(),
      ])
      const wrapper = mountPanel()
      await flushPromises()

      await button(wrapper, 'Add payment').trigger('click')

      expect(wrapper.get<HTMLInputElement>('#loan-pay-date').element.value).toBe('2026-12-16')
      expect(wrapper.get<HTMLInputElement>('#loan-pay-total').element.value).toBe('545.86')
      expect(wrapper.get<HTMLInputElement>('#loan-pay-pending').element.checked).toBe(true)
      expect(wrapper.find('#loan-pay-post-date').exists()).toBe(false)
      expect(wrapper.get<HTMLSelectElement>('#loan-pay-from').element.value).toBe('boa')
      expect(wrapper.get<HTMLSelectElement>('#loan-pay-category').element.value).toBe('cat-int')
    })

    it('defaults the paying account to a checking account when none was used yet', async () => {
      listApi.mockResolvedValue([payment()])
      const wrapper = mountPanel()
      await flushPromises()

      await button(wrapper, 'Add payment').trigger('click')

      // BoA sorts before Chase.
      expect(wrapper.get<HTMLSelectElement>('#loan-pay-from').element.value).toBe('boa')
    })

    it('offers only active, non-loan accounts in the loan currency to pay from', async () => {
      listApi.mockResolvedValue([])
      const wrapper = mountPanel()
      await flushPromises()

      await button(wrapper, 'Add payment').trigger('click')

      const options = wrapper.findAll('#loan-pay-from option').map((o) => o.text())
      expect(options).toEqual(['None (already in the paying account)', 'Checking - BoA', 'Checking - Chase'])
    })

    it('shows the principal live as total − interest', async () => {
      listApi.mockResolvedValue([])
      const wrapper = mountPanel()
      await flushPromises()
      await button(wrapper, 'Add payment').trigger('click')

      await setAmount(wrapper, 'interest', '25.12')

      expect(wrapper.get('[data-testid="loan-pay-principal"]').text()).toBe('$520.74')
    })

    it('creates a pending payment without a post date, reloads the history and emits changed', async () => {
      listApi.mockResolvedValue([])
      const created = payment({ status: 'PENDING', postDate: null })
      createApi.mockResolvedValue(created)
      const wrapper = mountPanel()
      await flushPromises()
      await button(wrapper, 'Add payment').trigger('click')

      await setAmount(wrapper, 'interest', '25.12')
      await wrapper.get('#loan-pay-from').setValue('chase')
      listApi.mockResolvedValue([created])
      await wrapper.get('form').trigger('submit')
      await flushPromises()

      expect(createApi).toHaveBeenCalledWith(LOAN_ID, {
        paymentDate: '2026-12-16',
        postDate: null,
        status: 'PENDING',
        total: 545.86,
        interest: 25.12,
        fromAccountId: 'chase',
        interestCategoryId: undefined,
      })
      expect(wrapper.find('form').exists()).toBe(false)
      expect(rows(wrapper)).toHaveLength(1)
      expect(wrapper.emitted('changed')).toHaveLength(1)
    })

    it('sends a posted payment with its post date, and no paying account for a past one', async () => {
      listApi.mockResolvedValue([])
      createApi.mockResolvedValue(payment())
      const wrapper = mountPanel()
      await flushPromises()
      await button(wrapper, 'Add payment').trigger('click')

      await setDate(wrapper, 'loan-pay-date', '2026-11-16')
      await wrapper.get('#loan-pay-posted').setValue(true)
      expect(wrapper.get<HTMLInputElement>('#loan-pay-post-date').element.value).toBe('2026-12-16')
      await setDate(wrapper, 'loan-pay-post-date', '2026-11-17')
      await setAmount(wrapper, 'interest', '0')
      await wrapper.get('#loan-pay-from').setValue('')
      await wrapper.get('form').trigger('submit')
      await flushPromises()

      expect(createApi).toHaveBeenCalledWith(
        LOAN_ID,
        expect.objectContaining({
          paymentDate: '2026-11-16',
          postDate: '2026-11-17',
          status: 'POSTED',
          interest: 0,
          fromAccountId: undefined,
        }),
      )
    })

    it.each([
      [{ interest: '' }, 'Interest is required'],
      [{ interest: '600' }, 'Interest must not be more than the total'],
      [{ interest: '-1' }, 'Interest must not be negative'],
      [{ total: '0', interest: '0' }, 'Total must be more than 0'],
      [{ total: '', interest: '0' }, 'Total is required'],
      [{ date: '2024-03-15', interest: '0' }, 'Payment date must not be before the loan start'],
      [{ posted: '2026-12-15', interest: '0' }, 'Posted date must not be before the payment date'],
    ])('rejects %o: %s', async (values, message) => {
      listApi.mockResolvedValue([])
      const wrapper = mountPanel()
      await flushPromises()
      await button(wrapper, 'Add payment').trigger('click')

      const v = values as { total?: string; interest?: string; date?: string; posted?: string }
      if (v.date) await setDate(wrapper, 'loan-pay-date', v.date)
      if (v.total != null) await setAmount(wrapper, 'total', v.total)
      if (v.interest != null) await setAmount(wrapper, 'interest', v.interest)
      if (v.posted) {
        await wrapper.get('#loan-pay-posted').setValue(true)
        await setDate(wrapper, 'loan-pay-post-date', v.posted)
      }
      await wrapper.get('form').trigger('submit')
      await flushPromises()

      expect(wrapper.get('[role="alert"]').text()).toContain(message)
      expect(createApi).not.toHaveBeenCalled()
    })

    it("shows the server's message inline and keeps the form open", async () => {
      listApi.mockResolvedValue([])
      createApi.mockRejectedValue(new Error('Principal 545.86 is more than the remaining loan amount 100.00'))
      const wrapper = mountPanel()
      await flushPromises()
      await button(wrapper, 'Add payment').trigger('click')

      await setAmount(wrapper, 'interest', '0')
      await wrapper.get('form').trigger('submit')
      await flushPromises()

      expect(wrapper.get('[role="alert"]').text()).toBe(
        'Principal 545.86 is more than the remaining loan amount 100.00',
      )
      expect(wrapper.find('form').exists()).toBe(true)
      expect(wrapper.emitted('changed')).toBeUndefined()
    })
  })

  describe('edit and delete', () => {
    it('edits a payment with a PUT of all its fields', async () => {
      listApi.mockResolvedValue([
        payment({ status: 'PENDING', postDate: null, fromAccountId: 'chase', interestCategoryId: 'cat-int' }),
      ])
      updateApi.mockResolvedValue(payment())
      const wrapper = mountPanel()
      await flushPromises()

      await button(wrapper, 'Edit').trigger('click')
      expect(wrapper.get<HTMLInputElement>('#loan-pay-interest').element.value).toBe('25.12')
      await wrapper.get('#loan-pay-posted').setValue(true)
      await wrapper.get('form').trigger('submit')
      await flushPromises()

      expect(updateApi).toHaveBeenCalledWith(LOAN_ID, 'pay-1', {
        paymentDate: '2026-11-16',
        postDate: '2026-12-16',
        status: 'POSTED',
        total: 545.86,
        interest: 25.12,
        fromAccountId: 'chase',
        interestCategoryId: 'cat-int',
      })
      expect(wrapper.emitted('changed')).toHaveLength(1)
    })

    it('deletes a payment after the confirmation', async () => {
      listApi.mockResolvedValue([payment()])
      deleteApi.mockResolvedValue()
      const wrapper = mountPanel()
      await flushPromises()

      await button(wrapper, 'Delete').trigger('click')
      expect(deleteApi).not.toHaveBeenCalled()
      listApi.mockResolvedValue([])
      await button(wrapper, 'Yes').trigger('click')
      await flushPromises()

      expect(deleteApi).toHaveBeenCalledWith(LOAN_ID, 'pay-1')
      expect(wrapper.text()).toContain('No payments yet.')
      expect(wrapper.emitted('changed')).toHaveLength(1)
    })

    it('opens the payment of an edit request once the history has loaded', async () => {
      listApi.mockResolvedValue([payment({ id: 'pay-2', paymentDate: '2026-12-15' }), payment()])
      const wrapper = mountPanel({ editRequest: { paymentId: 'pay-1' } })
      await flushPromises()

      expect(wrapper.get('form h4').text()).toBe('Edit payment')
      expect(wrapper.get<HTMLInputElement>('#loan-pay-date').element.value).toBe('2026-11-16')
    })

    it('drops an edit request whose history load failed, so a later reload does not open it', async () => {
      listApi.mockRejectedValue(new Error('Please retry'))
      const wrapper = mountPanel({ editRequest: { paymentId: 'pay-1' } })
      await flushPromises()
      expect(wrapper.text()).toContain('Please retry')

      // The same loan reloaded, e.g. after a transaction was saved on the page.
      listApi.mockResolvedValue([payment()])
      await wrapper.setProps({ account: { ...LOAN } })
      await flushPromises()

      expect(rows(wrapper)).toHaveLength(1)
      expect(wrapper.find('form').exists()).toBe(false)
    })

    it('opens a later edit request at once, and says when the payment is gone', async () => {
      listApi.mockResolvedValue([payment()])
      const wrapper = mountPanel()
      await flushPromises()

      await wrapper.setProps({ editRequest: { paymentId: 'pay-1' } })
      expect(wrapper.find('form').exists()).toBe(true)

      await wrapper.setProps({ editRequest: { paymentId: 'missing' } })
      expect(wrapper.text()).toContain('This loan payment no longer exists.')
    })
  })
})
