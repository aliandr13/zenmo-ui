import { describe, expect, it, vi } from 'vitest'
import { flushPromises, mount, RouterLinkStub } from '@vue/test-utils'
import { NetworkError } from '@/api/client'
import ServerUnavailableView from './ServerUnavailableView.vue'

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

  it('shows the reason, or the connection message without one', () => {
    expect(mountAt({ reason: 'Internal Server Error' }).find('[data-test="message"]').text()).toBe(
      'Internal Server Error',
    )
    expect(mountAt({}).find('[data-test="message"]').text()).toBe(new NetworkError().message)
  })
})
