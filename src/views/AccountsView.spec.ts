import { afterEach, describe, expect, it, vi } from 'vitest'
import { DOMWrapper, flushPromises, mount } from '@vue/test-utils'
import type { AccountResponse, StatementResponse } from '@/types/api'
import { listAccounts } from '@/api/accounts'
import AccountsView from './AccountsView.vue'

vi.mock('@/api/accounts')
vi.mock('vue-router', () => ({
  useRoute: () => ({ query: {} }),
  useRouter: () => ({ replace: vi.fn() }),
}))

const listApi = vi.mocked(listAccounts)

/** Utilization cell of a credit-table row (a card or the Total), found by its column header, not a fixed position. */
function utilizationCellOf(table: DOMWrapper<Element>, row: DOMWrapper<Element>) {
  const column = table.findAll('thead th').findIndex((th) => th.text().startsWith('Utilization'))
  // A card's name is a <td>, the Total's label a <th>: count both so the index matches the header.
  return row.findAll('th, td')[column]
}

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

describe('AccountsView credit table — utilization colors (ZEN-079)', () => {
  it('colors utilization yellow above 10% and red above 20%, the total too', async () => {
    listApi.mockResolvedValue([
      { ...credit('a1', 'AmEx', null), currentBalance: -500 }, // 10%
      { ...credit('a2', 'Visa', null), currentBalance: -600 }, // 12%
      { ...credit('a3', 'Chase', null), currentBalance: -1100 }, // 22%
    ])
    const wrapper = mount(AccountsView, { global: { stubs: { AccountCalendarCard: true } } })
    await flushPromises()
    const table = wrapper.find('table')
    const rows = table.findAll('tbody tr')
    // Rows are sorted by the nearest date, so look them up by name.
    const cellOf = (name: string) =>
      utilizationCellOf(
        table,
        rows.find((tr) => tr.text().includes(name))!,
      )
    expect(cellOf('AmEx').text()).toBe('10%')
    expect(cellOf('AmEx').classes()).not.toContain('text-warning')
    expect(cellOf('Visa').classes()).toContain('text-warning')
    expect(cellOf('Chase').classes()).toContain('text-danger')
    // Total: 2200 / 15000 = 14.7%.
    const total = utilizationCellOf(table, rows[rows.length - 1])
    expect(total.text()).toBe('14.7%')
    expect(total.classes()).toContain('text-warning')
  })
})

describe('AccountsView credit table — overpaid card', () => {
  it('shows 0% for a card in credit and leaves it out of the total owed', async () => {
    listApi.mockResolvedValue([
      { ...credit('a1', 'AmEx', null), currentBalance: 200 }, // overpaid
      { ...credit('a2', 'Visa', null), currentBalance: -1000 }, // 20%
    ])
    const wrapper = mount(AccountsView, { global: { stubs: { AccountCalendarCard: true } } })
    await flushPromises()
    const table = wrapper.find('table')
    const rows = table.findAll('tbody tr')
    expect(
      utilizationCellOf(
        table,
        rows.find((tr) => tr.text().includes('AmEx'))!,
      ).text(),
    ).toBe('0%')
    // 1000 owed / 10000 limit; the overpaid 200 does not lower it.
    expect(utilizationCellOf(table, rows[rows.length - 1]).text()).toBe('10%')
  })
})

describe('AccountsView credit table — default order (#20)', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it('puts a card with a coloured date above a quiet card closing sooner', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(2026, 11, 11, 12)) // Dec 11
    const paid = statement({ paid: 450, remaining: 0, status: 'PAID' })
    listApi.mockResolvedValue([
      // Paid, 9% used: its closing date on the 12th is quiet (uncoloured).
      { ...credit('a1', 'AmEx', paid), closingDay: 12, paymentDueDay: 25 },
      // Owes on its statement, due on the 16th: yellow.
      { ...credit('a2', 'Visa', statement({ id: 'stmt-2', accountId: 'a2' })), closingDay: 28, paymentDueDay: 16 },
    ])
    const wrapper = mount(AccountsView, { global: { stubs: { AccountCalendarCard: true } } })
    await flushPromises()
    const names = wrapper
      .find('table')
      .findAll('tbody tr')
      .map((tr) => tr.find('td').text())
    expect(names.slice(0, 2)).toEqual(['Visa', 'AmEx'])
    expect(wrapper.text()).toContain('Sorted by urgency, then nearest payment / closing date')
  })
})

describe('AccountsView credit table — total utilization like the Dashboard (#7)', () => {
  async function totalCell(cards: AccountResponse[]) {
    listApi.mockResolvedValue(cards)
    const wrapper = mount(AccountsView, { global: { stubs: { AccountCalendarCard: true } } })
    await flushPromises()
    const table = wrapper.find('table')
    const rows = table.findAll('tbody tr')
    return utilizationCellOf(table, rows[rows.length - 1])
  }

  it('leaves a card without a limit out of the total', async () => {
    const total = await totalCell([
      { ...credit('a1', 'Visa', null), creditLimit: 1000, currentBalance: -50 },
      { ...credit('a2', 'Store', null), creditLimit: undefined, currentBalance: -100 },
    ])
    expect(total.text()).toBe('5%')
    expect(total.classes()).not.toContain('text-warning')
  })

  it('shows one coloured line per currency', async () => {
    const total = await totalCell([
      { ...credit('a1', 'Visa', null), creditLimit: 1000, currentBalance: -150 }, // 15%
      { ...credit('a2', 'Euro', null), currency: 'EUR', creditLimit: 1000, currentBalance: -50 }, // 5%
    ])
    const lines = total.findAll('div')
    expect(lines.map((l) => l.text())).toEqual(['5% (EUR)', '15% (USD)'])
    expect(lines[0].classes()).not.toContain('text-warning')
    expect(lines[1].classes()).toContain('text-warning')
  })

  it('shows — when no card has a limit', async () => {
    const total = await totalCell([{ ...credit('a1', 'Store', null), creditLimit: undefined }])
    expect(total.text()).toBe('—')
  })
})
