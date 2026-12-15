import { afterEach, describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import type { AccountResponse, StatementResponse, StatementStatus } from '@/types/api'
import StatementRemaining from './StatementRemaining.vue'
import StatementStatusBadges from './StatementStatusBadges.vue'
import { closingUrgencyClass } from '@/composables/useAccountTableFormatters'

function statement(status: StatementStatus, remaining: number): StatementResponse {
  return {
    id: 'stmt-1',
    accountId: 'acc-1',
    closingDate: '2026-11-15',
    dueDate: '2026-12-10',
    balance: 450,
    paid: 450 - remaining,
    remaining,
    status,
  }
}

function account(overrides: Partial<AccountResponse> = {}): AccountResponse {
  return {
    id: 'acc-1',
    name: 'AmEx',
    type: 'CREDIT',
    currency: 'USD',
    creditLimit: 5000,
    currentBalance: -450,
    closingDay: 15,
    paymentDueDay: 10,
    archived: false,
    createdAt: '2026-01-01T00:00:00Z',
    lastStatement: null,
    statementMissing: false,
    ...overrides,
  }
}

function badges(a: AccountResponse) {
  return mount(StatementStatusBadges, { props: { account: a } })
    .findAll('.badge')
    .map((b) => ({ text: b.text(), classes: b.classes() }))
}

describe('StatementStatusBadges', () => {
  it.each([
    ['PAID', 0, 'Paid', 'text-bg-success'],
    ['DUE', 450, 'Due', 'text-bg-secondary'],
    ['PARTIAL', 350, 'Partially paid', 'text-bg-info'],
    ['OVERDUE', 450, 'Overdue', 'text-bg-danger'],
  ] as const)('shows the %s status badge', (status, remaining, label, variant) => {
    const result = badges(account({ lastStatement: statement(status, remaining) }))
    expect(result).toHaveLength(1)
    expect(result[0].text).toBe(label)
    expect(result[0].classes).toContain(variant)
  })

  it('adds "New statement" when a closed period has no statement yet', () => {
    const result = badges(account({ lastStatement: statement('PAID', 0), statementMissing: true }))
    expect(result.map((b) => b.text)).toEqual(['Paid', 'New statement'])
  })

  it('shows nothing for a card without statements', () => {
    expect(badges(account())).toEqual([])
  })

  it('shows no badge for a non-credit account', () => {
    expect(badges(account({ type: 'CHECKING', lastStatement: statement('DUE', 450), statementMissing: true }))).toEqual(
      [],
    )
  })
})

describe('StatementRemaining', () => {
  it('shows $0.00 with the "Paid" badge once paid', () => {
    const wrapper = mount(StatementRemaining, { props: { account: account({ lastStatement: statement('PAID', 0) }) } })
    expect(wrapper.text()).toBe('$0.00 Paid')
  })

  it('shows the amount with the "Due" badge', () => {
    const wrapper = mount(StatementRemaining, {
      props: { account: account({ lastStatement: statement('DUE', 450) }) },
    })
    expect(wrapper.text()).toBe('$450.00 Due')
    expect(wrapper.attributes('title')).toContain('Statement $450.00')
  })

  it('shows only a dash, with no empty badge wrapper, without a statement', () => {
    const wrapper = mount(StatementRemaining, { props: { account: account() } })
    expect(wrapper.text()).toBe('—')
    expect(wrapper.find('.statement-badges').exists()).toBe(false)
  })

  it('shows a dash and "New statement" without a statement', () => {
    const wrapper = mount(StatementRemaining, { props: { account: account({ statementMissing: true }) } })
    expect(wrapper.text()).toBe('— New statement')
  })

  describe('colour (#17)', () => {
    afterEach(() => {
      vi.useRealTimers()
    })

    it('colours only the amount, not the badges, when the payment is due soon', () => {
      vi.useFakeTimers()
      vi.setSystemTime(new Date(2026, 11, 8, 12)) // payment due on the 10th: 2 days
      const wrapper = mount(StatementRemaining, {
        props: { account: account({ lastStatement: statement('DUE', 450) }) },
      })
      expect(wrapper.find('.statement-remaining-amount').classes()).toEqual(
        expect.arrayContaining(['text-danger', 'fw-semibold']),
      )
      expect(wrapper.find('.statement-badges').classes()).not.toContain('text-danger')
    })

    it('leaves $0.00 uncoloured', () => {
      vi.useFakeTimers()
      vi.setSystemTime(new Date(2026, 11, 13, 12)) // closing on the 15th: 2 days, 40% used → closing date is red
      const a = account({ currentBalance: -2000, lastStatement: statement('PAID', 0) })
      expect(closingUrgencyClass(a)).toBe('text-danger fw-semibold')
      const wrapper = mount(StatementRemaining, { props: { account: a } })
      const classes = wrapper.find('.statement-remaining-amount').classes()
      expect(classes).not.toContain('text-danger')
      expect(classes).not.toContain('text-warning')
    })
  })
})
