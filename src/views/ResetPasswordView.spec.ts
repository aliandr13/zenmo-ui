import { beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { createMemoryHistory, createRouter, type Router } from 'vue-router'
import { resetPassword } from '@/api/auth'
import { ApiError, NetworkError } from '@/api/client'
import ResetPasswordView from './ResetPasswordView.vue'

vi.mock('@/api/auth')
const resetApi = vi.mocked(resetPassword)

let router: Router

async function mountAt(path: string) {
  await router.push(path)
  const wrapper = mount(ResetPasswordView, { global: { plugins: [router] } })
  await flushPromises()
  return wrapper
}

async function submit(wrapper: VueWrapper, password: string, repeated = password) {
  await wrapper.find('#reset-password').setValue(password)
  await wrapper.find('#reset-repeated').setValue(repeated)
  await wrapper.find('form').trigger('submit')
}

beforeEach(() => {
  const page = { template: '<div />' }
  router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/login', name: 'Login', component: page },
      { path: '/forgot-password', name: 'ForgotPassword', component: page },
      { path: '/reset-password', name: 'ResetPassword', component: ResetPasswordView },
    ],
  })
})

describe('ResetPasswordView (#65)', () => {
  it('removes the token from the address bar, sets the password and leads to login', async () => {
    let answer!: () => void
    resetApi.mockReturnValue(new Promise((resolve) => (answer = resolve)))
    const wrapper = await mountAt('/reset-password#token=abc')
    expect(router.currentRoute.value.fullPath).toBe('/reset-password')
    await submit(wrapper, 'new-password')
    expect(wrapper.find('button[type="submit"]').attributes('disabled')).toBeDefined()
    answer()
    await flushPromises()
    expect(resetApi).toHaveBeenCalledExactlyOnceWith('abc', 'new-password')
    expect(wrapper.find('[data-test="done"]').exists()).toBe(true)
    expect(wrapper.find('form').exists()).toBe(false)
    expect(wrapper.find('[data-test="continue"]').attributes('href')).toBe('/login')
  })

  it.each([
    ['short', 'short', 'at least 8 characters'],
    ['ж'.repeat(37), 'ж'.repeat(37), 'too long'],
    ['new-password', 'new-passwort', "don't match"],
  ])('checks the password before sending (%s / %s)', async (password, repeated, message) => {
    const wrapper = await mountAt('/reset-password#token=abc')
    await submit(wrapper, password, repeated)
    expect(wrapper.text()).toContain(message)
    expect(resetApi).not.toHaveBeenCalled()
  })

  it('offers a new link when this one is invalid, expired or used', async () => {
    resetApi.mockRejectedValue(new ApiError('This link is invalid, expired or already used', 400))
    const wrapper = await mountAt('/reset-password#token=old')
    await submit(wrapper, 'new-password')
    await flushPromises()
    expect(wrapper.find('[data-test="invalid"]').exists()).toBe(true)
    expect(wrapper.find('[data-test="continue"]').attributes('href')).toBe('/forgot-password')
  })

  it.each([new ApiError('Too many attempts. Please try again in 40 seconds.', 429), new NetworkError()])(
    'shows "$message" and can be retried',
    async (failure) => {
      resetApi.mockRejectedValueOnce(failure).mockResolvedValueOnce(undefined)
      const wrapper = await mountAt('/reset-password#token=abc')
      await submit(wrapper, 'new-password')
      await flushPromises()
      expect(wrapper.text()).toContain(failure.message)
      await wrapper.find('form').trigger('submit')
      await flushPromises()
      expect(wrapper.find('[data-test="done"]').exists()).toBe(true)
    },
  )

  it('offers a new link without a token', async () => {
    const wrapper = await mountAt('/reset-password')
    expect(wrapper.find('[data-test="no-token"]').exists()).toBe(true)
    expect(wrapper.find('form').exists()).toBe(false)
  })

  it('ignores a late answer for the previous link', async () => {
    let rejectOld!: (e: Error) => void
    resetApi.mockReturnValueOnce(new Promise((_, reject) => (rejectOld = reject)))
    const wrapper = await mountAt('/reset-password#token=old')
    await submit(wrapper, 'new-password')
    await router.push('/reset-password#token=new')
    rejectOld(new ApiError('invalid', 400))
    await flushPromises()
    expect(wrapper.find('form').exists()).toBe(true)
    expect(wrapper.find('button[type="submit"]').attributes('disabled')).toBeUndefined()
  })
})
