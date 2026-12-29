import { describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { authConfig } from '@/api/auth'
import { NetworkError } from '@/api/client'
import LoginView from './LoginView.vue'

const login = vi.fn()

vi.mock('@/api/auth')
vi.mock('vue-router', () => ({
  useRoute: () => ({ query: {} }),
  useRouter: () => ({ push: vi.fn() }),
}))
vi.mock('@/stores/auth', () => ({ useAuthStore: () => ({ login }) }))

function mountLogin() {
  return mount(LoginView, { global: { stubs: { RouterLink: { template: '<a><slot /></a>' } } } })
}

describe('LoginView (#61)', () => {
  it('shows the Register link once the API says registration is open', async () => {
    vi.mocked(authConfig).mockResolvedValue({ registrationEnabled: true, passwordResetEnabled: false })
    const wrapper = mountLogin()
    expect(wrapper.text()).not.toContain('Register')
    await flushPromises()
    expect(wrapper.text()).toContain('Register')
    expect(wrapper.text()).not.toContain('Forgot password?')
  })

  it('shows the Forgot password link once the API says it sends email (#65)', async () => {
    vi.mocked(authConfig).mockResolvedValue({ registrationEnabled: false, passwordResetEnabled: true })
    const wrapper = mountLogin()
    expect(wrapper.text()).not.toContain('Forgot password?')
    await flushPromises()
    expect(wrapper.text()).toContain('Forgot password?')
  })

  it('has no Register link when registration is closed', async () => {
    vi.mocked(authConfig).mockResolvedValue({ registrationEnabled: false, passwordResetEnabled: true })
    const wrapper = mountLogin()
    await flushPromises()
    expect(wrapper.text()).not.toContain('Register')
    expect(wrapper.text()).not.toContain("Don't have an account?")
  })

  it('keeps both links when the API does not answer', async () => {
    vi.mocked(authConfig).mockRejectedValue(new NetworkError())
    const wrapper = mountLogin()
    await flushPromises()
    expect(wrapper.text()).toContain('Register')
    expect(wrapper.text()).toContain('Forgot password?')
  })

  it('shows the message of a rejected login, e.g. over the rate limit', async () => {
    vi.mocked(authConfig).mockResolvedValue({ registrationEnabled: false, passwordResetEnabled: true })
    login.mockRejectedValue(new Error('Too many attempts. Please try again in 15 minutes.'))
    const wrapper = mountLogin()
    await wrapper.find('form').trigger('submit')
    await flushPromises()
    expect(wrapper.text()).toContain('Too many attempts. Please try again in 15 minutes.')
  })
})
