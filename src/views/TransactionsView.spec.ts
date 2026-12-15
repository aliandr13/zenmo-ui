import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import type { AccountResponse, PageTxnResponse, TxnResponse } from '@/types/api'
import { listAccounts } from '@/api/accounts'
import { listCategories } from '@/api/categories'
import { listTransactions } from '@/api/transactions'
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
