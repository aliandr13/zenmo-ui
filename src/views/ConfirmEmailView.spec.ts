import { beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { createMemoryHistory, createRouter, type Router } from 'vue-router'
import { ApiError, NetworkError } from '@/api/client'
import { verifyEmail } from '@/api/email'
import ConfirmEmailView from './ConfirmEmailView.vue'

vi.mock('@/api/email')
const verifyApi = vi.mocked(verifyEmail)

let router: Router

async function mountAt(path: string) {
  await router.push(path)
  const wrapper = mount(ConfirmEmailView, { global: { plugins: [router] } })
  await flushPromises()
  return wrapper
}

beforeEach(() => {
  router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/', name: 'Dashboard', component: { template: '<div />' } },
      { path: '/confirm-email', name: 'ConfirmEmail', component: ConfirmEmailView },
    ],
  })
})

describe('ConfirmEmailView (#78)', () => {
  it('removes the token from the address bar and waits for a click', async () => {
    const wrapper = await mountAt('/confirm-email#token=abc')
    expect(router.currentRoute.value.fullPath).toBe('/confirm-email')
    expect(wrapper.find('[data-test="ready"]').exists()).toBe(true)
    expect(verifyApi).not.toHaveBeenCalled()
  })

  it('confirms on the click and leads on to the dashboard', async () => {
    let answer!: () => void
    verifyApi.mockReturnValue(new Promise((resolve) => (answer = resolve)))
    const wrapper = await mountAt('/confirm-email#token=abc')
    await wrapper.find('[data-test="confirm"]').trigger('click')
    expect(wrapper.find('[data-test="confirm"]').attributes('disabled')).toBeDefined()
    answer()
    await flushPromises()
    expect(verifyApi).toHaveBeenCalledExactlyOnceWith('abc')
    expect(wrapper.find('[data-test="confirmed"]').exists()).toBe(true)
    expect(wrapper.find('[data-test="confirm"]').exists()).toBe(false)
    const next = wrapper.find('[data-test="continue"]')
    expect(next.text()).toBe('Continue to Zenmo')
    expect(next.attributes('href')).toBe('/')
  })

  it('offers a new link when this one is invalid, expired or used', async () => {
    verifyApi.mockRejectedValue(new ApiError('This link is invalid, expired or already used', 400))
    const wrapper = await mountAt('/confirm-email#token=old')
    await wrapper.find('[data-test="confirm"]').trigger('click')
    await flushPromises()
    expect(wrapper.find('[data-test="invalid"]').exists()).toBe(true)
    expect(wrapper.find('[data-test="continue"]').text()).toBe('Get a new link')
  })

  it.each([new ApiError('Too many attempts. Please try again in 40 seconds.', 429), new NetworkError()])(
    'shows "$message" and can be retried',
    async (failure) => {
      verifyApi.mockRejectedValueOnce(failure).mockResolvedValueOnce(undefined)
      const wrapper = await mountAt('/confirm-email#token=abc')
      await wrapper.find('[data-test="confirm"]').trigger('click')
      await flushPromises()
      expect(wrapper.text()).toContain(failure.message)
      await wrapper.find('[data-test="confirm"]').trigger('click')
      await flushPromises()
      expect(verifyApi).toHaveBeenLastCalledWith('abc')
      expect(wrapper.find('[data-test="confirmed"]').exists()).toBe(true)
    },
  )

  it.each(['/confirm-email', '/confirm-email#token=', '/confirm-email?token=abc'])(
    'asks to open the link again without a token (%s)',
    async (path) => {
      const wrapper = await mountAt(path)
      expect(wrapper.find('[data-test="no-token"]').exists()).toBe(true)
      expect(wrapper.find('[data-test="confirm"]').exists()).toBe(false)
      expect(wrapper.find('[data-test="continue"]').text()).toBe('Get a new link')
    },
  )

  it('takes a second link opened in the same tab', async () => {
    verifyApi.mockRejectedValueOnce(new ApiError('invalid', 400)).mockResolvedValueOnce(undefined)
    const wrapper = await mountAt('/confirm-email#token=old')
    await wrapper.find('[data-test="confirm"]').trigger('click')
    await flushPromises()
    await router.push('/confirm-email#token=new')
    await flushPromises()
    expect(router.currentRoute.value.hash).toBe('')
    await wrapper.find('[data-test="confirm"]').trigger('click')
    await flushPromises()
    expect(verifyApi).toHaveBeenLastCalledWith('new')
    expect(wrapper.find('[data-test="confirmed"]').exists()).toBe(true)
  })

  it('ignores a late answer for the previous link', async () => {
    let rejectOld!: (e: Error) => void
    verifyApi.mockReturnValueOnce(new Promise((_, reject) => (rejectOld = reject)))
    const wrapper = await mountAt('/confirm-email#token=old')
    await wrapper.find('[data-test="confirm"]').trigger('click')
    await router.push('/confirm-email#token=new')
    rejectOld(new ApiError('invalid', 400))
    await flushPromises()
    expect(wrapper.find('[data-test="ready"]').exists()).toBe(true)
    expect(wrapper.find('[data-test="confirm"]').attributes('disabled')).toBeUndefined()
  })
})
