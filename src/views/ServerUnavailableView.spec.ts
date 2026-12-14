import { describe, expect, it, vi } from 'vitest'
import { flushPromises, mount, RouterLinkStub } from '@vue/test-utils'
import { NetworkError } from '@/api/client'
import ServerUnavailableView from './ServerUnavailableView.vue'
import { unavailableMessage } from './unavailableReason'

const replace = vi.fn()
let query: Record<string, string> = {}

vi.mock('vue-router', () => ({
  useRoute: () => ({ query }),
  useRouter: () => ({ replace }),
}))

function mountAt(q: Record<string, string>) {
  query = q
  return mount(ServerUnavailableView, { global: { stubs: { RouterLink: RouterLinkStub } } })
}

describe('ServerUnavailableView (ZEN-060)', () => {
  it('Retry navigates to the original page again', async () => {
    replace.mockResolvedValue(undefined)
    const wrapper = mountAt({ redirect: '/accounts?x=1' })
    await wrapper.find('[data-test="retry"]').trigger('click')
    await flushPromises()
    expect(replace).toHaveBeenCalledWith('/accounts?x=1')
  })

  it('keeps the redirect on the login link', () => {
    const wrapper = mountAt({ redirect: '/accounts' })
    expect(wrapper.findComponent(RouterLinkStub).props('to')).toEqual({
      name: 'Login',
      query: { redirect: '/accounts' },
    })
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
