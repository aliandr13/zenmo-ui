import { describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import type { AccountResponse, AccountType } from '@/types/api'
import { listAccounts } from '@/api/accounts'
import DashboardView from './DashboardView.vue'

vi.mock('@/api/accounts')

function account(id: string, type: AccountType): AccountResponse {
  return {
    id,
    name: id,
    type,
    currency: 'USD',
    currentBalance: type === 'LOAN' ? -1000 : 100,
    archived: false,
    createdAt: '2026-01-01T00:00:00Z',
  }
}

describe('DashboardView — Accounts tile', () => {
  it('counts every type, loans included, so the lines add up to the total', async () => {
    vi.mocked(listAccounts).mockResolvedValue([
      account('amex', 'CREDIT'),
      account('chase', 'CHECKING'),
      account('car', 'LOAN'),
    ])
    const wrapper = mount(DashboardView, { global: { stubs: { RouterLink: true } } })
    await flushPromises()

    const tile = wrapper.findAll('.card').find((c) => c.find('.card-header').text() === 'Accounts')!
    expect(tile.get('.card-title').text()).toBe('3')
    expect(tile.findAll('li').map((li) => li.text())).toEqual(['Credit: 1', 'Checking: 1', 'Loan: 1'])
  })
})
