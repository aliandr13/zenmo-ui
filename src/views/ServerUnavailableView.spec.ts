import { afterEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { NetworkError } from '@/api/client'
import ServerUnavailableView from './ServerUnavailableView.vue'
import { unavailableMessage } from '@/composables/unavailableReason'

const replace = vi.fn()
const push = vi.fn()
const logout = vi.fn()
let query: Record<string, string> = {}

vi.mock('vue-router', () => ({
  useRoute: () => ({ query }),
  useRouter: () => ({ replace, push }),
}))
vi.mock('@/stores/auth', () => ({ useAuthStore: () => ({ logout }) }))

function mountAt(q: Record<string, string>) {
  query = q
  return mount(ServerUnavailableView)
}

afterEach(() => {
  vi.useRealTimers()
})

describe('ServerUnavailableView (ZEN-060)', () => {
  it('shows when a Retry ended back on this page', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(2026, 11, 14, 10, 46))
    replace.mockResolvedValue(undefined)
    const wrapper = mountAt({ redirect: '/accounts' })
    expect(wrapper.find('[data-test="retry-status"]').text()).toBe('')
    await wrapper.find('[data-test="retry"]').trigger('click')
    await flushPromises()
    const time = new Date(2026, 11, 14, 10, 46).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    expect(wrapper.find('[data-test="retry-status"]').text()).toBe(`Still can't connect (tried at ${time}).`)
  })

  it('Retry navigates to the original page again', async () => {
    replace.mockResolvedValue(undefined)
    const wrapper = mountAt({ redirect: '/accounts?x=1' })
    await wrapper.find('[data-test="retry"]').trigger('click')
    await flushPromises()
    expect(replace).toHaveBeenCalledWith('/accounts?x=1')
  })

  it('Log out revokes the session, then opens Login with the redirect', async () => {
    const order: string[] = []
    logout.mockImplementation(async () => void order.push('logout'))
    push.mockImplementation(async () => void order.push('push'))
    const wrapper = mountAt({ redirect: '/accounts' })
    await wrapper.find('[data-test="logout"]').trigger('click')
    await flushPromises()
    expect(order).toEqual(['logout', 'push'])
    expect(push).toHaveBeenCalledWith({ name: 'Login', query: { redirect: '/accounts' } })
  })

  it('Log out still opens Login when the revoke fails', async () => {
    logout.mockRejectedValue(new Error('offline'))
    push.mockResolvedValue(undefined)
    const wrapper = mountAt({ redirect: '/accounts' })
    await wrapper.find('[data-test="logout"]').trigger('click')
    await flushPromises()
    expect(push).toHaveBeenCalledWith({ name: 'Login', query: { redirect: '/accounts' } })
  })

  it('ignores a redirect to another site', async () => {
    replace.mockResolvedValue(undefined)
    const wrapper = mountAt({ redirect: '//evil.example' })
    await wrapper.find('[data-test="retry"]').trigger('click')
    expect(replace).toHaveBeenCalledWith('/')
  })

  it('shows a fixed text per reason code', () => {
    const text = (q: Record<string, string>) => mountAt(q).find('[data-test="message"]').text()
    expect(text({ reason: 'network' })).toBe(new NetworkError().message)
    expect(text({ reason: 'server' })).toBe(unavailableMessage('server'))
    expect(text({ reason: 'server' })).not.toBe(new NetworkError().message)
  })

  it('never shows text from the link', () => {
    const wrapper = mountAt({ reason: 'Your account is locked, call 555-0100' })
    expect(wrapper.text()).not.toContain('locked')
    expect(wrapper.find('[data-test="message"]').text()).toBe(new NetworkError().message)
  })
})
