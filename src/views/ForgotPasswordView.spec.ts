import { beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount, RouterLinkStub } from '@vue/test-utils'
import { forgotPassword } from '@/api/auth'
import { ApiError } from '@/api/client'
import ForgotPasswordView from './ForgotPasswordView.vue'

vi.mock('@/api/auth')
const forgotApi = vi.mocked(forgotPassword)

async function submitted() {
  const wrapper = mount(ForgotPasswordView, { global: { stubs: { RouterLink: RouterLinkStub } } })
  await wrapper.find('#forgot-email').setValue('a@b.c')
  await wrapper.find('form').trigger('submit')
  await flushPromises()
  return wrapper
}

beforeEach(() => {
  forgotApi.mockResolvedValue(undefined)
})

describe('ForgotPasswordView (#65)', () => {
  it('requests a link without telling whether the address has an account', async () => {
    const wrapper = await submitted()
    expect(forgotApi).toHaveBeenCalledExactlyOnceWith('a@b.c')
    expect(wrapper.find('[data-test="sent"]').text()).toContain('If a@b.c has a Zenmo account')
    expect(wrapper.find('form').exists()).toBe(false)
  })

  it('goes back to the filled form for another link', async () => {
    const wrapper = await submitted()
    await wrapper.find('[data-test="again"]').trigger('click')
    expect(wrapper.find<HTMLInputElement>('#forgot-email').element.value).toBe('a@b.c')
    await wrapper.find('form').trigger('submit')
    await flushPromises()
    expect(forgotApi).toHaveBeenCalledTimes(2)
  })

  it('shows the API’s message over the limit and keeps the form', async () => {
    forgotApi.mockRejectedValue(new ApiError('Too many attempts. Please try again in 1 hour.', 429))
    const wrapper = await submitted()
    expect(wrapper.text()).toContain('Too many attempts. Please try again in 1 hour.')
    expect(wrapper.find('[data-test="sent"]').exists()).toBe(false)
    expect(wrapper.find('button[type="submit"]').attributes('disabled')).toBeUndefined()
  })
})
