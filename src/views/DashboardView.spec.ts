import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import type { AccountResponse, AccountType, BillResponse } from '@/types/api'
import { listAccounts } from '@/api/accounts'
import { listBills } from '@/api/bills'
import { listLoanPayments } from '@/api/loanPayments'
import DashboardView from './DashboardView.vue'

vi.mock('@/api/accounts')
vi.mock('@/api/bills')
vi.mock('@/api/loanPayments')

const accountsApi = vi.mocked(listAccounts)
const billsApi = vi.mocked(listBills)
const loanPaymentsApi = vi.mocked(listLoanPayments)

function account(id: string, type: AccountType, overrides: Partial<AccountResponse> = {}): AccountResponse {
  return {
    id,
    name: id,
    type,
    currency: 'USD',
    currentBalance: type === 'LOAN' ? -1000 : 100,
    archived: false,
    createdAt: '2026-01-01T00:00:00Z',
    ...overrides,
  }
}

function bill(id: string, nextDueDate: string, overrides: Partial<BillResponse> = {}): BillResponse {
  return {
    id,
    name: id,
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

async function mountDashboard(): Promise<VueWrapper> {
  const wrapper = mount(DashboardView, { global: { stubs: { RouterLink: { template: '<a><slot /></a>' } } } })
  await flushPromises()
  return wrapper
}

function upcomingCard(wrapper: VueWrapper) {
  return wrapper.get('.upcoming-card')
}

function upcomingRows(wrapper: VueWrapper) {
  return upcomingCard(wrapper)
    .findAll('tbody tr')
    .map((tr) => tr.findAll('td').map((td) => td.text()))
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(2026, 11, 16, 12)) // Dec 16, 2026
  accountsApi.mockReset()
  billsApi.mockReset()
  loanPaymentsApi.mockReset()
  accountsApi.mockResolvedValue([])
  billsApi.mockResolvedValue([])
  loanPaymentsApi.mockResolvedValue([])
})
afterEach(() => {
  vi.useRealTimers()
})

describe('DashboardView — Accounts tile', () => {
  it('counts every type, loans included, so the lines add up to the total', async () => {
    accountsApi.mockResolvedValue([account('amex', 'CREDIT'), account('chase', 'CHECKING'), account('car', 'LOAN')])
    const wrapper = await mountDashboard()

    const tile = wrapper.findAll('.card').find((c) => c.find('.card-header').text() === 'Accounts')!
    expect(tile.get('.card-title').text()).toBe('3')
    expect(tile.findAll('li').map((li) => li.text())).toEqual(['Credit: 1', 'Checking: 1', 'Loan: 1'])
  })
})

describe('DashboardView — Nearest closing tile', () => {
  it('leaves out an archived card, even one closing sooner', async () => {
    accountsApi.mockResolvedValue([
      account('Old card', 'CREDIT', { archived: true, closingDay: 17 }),
      account('Visa', 'CREDIT', { closingDay: 25 }),
    ])
    const wrapper = await mountDashboard()

    const tile = wrapper.findAll('.card').find((c) => c.find('.card-header').text() === 'Nearest closing')!
    expect(tile.get('.card-title').text()).toBe('Visa')
    expect(tile.findAll('p')[0]!.text()).toBe('December 25')
  })
})

describe('DashboardView — Payment due tile (#43)', () => {
  function paymentTile(wrapper: VueWrapper) {
    return wrapper.findAll('.card').find((c) => c.find('.card-header').text() === 'Payment due')!
  }

  const statement = (dueDate: string, remaining: number) => ({
    id: `s-${dueDate}`,
    accountId: 'x',
    closingDate: '2026-11-15',
    dueDate,
    balance: 300,
    paid: 300 - remaining,
    remaining,
    status: remaining > 0 ? ('OVERDUE' as const) : ('PAID' as const),
  })

  it('shows an overdue card first, with its statement date in red', async () => {
    accountsApi.mockResolvedValue([
      account('AmEx', 'CREDIT', { paymentDueDay: 18, lastStatement: statement('2026-12-18', 0) }),
      account('Visa', 'CREDIT', { paymentDueDay: 15, lastStatement: statement('2026-12-15', 250) }),
    ])
    const tile = paymentTile(await mountDashboard())

    expect(tile.get('.card-title').text()).toBe('Visa')
    const [date, daysLeft] = tile.findAll('p')
    expect(date!.text()).toBe('December 15')
    expect(date!.classes()).toContain('text-danger')
    expect(daysLeft!.text()).toBe('Overdue by 1 day')
    expect(daysLeft!.classes()).toContain('text-danger')
  })

  it('leaves out an archived card, even with an overdue statement', async () => {
    accountsApi.mockResolvedValue([
      account('Old card', 'CREDIT', { archived: true, paymentDueDay: 1, lastStatement: statement('2026-06-01', 20) }),
      account('Visa', 'CREDIT', { paymentDueDay: 18, lastStatement: statement('2026-12-18', 0) }),
    ])
    const tile = paymentTile(await mountDashboard())

    expect(tile.get('.card-title').text()).toBe('Visa')
    expect(tile.findAll('p')[0]!.text()).toBe('December 18')
  })

  it('falls back to the next due day once the statement is paid', async () => {
    accountsApi.mockResolvedValue([
      account('Visa', 'CREDIT', { paymentDueDay: 15, lastStatement: statement('2026-12-15', 0) }),
    ])
    const tile = paymentTile(await mountDashboard())

    const [date, daysLeft] = tile.findAll('p')
    expect(date!.text()).toBe('January 15')
    expect(date!.classes()).not.toContain('text-danger')
    expect(daysLeft!.text()).toBe('In 30 days')
  })
})

describe('DashboardView — Upcoming payments card (#25)', () => {
  it('lists cards, bills and loans due in the next 14 days, soonest first, with their kind', async () => {
    accountsApi.mockResolvedValue([
      account('Visa', 'CREDIT', {
        paymentDueDay: 20,
        lastStatement: {
          id: 's1',
          accountId: 'Visa',
          closingDate: '2026-11-25',
          dueDate: '2026-12-20',
          balance: 300,
          paid: 50,
          remaining: 250,
          status: 'PARTIAL',
        },
      }),
      account('Car loan', 'LOAN', { paymentDueDay: 18, loanAmount: 5000, monthlyPayment: 545.86 }),
    ])
    billsApi.mockResolvedValue([bill('Rent', '2026-12-16', { expectedAmount: 1500 }), bill('Gym', '2027-01-05')])
    const wrapper = await mountDashboard()

    expect(loanPaymentsApi).toHaveBeenCalledWith('Car loan')
    expect(upcomingRows(wrapper)).toEqual([
      ['Rent', 'December 16', '$1,500.00', 'Bill'],
      ['Car loan', 'December 18', '$545.86', 'Loan'],
      ['Visa', 'December 20', '$250.00', 'Card'],
    ])
  })

  it("shows the page without waiting for loan histories, and adds the loans once they're in", async () => {
    accountsApi.mockResolvedValue([
      account('Car loan', 'LOAN', { paymentDueDay: 18, loanAmount: 5000, monthlyPayment: 545.86 }),
    ])
    billsApi.mockResolvedValue([bill('Rent', '2026-12-20')])
    let resolveHistory: (value: Awaited<ReturnType<typeof listLoanPayments>>) => void = () => {}
    loanPaymentsApi.mockReturnValue(new Promise((resolve) => (resolveHistory = resolve)))
    const wrapper = await mountDashboard()

    expect(wrapper.text()).not.toContain('Loading…')
    expect(upcomingRows(wrapper).map((r) => r[0])).toEqual(['Rent'])

    resolveHistory([])
    await flushPromises()
    expect(upcomingRows(wrapper).map((r) => r[0])).toEqual(['Car loan', 'Rent'])
  })

  it('colours dates by urgency: red within 3 days, yellow under 7, none later', async () => {
    billsApi.mockResolvedValue([bill('a', '2026-12-19'), bill('b', '2026-12-22'), bill('c', '2026-12-23')])
    const wrapper = await mountDashboard()

    const dates = upcomingCard(wrapper).findAll('tbody tr td:nth-child(2)')
    expect(dates[0]!.classes()).toContain('text-danger')
    expect(dates[1]!.classes()).toContain('text-warning')
    expect(dates[2]!.classes()).not.toContain('text-warning')
    expect(dates[2]!.classes()).not.toContain('text-danger')
    expect(dates[0]!.attributes('title')).toBe('In 3 days')
  })

  it('lists an overdue card statement first, in red with an Overdue badge', async () => {
    accountsApi.mockResolvedValue([
      account('Visa', 'CREDIT', {
        paymentDueDay: 20,
        lastStatement: {
          id: 's1',
          accountId: 'Visa',
          closingDate: '2026-11-15',
          dueDate: '2026-12-10',
          balance: 300,
          paid: 50,
          remaining: 250,
          status: 'OVERDUE',
        },
      }),
    ])
    billsApi.mockResolvedValue([bill('Rent', '2026-12-16')])
    const wrapper = await mountDashboard()

    expect(upcomingRows(wrapper)[0]).toEqual(['Visa', 'December 10 Overdue', '$250.00', 'Card'])
    const date = upcomingCard(wrapper).get('tbody tr td:nth-child(2)')
    expect(date.classes()).toContain('text-danger')
    expect(date.attributes('title')).toBe('Overdue by 6 days')
  })

  it('shows the empty state when nothing is due', async () => {
    billsApi.mockResolvedValue([bill('far', '2027-01-10')])
    const wrapper = await mountDashboard()

    expect(upcomingCard(wrapper).text()).toContain('Nothing due in the next 14 days')
  })

  it('still shows the dashboard when the bills cannot be loaded', async () => {
    accountsApi.mockResolvedValue([account('chase', 'CHECKING')])
    billsApi.mockRejectedValue(new Error('Please retry'))
    const wrapper = await mountDashboard()

    expect(upcomingCard(wrapper).text()).toContain('Please retry')
    const tile = wrapper.findAll('.card').find((c) => c.find('.card-header').text() === 'Accounts')!
    expect(tile.get('.card-title').text()).toBe('1')
  })
})
