import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DOMWrapper, flushPromises, mount } from '@vue/test-utils'
import { setDate } from '@/test/dateInput'
import type { AccountResponse, BillResponse, StatementResponse } from '@/types/api'
import { createAccount, getAccount, listAccounts, updateAccount } from '@/api/accounts'
import { listLoanPayments } from '@/api/loanPayments'
import { listBills } from '@/api/bills'
import AccountsView from './AccountsView.vue'

/** The route's query: a test sets `edit` to open that account's edit form on mount. */
const route = vi.hoisted(() => ({ query: {} as Record<string, string> }))

vi.mock('@/api/accounts')
vi.mock('@/api/loanPayments')
vi.mock('@/api/bills')
vi.mock('vue-router', () => ({
  useRoute: () => route,
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
}))

const listApi = vi.mocked(listAccounts)
const loanPaymentsApi = vi.mocked(listLoanPayments)

/** Newest payment date per loan id for the mocked payment history (no entry: no payments). */
let lastPaymentDates: Record<string, string> = {}

beforeEach(() => {
  lastPaymentDates = {}
  vi.mocked(listBills).mockReset()
  vi.mocked(listBills).mockResolvedValue([])
  loanPaymentsApi.mockReset()
  loanPaymentsApi.mockImplementation(async (id) =>
    lastPaymentDates[id]
      ? [
          {
            id: `${id}-pay`,
            accountId: id,
            paymentDate: lastPaymentDates[id],
            postDate: null,
            status: 'PENDING',
            total: 545.86,
            interest: 25,
            principal: 520.86,
            remaining: 1000,
            paidPercent: 50,
            fromAccountId: null,
            transferId: null,
            interestCategoryId: null,
            incomplete: false,
            createdAt: `${lastPaymentDates[id]}T12:00:00Z`,
          },
        ]
      : [],
  )
})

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

describe('AccountsView credit table — overdue statement (#43)', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(2026, 11, 21, 12)) // Dec 21
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  /** Payment cell of each card row, by its column header: `[name, text, title, red]`. */
  async function paymentCells(accounts: AccountResponse[], sortByPayment = false) {
    listApi.mockResolvedValue(accounts)
    const wrapper = mount(AccountsView, { global: { stubs: { AccountCalendarCard: true } } })
    await flushPromises()
    const table = wrapper.find('table')
    if (sortByPayment) {
      const button = table.findAll('thead th button').find((b) => b.text().startsWith('Payment'))!
      await button.trigger('click')
    }
    const column = table.findAll('thead th').findIndex((th) => th.text().startsWith('Payment'))
    // The Remaining header spans two cells, so a card's Payment cell is one further to the right.
    return table
      .findAll('tbody tr')
      .filter((tr) => tr.find('td').exists() && tr.find('td').text() !== '')
      .slice(0, accounts.length)
      .map((tr) => {
        const cell = tr.findAll('td')[column + 1]!
        return [tr.find('td').text(), cell.text(), cell.attributes('title'), cell.classes().includes('text-danger')]
      })
  }

  // Visa: due on the 20th, $250 of the statement due Dec 20 still owed. AmEx: due on the 23rd, statement paid.
  const visa = {
    ...credit('a1', 'Visa', statement({ dueDate: '2026-12-20', paid: 200, remaining: 250, status: 'OVERDUE' })),
    paymentDueDay: 20,
    closingDay: 26,
  }
  const amex = {
    ...credit(
      'a2',
      'AmEx',
      statement({ id: 'stmt-2', accountId: 'a2', dueDate: '2026-12-10', paid: 450, remaining: 0, status: 'PAID' }),
    ),
    paymentDueDay: 23,
    closingDay: 28,
  }

  it("shows the overdue statement's date in red, first, and a paid card's next due day", async () => {
    expect(await paymentCells([amex, visa])).toEqual([
      ['Visa', 'December 20', 'Overdue by 1 day', true],
      ['AmEx', 'December 23', 'In 2 days', false],
    ])
  })

  it('sorts an overdue card first by the Payment column', async () => {
    // Without the statement's date, Visa would sort by its next due day (January 20) and come after AmEx (Dec 23).
    expect((await paymentCells([amex, visa], true)).map((r) => r[0])).toEqual(['Visa', 'AmEx'])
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

function loan(id: string, name: string, overrides: Partial<AccountResponse> = {}): AccountResponse {
  return {
    id,
    name,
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
    ...overrides,
  }
}

function loansTable(wrapper: ReturnType<typeof mount>) {
  const section = wrapper.findAll('section').find((s) => s.find('h2').exists() && s.get('h2').text() === 'Loans')
  return section?.find('table')
}

describe('AccountsView — Loans table (#22)', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(2026, 11, 14, 12))
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  async function mountLoans(accounts: AccountResponse[]) {
    listApi.mockResolvedValue(accounts)
    const wrapper = mount(AccountsView, { global: { stubs: { AccountCalendarCard: true } } })
    await flushPromises()
    return wrapper
  }

  it('is hidden without loans', async () => {
    const wrapper = await mountLoans([credit('a1', 'AmEx', null)])
    expect(loansTable(wrapper)).toBeUndefined()
  })

  it('shows remaining, paid %, principal and interest paid and the next payment', async () => {
    const wrapper = await mountLoans([credit('a1', 'AmEx', null), loan('l1', 'Car loan')])
    const cells = loansTable(wrapper)!
      .findAll('tbody tr')[0]!
      .findAll('td')
      .map((td) => td.text())
    expect(cells).toEqual(['Car loan', '$3,929.93', '87.78%', '$28,229.37', '$2,746.42', 'December 16'])
  })

  it("colours this month's payment like a card until it is in, then shows next month's", async () => {
    lastPaymentDates = { l2: '2026-12-13' }
    const wrapper = await mountLoans([
      loan('l1', 'Car loan'),
      loan('l2', 'Paid this month'),
      loan('l3', 'Paid off', { currentBalance: 0, loanPrincipalPaid: 32159.3 }),
    ])
    const rows = loansTable(wrapper)!.findAll('tbody tr')
    const due = (i: number) => rows[i]!.findAll('td')[5]!
    expect(due(0).text()).toBe('December 16')
    expect(due(0).classes()).toContain('text-danger')
    expect(due(0).attributes('title')).toBe('In 2 days')
    expect(due(2).text()).toBe('January 16')
    expect(due(2).classes()).not.toContain('text-danger')
    expect(due(1).text()).toBe('—')
    expect(loanPaymentsApi).toHaveBeenCalledTimes(3)
  })

  it("passes each loan's newest payment date to the calendar", async () => {
    lastPaymentDates = { l2: '2026-12-13' }
    const wrapper = await mountLoans([loan('l1', 'Car loan'), loan('l2', 'Bike loan')])
    const calendar = wrapper.findComponent({ name: 'AccountCalendarCard' })
    const dates = calendar.props('loanLastPaymentDates') as Map<string, string | null>
    expect([...dates]).toEqual([
      ['l1', null],
      ['l2', '2026-12-13'],
    ])
  })

  it('passes the bills to the calendar, or none when they cannot be loaded (#41)', async () => {
    const rent: BillResponse = {
      id: 'rent',
      name: 'Rent',
      dueDay: 20,
      expectedAmount: 1200,
      currency: 'USD',
      accountId: null,
      nextDueDate: '2026-12-20',
      status: 'DUE',
      paidThisCycle: 0,
      lastPaidDate: null,
      createdAt: '2026-01-01T00:00:00Z',
    }
    vi.mocked(listBills).mockResolvedValue([rent])
    let calendar = (await mountLoans([loan('l1', 'Car loan')])).findComponent({ name: 'AccountCalendarCard' })
    expect(calendar.props('bills')).toEqual([rent])

    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.mocked(listBills).mockRejectedValue(new Error('down'))
    const wrapper = await mountLoans([loan('l1', 'Car loan')])
    calendar = wrapper.findComponent({ name: 'AccountCalendarCard' })
    expect(calendar.props('bills')).toEqual([])
    expect(loansTable(wrapper)).toBeDefined()
    expect(consoleError).toHaveBeenCalled()
    consoleError.mockRestore()
  })

  it('sorts by a column and adds a total for loans in one currency', async () => {
    const wrapper = await mountLoans([
      loan('l1', 'Car loan'),
      loan('l2', 'Bike loan', {
        currentBalance: -500,
        loanAmount: 1000,
        loanPrincipalPaid: 500,
        loanInterestPaid: 20,
      }),
    ])
    const table = loansTable(wrapper)!
    const names = () => table.findAll('tbody tr').map((tr) => tr.find('th, td').text())
    expect(names()).toEqual(['Bike loan', 'Car loan', 'Total'])

    const remainingHeader = table.findAll('thead button').find((b) => b.text().startsWith('Remaining'))!
    await remainingHeader.trigger('click')
    await remainingHeader.trigger('click')
    expect(names()).toEqual(['Car loan', 'Bike loan', 'Total'])

    const bodyRows = table.findAll('tbody tr')
    const total = bodyRows[bodyRows.length - 1]!
    expect(total.find('th').text()).toBe('Total')
    // Paid % of the total: principal paid / amount of both loans.
    expect(total.findAll('td').map((td) => td.text())).toEqual(['$4,429.93', '86.64%', '$28,729.37', '$2,766.42', ''])
  })
})

describe('AccountsView — LOAN account form (#22)', () => {
  beforeEach(() => {
    vi.mocked(createAccount).mockReset()
    vi.mocked(updateAccount).mockReset()
    vi.mocked(getAccount).mockReset()
  })
  afterEach(() => {
    route.query = {}
  })

  async function openAddLoan() {
    listApi.mockResolvedValue([])
    const wrapper = mount(AccountsView, { global: { stubs: { AccountCalendarCard: true } } })
    await flushPromises()
    await wrapper
      .findAll('button')
      .find((b) => b.text() === 'Add account')!
      .trigger('click')
    await wrapper.get('#acc-type').setValue('LOAN')
    return wrapper
  }

  async function setAmount(wrapper: ReturnType<typeof mount>, id: string, text: string) {
    const el = wrapper.get(id)
    await el.setValue(text)
    await el.trigger('blur')
  }

  it('shows the loan fields instead of the balance and the credit fields', async () => {
    const wrapper = await openAddLoan()
    expect(wrapper.find('#acc-loan-amount').exists()).toBe(true)
    expect(wrapper.find('#acc-loan-start').exists()).toBe(true)
    expect(wrapper.find('#acc-loan-monthly').exists()).toBe(true)
    expect(wrapper.find('#acc-loan-due').exists()).toBe(true)
    expect(wrapper.find('#acc-balance').exists()).toBe(false)
    expect(wrapper.find('#acc-limit').exists()).toBe(false)
    expect(wrapper.find('#acc-closing').exists()).toBe(false)
  })

  it('creates a loan without a balance (the server starts it at −amount)', async () => {
    const wrapper = await openAddLoan()
    vi.mocked(createAccount).mockResolvedValue(loan('l1', 'Car loan'))
    await wrapper.get('#acc-name').setValue('Car loan')
    await setAmount(wrapper, '#acc-loan-amount', '32159.30')
    await setDate(wrapper, 'acc-loan-start', '2024-03-16')
    await setAmount(wrapper, '#acc-loan-monthly', '545.86')
    await wrapper.get('#acc-loan-due').setValue('16')
    await wrapper.get('form').trigger('submit')
    await flushPromises()

    expect(createAccount).toHaveBeenCalledWith({
      name: 'Car loan',
      type: 'LOAN',
      currency: 'USD',
      loanAmount: 32159.3,
      loanStartDate: '2024-03-16',
      monthlyPayment: 545.86,
      paymentDueDay: 16,
    })
  })

  it.each([
    ['#acc-loan-amount', 'Loan amount is required'],
    ['#acc-loan-start', 'Start date is required'],
  ])('requires %s', async (skipped, message) => {
    const wrapper = await openAddLoan()
    await wrapper.get('#acc-name').setValue('Car loan')
    if (skipped !== '#acc-loan-amount') await setAmount(wrapper, '#acc-loan-amount', '1000')
    if (skipped !== '#acc-loan-start') await setDate(wrapper, 'acc-loan-start', '2024-03-16')
    await wrapper.get('form').trigger('submit')
    await flushPromises()

    expect(wrapper.text()).toContain(message)
    expect(createAccount).not.toHaveBeenCalled()
  })

  it.each([
    ['#acc-loan-amount', 'Loan amount is not a valid amount'],
    ['#acc-loan-monthly', 'Monthly payment is not a valid amount'],
  ])('rejects an amount that does not parse in %s instead of dropping it', async (field, message) => {
    const wrapper = await openAddLoan()
    await wrapper.get('#acc-name').setValue('Car loan')
    await setAmount(wrapper, '#acc-loan-amount', '1000')
    await setDate(wrapper, 'acc-loan-start', '2024-03-16')
    await setAmount(wrapper, field, '=1200/')
    await wrapper.get('form').trigger('submit')
    await flushPromises()

    expect(wrapper.text()).toContain(message)
    expect(createAccount).not.toHaveBeenCalled()
  })

  async function openEditLoan() {
    const car = loan('l1', 'Car loan')
    listApi.mockResolvedValue([car])
    vi.mocked(getAccount).mockResolvedValue(car)
    route.query = { edit: 'l1' }
    const wrapper = mount(AccountsView, { global: { stubs: { AccountCalendarCard: true } } })
    await flushPromises()
    return wrapper
  }

  it('edits a loan with a PATCH of the changed loan fields only', async () => {
    const wrapper = await openEditLoan()
    expect(wrapper.get<HTMLSelectElement>('#acc-type').element.disabled).toBe(true)
    expect(wrapper.get<HTMLInputElement>('#acc-loan-start').element.value).toBe('2024-03-16')
    vi.mocked(updateAccount).mockResolvedValue(loan('l1', 'Car loan'))

    await setAmount(wrapper, '#acc-loan-monthly', '600')
    await wrapper.get('form').trigger('submit')
    await flushPromises()

    expect(updateAccount).toHaveBeenCalledWith('l1', { monthlyPayment: 600 })
  })

  it("doesn't let the monthly payment be cleared (the server would keep it)", async () => {
    const wrapper = await openEditLoan()
    await setAmount(wrapper, '#acc-loan-monthly', '')
    await wrapper.get('form').trigger('submit')
    await flushPromises()

    expect(wrapper.text()).toContain('Monthly payment can be changed but not removed')
    expect(updateAccount).not.toHaveBeenCalled()
  })

  it('says an invalid monthly payment is invalid on edit, not that it was removed', async () => {
    const wrapper = await openEditLoan()
    await setAmount(wrapper, '#acc-loan-monthly', '=1200/')
    await wrapper.get('form').trigger('submit')
    await flushPromises()

    expect(wrapper.text()).toContain('Monthly payment is not a valid amount')
    expect(wrapper.text()).not.toContain('can be changed but not removed')
    expect(updateAccount).not.toHaveBeenCalled()
  })
})

describe('AccountsView — day of month fields', () => {
  beforeEach(() => {
    vi.mocked(createAccount).mockReset()
  })

  async function openAdd(type: 'CREDIT' | 'LOAN') {
    listApi.mockResolvedValue([])
    const wrapper = mount(AccountsView, { global: { stubs: { AccountCalendarCard: true } } })
    await flushPromises()
    await wrapper
      .findAll('button')
      .find((b) => b.text() === 'Add account')!
      .trigger('click')
    await wrapper.get('#acc-type').setValue(type)
    await wrapper.get('#acc-name').setValue('Test')
    return wrapper
  }

  async function setAmount(wrapper: ReturnType<typeof mount>, id: string, text: string) {
    const el = wrapper.get(id)
    await el.setValue(text)
    await el.trigger('blur')
  }

  async function submit(wrapper: ReturnType<typeof mount>) {
    await wrapper.get('form').trigger('submit')
    await flushPromises()
  }

  it("rejects a loan's due day with decimals", async () => {
    const wrapper = await openAdd('LOAN')
    await setAmount(wrapper, '#acc-loan-amount', '1000')
    await setDate(wrapper, 'acc-loan-start', '2024-03-16')
    await wrapper.get('#acc-loan-due').setValue('15.5')
    await submit(wrapper)

    expect(wrapper.text()).toContain('Payment due day must be a whole number between 1 and 31')
    expect(createAccount).not.toHaveBeenCalled()
  })

  it.each([
    ['#acc-due', '15.5', '15', 'Payment due day must be a whole number between 1 and 31'],
    ['#acc-closing', '20', '15.5', 'Closing day must be a whole number between 1 and 31'],
  ])("rejects a card's day with decimals (%s)", async (_, due, closing, message) => {
    const wrapper = await openAdd('CREDIT')
    await setAmount(wrapper, '#acc-limit', '5000')
    await wrapper.get('#acc-due').setValue(due)
    await wrapper.get('#acc-closing').setValue(closing)
    await submit(wrapper)

    expect(wrapper.text()).toContain(message)
    expect(createAccount).not.toHaveBeenCalled()
  })

  it('still accepts whole days', async () => {
    vi.mocked(createAccount).mockResolvedValue({} as AccountResponse)
    const wrapper = await openAdd('CREDIT')
    await setAmount(wrapper, '#acc-limit', '5000')
    await wrapper.get('#acc-due').setValue('15')
    await wrapper.get('#acc-closing').setValue('20')
    await submit(wrapper)

    expect(createAccount).toHaveBeenCalledWith(expect.objectContaining({ paymentDueDay: 15, closingDay: 20 }))
  })
})

describe('AccountsView — bills paid from an account (#25)', () => {
  const ModalStub = {
    props: ['modelValue'],
    template: '<div v-if="modelValue" class="modal-stub"><slot /></div>',
  }
  const chase: AccountResponse = {
    id: 'chase',
    name: 'Chase',
    type: 'CHECKING',
    currency: 'USD',
    currentBalance: 1000,
    archived: false,
    createdAt: '2026-01-01T00:00:00Z',
  }

  function bill(id: string, accountId: string | null): BillResponse {
    return {
      id,
      name: id,
      dueDay: 5,
      expectedAmount: 10,
      currency: 'USD',
      accountId,
      nextDueDate: '2027-01-05',
      status: 'DUE',
      paidThisCycle: 0,
      lastPaidDate: null,
      createdAt: '2026-01-01T00:00:00Z',
    }
  }

  beforeEach(() => {
    vi.mocked(updateAccount).mockReset()
    vi.mocked(getAccount).mockReset()
    vi.mocked(listBills).mockReset()
    listApi.mockResolvedValue([chase])
    vi.mocked(getAccount).mockResolvedValue(chase)
    route.query = { edit: 'chase' }
  })
  afterEach(() => {
    route.query = {}
  })

  async function openDelete() {
    const wrapper = mount(AccountsView, { global: { stubs: { AccountCalendarCard: true, BModal: ModalStub } } })
    await flushPromises()
    await wrapper
      .findAll('button')
      .find((b) => b.text() === 'Delete')!
      .trigger('click')
    await flushPromises()
    return wrapper.get('.modal-stub')
  }

  it('warns that the bills paid from the account lose their paying account', async () => {
    vi.mocked(listBills).mockResolvedValue([bill('rent', 'chase'), bill('phone', 'chase'), bill('gym', 'other')])
    const modal = await openDelete()

    expect(modal.get('.delete-bills-warning').text()).toBe('2 bills will lose their paying account.')
  })

  it('shows no warning without such bills, or when the bills cannot be loaded', async () => {
    vi.mocked(listBills).mockResolvedValue([bill('gym', null)])
    expect((await openDelete()).find('.delete-bills-warning').exists()).toBe(false)

    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.mocked(listBills).mockRejectedValue(new Error('down'))
    expect((await openDelete()).find('.delete-bills-warning').exists()).toBe(false)
    expect(consoleError).toHaveBeenCalled()
    consoleError.mockRestore()
  })

  it("shows the server's message when bills block a currency change", async () => {
    const message = 'Bills paid from this account use USD; change or unlink them before changing the currency'
    vi.mocked(updateAccount).mockRejectedValue(new Error(message))
    const wrapper = mount(AccountsView, { global: { stubs: { AccountCalendarCard: true } } })
    await flushPromises()
    await wrapper.get('#acc-currency').setValue('EUR')
    await wrapper.get('form').trigger('submit')
    await flushPromises()

    expect(updateAccount).toHaveBeenCalledWith('chase', { currency: 'EUR' })
    expect(wrapper.get('#account-form').text()).toContain(message)
  })
})
