import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import type { AccountResponse, PageTxnResponse, TxnResponse } from '@/types/api'
import { listAccounts } from '@/api/accounts'
import { listCategories } from '@/api/categories'
import { createTransaction, listTransactions, updateTransaction } from '@/api/transactions'
import { createTransfer } from '@/api/transfers'
import { formatDayHeader } from '@/composables/useAccountTableFormatters'
import TransactionsView from './TransactionsView.vue'

vi.mock('@/api/accounts')
vi.mock('@/api/categories')
vi.mock('@/api/transactions')
vi.mock('@/api/transfers')
vi.mock('vue-router', () => ({
  useRoute: () => ({ query: {} }),
  useRouter: () => ({ replace: vi.fn() }),
}))

const accountsApi = vi.mocked(listAccounts)
const categoriesApi = vi.mocked(listCategories)
const txnsApi = vi.mocked(listTransactions)

const ACCOUNTS: AccountResponse[] = [
  {
    id: 'amex',
    name: 'AmEx',
    type: 'CREDIT',
    currency: 'USD',
    creditLimit: 5000,
    currentBalance: -57.5,
    closingDay: 15,
    paymentDueDay: 10,
    archived: false,
    createdAt: '2026-01-01T00:00:00Z',
    lastStatement: null,
    statementMissing: false,
  },
  {
    id: 'chase',
    name: 'Chase',
    type: 'CHECKING',
    currency: 'USD',
    currentBalance: 1200,
    archived: false,
    createdAt: '2026-01-01T00:00:00Z',
    lastStatement: null,
    statementMissing: false,
  },
]

function txn(id: string, transactionDate: string, overrides: Partial<TxnResponse> = {}): TxnResponse {
  return {
    id,
    accountId: 'amex',
    transactionDate,
    postDate: transactionDate,
    amount: -10,
    currency: 'USD',
    description: id,
    status: 'POSTED',
    createdAt: `${transactionDate}T12:00:00Z`,
    ...overrides,
  }
}

function page(content: TxnResponse[], number = 0, totalPages = 1): PageTxnResponse {
  return {
    content,
    totalElements: totalPages * 20,
    totalPages,
    size: 20,
    number,
    first: number === 0,
    last: number === totalPages - 1,
    empty: content.length === 0,
  }
}

async function mountView() {
  const wrapper = mount(TransactionsView, { global: { stubs: { AccountSummaryCard: true } } })
  await flushPromises()
  return wrapper
}

/** Each day as `[header, descriptions of its rows]`, in table order. */
function days(wrapper: Awaited<ReturnType<typeof mountView>>) {
  return wrapper
    .findAll('table tbody')
    .map((tbody) => [
      tbody.get('tr.txn-day-header th').text(),
      tbody.findAll('tr.txn-table-row').map((tr) => tr.findAll('td')[5].text()),
    ])
}

describe('TransactionsView — list grouped by date (#19)', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(2026, 11, 15, 12))
    accountsApi.mockResolvedValue(ACCOUNTS)
    categoriesApi.mockResolvedValue([])
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('puts each row under the header of its day, newest first, in one tbody per day', async () => {
    txnsApi.mockResolvedValue(
      page([
        txn('Coffee', '2026-12-14'),
        txn('Salary', '2026-12-14', { accountId: 'chase', amount: 1200 }),
        txn('Lunch', '2026-12-13'),
        txn('Gift', '2025-11-28'),
      ]),
    )
    const wrapper = await mountView()

    expect(days(wrapper)).toEqual([
      [formatDayHeader('2026-12-14'), ['Coffee', 'Salary']],
      [formatDayHeader('2026-12-13'), ['Lunch']],
      [formatDayHeader('2025-11-28'), ['Gift']],
    ])
    const header = wrapper.get('tr.txn-day-header th')
    expect(header.attributes('scope')).toBe('rowgroup')
    expect(header.attributes('colspan')).toBe(String(wrapper.findAll('thead th').length))
  })

  it('has no transaction date column; the post date is the Status badge tooltip', async () => {
    txnsApi.mockResolvedValue(
      page([
        txn('Coffee', '2026-12-14', { postDate: '2026-12-15' }),
        txn('Taxi', '2026-12-14', { postDate: undefined, status: 'PENDING' }),
      ]),
    )
    const wrapper = await mountView()

    expect(wrapper.findAll('thead th').map((th) => th.text())).not.toContain('Transaction date')
    const badges = wrapper.findAll('tr.txn-table-row .badge')
    expect(badges.map((b) => b.attributes('title'))).toEqual(['Posted 2026-12-15', 'Not posted yet'])
  })

  it('starts a page with a header even when its first day continues from the previous page', async () => {
    txnsApi.mockResolvedValueOnce(page([txn('First', '2026-12-14'), txn('Second', '2026-12-13')], 0, 2))
    txnsApi.mockResolvedValueOnce(page([txn('Third', '2026-12-13'), txn('Fourth', '2026-12-12')], 1, 2))
    const wrapper = await mountView()

    const next = wrapper.findAll('button').find((b) => b.text().includes('Next'))
    await next!.trigger('click')
    await flushPromises()

    expect(txnsApi).toHaveBeenLastCalledWith(expect.objectContaining({ page: 1 }))
    expect(days(wrapper)).toEqual([
      [formatDayHeader('2026-12-13'), ['Third']],
      [formatDayHeader('2026-12-12'), ['Fourth']],
    ])
  })

  it('groups a merged transfer like any other row', async () => {
    const transfer = { transferId: 't1', description: undefined }
    txnsApi.mockResolvedValue(
      page([
        txn('out', '2026-12-14', { ...transfer, amount: -100, counterpartAccountId: 'chase' }),
        txn('in', '2026-12-14', { ...transfer, accountId: 'chase', amount: 100, counterpartAccountId: 'amex' }),
        txn('Lunch', '2026-12-13'),
      ]),
    )
    const wrapper = await mountView()

    expect(days(wrapper)).toEqual([
      [formatDayHeader('2026-12-14'), ['⇄ To Chase - Checking']],
      [formatDayHeader('2026-12-13'), ['Lunch']],
    ])
  })

  it('opens the edit form from a row but not from a day header', async () => {
    txnsApi.mockResolvedValue(page([txn('Coffee', '2026-12-14')]))
    const wrapper = await mountView()

    await wrapper.get('tr.txn-day-header').trigger('click')
    expect(wrapper.find('.transaction-form').exists()).toBe(false)

    await wrapper.get('tr.txn-table-row').trigger('click')
    expect(wrapper.find('.transaction-form').exists()).toBe(true)
  })
})

describe('TransactionsView — amount validation (#26)', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(2026, 11, 15, 12))
    accountsApi.mockResolvedValue(ACCOUNTS)
    categoriesApi.mockResolvedValue([])
    txnsApi.mockResolvedValue(page([txn('Coffee', '2026-12-14')]))
    vi.mocked(updateTransaction).mockReset()
    vi.mocked(createTransaction).mockReset()
    vi.mocked(createTransfer).mockReset()
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  async function submitAmount(text: string, kind: 'expense' | 'income' | 'transfer') {
    const wrapper = await mountView()
    if (kind === 'transfer') {
      // An edited transaction can't become a transfer: add a new one.
      await wrapper
        .findAll('button')
        .find((b) => b.text() === 'Add transaction')!
        .trigger('click')
      await flushPromises()
      await wrapper.get('#txn-kind-transfer').setValue(true)
      await wrapper.get('#txn-from-account').setValue('chase')
      await wrapper.get('#txn-to-account').setValue('amex')
    } else {
      await wrapper.get('tr.txn-table-row').trigger('click')
      await wrapper.get(`#txn-kind-${kind}`).setValue(true)
    }
    const amount = wrapper.get('#txn-amount')
    await amount.setValue(text)
    await amount.trigger('blur')
    await wrapper.get('form.transaction-form').trigger('submit')
    await flushPromises()
    return wrapper
  }

  it.each([
    ['-25', 'income'],
    ['=5-30', 'income'],
    ['-25', 'expense'],
    ['=5-30', 'transfer'],
    ['0', 'expense'],
  ] as const)('rejects %s for %s instead of dropping the sign', async (text, kind) => {
    const wrapper = await submitAmount(text, kind)

    expect(wrapper.text()).toContain('Amount must be greater than 0')
    expect(vi.mocked(updateTransaction)).not.toHaveBeenCalled()
    expect(vi.mocked(createTransaction)).not.toHaveBeenCalled()
    expect(vi.mocked(createTransfer)).not.toHaveBeenCalled()
  })

  it('saves a positive expression result with the sign of the type', async () => {
    vi.mocked(updateTransaction).mockResolvedValue(txn('Coffee', '2026-12-14'))
    await submitAmount('=30-5', 'expense')

    expect(vi.mocked(updateTransaction)).toHaveBeenCalledExactlyOnceWith(
      'Coffee',
      expect.objectContaining({ amount: -25 }),
    )
  })
})

describe('TransactionsView — loans (#22)', () => {
  const LOAN: AccountResponse = {
    id: 'car',
    name: 'Car loan',
    type: 'LOAN',
    currency: 'USD',
    currentBalance: -3929.93,
    archived: false,
    createdAt: '2024-03-16T00:00:00Z',
    loanAmount: 32159.3,
    loanStartDate: '2024-03-16',
    monthlyPayment: 545.86,
    loanPrincipalPaid: 28229.37,
    loanInterestPaid: 2746.42,
  }

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(2026, 11, 15, 12))
    accountsApi.mockResolvedValue([...ACCOUNTS, LOAN])
    categoriesApi.mockResolvedValue([])
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  /** The summary card's props (the card is stubbed), or undefined when no account is selected. */
  function summaryProps(wrapper: Awaited<ReturnType<typeof mountView>>) {
    const card = wrapper.findComponent({ name: 'AccountSummaryCard' })
    return card.exists() ? (card.props() as { account: AccountResponse; loanEditRequest: unknown }) : undefined
  }

  it.each([
    ['the outgoing leg of the paying account', { accountId: 'chase', transferId: 't-1', counterpartAccountId: 'car' }],
    ['the interest part on the loan', { accountId: 'car', amount: -25.12 }],
    ['the payment part on the loan', { accountId: 'car', amount: 545.86 }],
  ])('a click on %s shows the loan with the payment form, not the transaction form', async (_, overrides) => {
    txnsApi.mockResolvedValue(page([txn('Loan payment', '2026-12-14', { loanPaymentId: 'pay-1', ...overrides })]))
    const wrapper = await mountView()

    await wrapper.get('tr.txn-table-row').trigger('click')
    await flushPromises()

    expect(wrapper.find('.transaction-form').exists()).toBe(false)
    const props = summaryProps(wrapper)
    expect(props?.account.id).toBe('car')
    expect(props?.loanEditRequest).toEqual({ paymentId: 'pay-1', loanId: 'car' })
  })

  it('ignores a loan payment row while a save is running, so a failed save shows its error', async () => {
    txnsApi.mockResolvedValue(
      page([
        txn('Coffee', '2026-12-14'),
        txn('Loan interest', '2026-12-14', { loanPaymentId: 'pay-1', accountId: 'car', amount: -25.12 }),
      ]),
    )
    let failSave!: (e: Error) => void
    vi.mocked(updateTransaction).mockReset()
    vi.mocked(updateTransaction).mockReturnValue(
      new Promise((_, reject) => {
        failSave = reject
      }),
    )
    const wrapper = await mountView()
    const [coffee, loanRow] = wrapper.findAll('tr.txn-table-row')
    await coffee!.trigger('click')
    await wrapper.get('form.transaction-form').trigger('submit')

    await loanRow!.trigger('click')
    await flushPromises()
    expect(summaryProps(wrapper)).toBeUndefined()
    expect(wrapper.find('form.transaction-form').exists()).toBe(true)

    failSave(new Error('Account not found'))
    await flushPromises()
    expect(wrapper.get('form.transaction-form').text()).toContain('Account not found')
  })

  it('drops the payment request when another account is selected', async () => {
    txnsApi.mockResolvedValue(page([txn('Loan interest', '2026-12-14', { loanPaymentId: 'pay-1', accountId: 'car' })]))
    const wrapper = await mountView()
    await wrapper.get('tr.txn-table-row').trigger('click')
    await flushPromises()

    await wrapper.get('select[aria-label="Filter by account"]').setValue('chase')
    await flushPromises()

    expect(summaryProps(wrapper)?.loanEditRequest).toBeNull()
  })

  it('leaves loans out of the transaction and transfer account choices', async () => {
    txnsApi.mockResolvedValue(page([]))
    const wrapper = await mountView()
    await wrapper
      .findAll('button')
      .find((b) => b.text() === 'Add transaction')!
      .trigger('click')
    await flushPromises()

    const options = (selector: string) => wrapper.findAll(`${selector} option`).map((o) => o.text())
    expect(options('#txn-account')).not.toContain('Car loan - Loan')
    await wrapper.get('#txn-kind-transfer').setValue(true)
    await wrapper.get('#txn-from-account').setValue('chase')
    expect(options('#txn-from-account')).not.toContain('Car loan - Loan')
    expect(options('#txn-to-account')).not.toContain('Car loan - Loan')
  })
})
