import { describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import type { AccountResponse, StatementResponse } from '@/types/api'
import { listAccounts } from '@/api/accounts'
import AccountsView from './AccountsView.vue'

vi.mock('@/api/accounts')
vi.mock('vue-router', () => ({
  useRoute: () => ({ query: {} }),
  useRouter: () => ({ replace: vi.fn() }),
}))

const listApi = vi.mocked(listAccounts)

function statement(overrides: Partial<StatementResponse>): StatementResponse {
  return {
    id: 'stmt-1',
    accountId: 'acc-1',
    closingDate: '2026-11-15',
    dueDate: '2026-12-10',
    balance: 450,
    paid: 0,
    remaining: 450,
    status: 'DUE',
    ...overrides,
  }
}

function credit(id: string, name: string, lastStatement: StatementResponse | null): AccountResponse {
  return {
    id,
    name,
    type: 'CREDIT',
    currency: 'USD',
    creditLimit: 5000,
    currentBalance: -450,
    closingDay: 15,
    paymentDueDay: 10,
    archived: false,
    createdAt: '2026-01-01T00:00:00Z',
    lastStatement,
    statementMissing: false,
  }
}

async function mountCreditTable() {
  listApi.mockResolvedValue([
    credit('a1', 'AmEx', statement({ remaining: 450, status: 'DUE' })),
    credit('a2', 'Visa', statement({ id: 'stmt-2', accountId: 'a2', paid: 450, remaining: 0, status: 'PAID' })),
  ])
  const wrapper = mount(AccountsView, { global: { stubs: { AccountCalendarCard: true } } })
  await flushPromises()
  return wrapper.find('table')
}

describe('AccountsView credit table — Remaining (ZEN-078)', () => {
  it('spans one Remaining header over the amount and status columns', async () => {
    const table = await mountCreditTable()
    const header = table.findAll('thead th').find((th) => th.text().startsWith('Remaining'))
    expect(header?.attributes('colspan')).toBe('2')
  })

  it('shows the amount and the status badge in separate cells, $0.00 once paid', async () => {
    const table = await mountCreditTable()
    const rows = table.findAll('tbody tr').map((tr) => tr.findAll('td').map((td) => td.text()))
    // name, balance, pending, utilization, remaining amount, status, payment, closing
    expect(rows[0]).toHaveLength(8)
    expect(rows[0].slice(4, 6)).toEqual(['$450.00', 'Due'])
    expect(rows[1].slice(4, 6)).toEqual(['$0.00', 'Paid'])
  })

  it('keeps the total under the amount column with an empty status cell', async () => {
    const table = await mountCreditTable()
    // "Total" is a <th>; the <td>s are balance, pending, utilization, remaining amount, status, payment, closing.
    const rows = table.findAll('tbody tr')
    const total = rows[rows.length - 1].findAll('td').map((td) => td.text())
    expect(total).toHaveLength(7)
    expect(total.slice(3, 5)).toEqual(['$450.00', ''])
  })
})
