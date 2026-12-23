import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import type { AccountResponse, StatementResponse } from '@/types/api'
import AccountSummaryCard from './AccountSummaryCard.vue'

function statement(overrides: Partial<StatementResponse>): StatementResponse {
  return {
    id: 'stmt-1',
    accountId: 'visa',
    closingDate: '2026-11-25',
    dueDate: '2026-12-20',
    balance: 300,
    paid: 300,
    remaining: 0,
    status: 'PAID',
    ...overrides,
  }
}

function visa(lastStatement: StatementResponse): AccountResponse {
  return {
    id: 'visa',
    name: 'Visa',
    type: 'CREDIT',
    currency: 'USD',
    creditLimit: 5000,
    currentBalance: -250,
    closingDay: 25,
    paymentDueDay: 20,
    archived: false,
    createdAt: '2026-01-01T00:00:00Z',
    lastStatement,
    statementMissing: false,
  }
}

/** The "Payment due" value of the summary card. */
function paymentDue(account: AccountResponse) {
  const wrapper = mount(AccountSummaryCard, {
    props: { account },
    global: { stubs: { RouterLink: true, StatementsPanel: true, LoanPaymentsPanel: true, StatementRemaining: true } },
  })
  const dt = wrapper.findAll('dt').find((d) => d.text() === 'Payment due')!
  return dt.element.nextElementSibling as HTMLElement
}

describe('AccountSummaryCard — payment due (#43)', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(2026, 11, 21, 12)) // Dec 21
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it("shows an overdue statement's due date in red", () => {
    const dd = paymentDue(visa(statement({ paid: 50, remaining: 250, status: 'OVERDUE' })))
    expect(dd.textContent).toBe('December 20')
    expect(dd.title).toBe('Overdue by 1 day')
    expect(dd.classList).toContain('text-danger')
  })

  it('shows the next due day once the statement is paid', () => {
    const dd = paymentDue(visa(statement({})))
    expect(dd.textContent).toBe('January 20')
    expect(dd.title).toBe('In 30 days')
    expect(dd.classList).not.toContain('text-danger')
  })
})
