import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { AuthExpiredError, NetworkError, getAccessToken, refreshAccessToken, setAuthFailureHandler } from '@/api/client'
import { authConfig, me } from '@/api/auth'
import type { CurrentUser } from '@/types/api'
import router from './index'

vi.mock('@/api/client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/api/client')>()),
  getAccessToken: vi.fn(),
  refreshAccessToken: vi.fn(),
  setAuthFailureHandler: vi.fn(),
}))
vi.mock('@/api/auth')
// Keep the real views out: the guard is under test, not the pages.
vi.mock('@/components/AppLayout.vue', () => ({ default: { template: '<div />' } }))
vi.mock('@/views/DashboardView.vue', () => ({ default: { template: '<div />' } }))
vi.mock('@/views/AccountsView.vue', () => ({ default: { template: '<div />' } }))
vi.mock('@/views/LoginView.vue', () => ({ default: { template: '<div />' } }))
vi.mock('@/views/RegisterView.vue', () => ({ default: { template: '<div />' } }))
vi.mock('@/views/ConfirmEmailView.vue', () => ({ default: { template: '<div />' } }))
vi.mock('@/views/ForgotPasswordView.vue', () => ({ default: { template: '<div />' } }))
vi.mock('@/views/ResetPasswordView.vue', () => ({ default: { template: '<div />' } }))
vi.mock('@/views/ServerUnavailableView.vue', () => ({ default: { template: '<div />' } }))

/** Registered once when the router module loads, before `mockReset` clears the mock's calls. */
const authFailureHandler = vi.mocked(setAuthFailureHandler).mock.calls[0]?.[0]
const refreshApi = vi.mocked(refreshAccessToken)
const meApi = vi.mocked(me)

const user: CurrentUser = { userId: 'u1', email: 'a@b.c' }

async function reloadAt(path: string) {
  await router.push(path)
  return router.currentRoute.value
}

beforeEach(async () => {
  setActivePinia(createPinia())
  vi.mocked(getAccessToken).mockReturnValue(null)
  // Start each test from a public page so the next push re-runs the guard.
  await router.push('/login')
})

describe('router guard on page reload (ZEN-060)', () => {
  it('opens the page when the session is restored', async () => {
    refreshApi.mockResolvedValue('access')
    meApi.mockResolvedValue(user)
    const route = await reloadAt('/accounts')
    expect(route.name).toBe('Accounts')
  })

  it('goes to login with the redirect when the refresh token is rejected', async () => {
    refreshApi.mockRejectedValue(new AuthExpiredError())
    const route = await reloadAt('/accounts?x=1')
    expect(route.name).toBe('Login')
    expect(route.query.redirect).toBe('/accounts?x=1')
  })

  it('shows Unavailable with the redirect when the API is down, without logging out', async () => {
    refreshApi.mockRejectedValue(new NetworkError())
    const route = await reloadAt('/accounts')
    expect(route.name).toBe('Unavailable')
    expect(route.query.redirect).toBe('/accounts')
    expect(route.query.reason).toBe('network')
  })

  it('shows Unavailable with a code, not the server text, when loading the user fails', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    refreshApi.mockResolvedValue('access')
    meApi.mockRejectedValue(new Error('<html>500 Internal Server Error</html>'))
    const route = await reloadAt('/accounts')
    expect(route.name).toBe('Unavailable')
    expect(route.query.reason).toBe('server')
  })

  it('shows Unavailable with a code when the refresh answers with something unexpected', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    refreshApi.mockRejectedValue(new SyntaxError("Unexpected token '<'"))
    const route = await reloadAt('/accounts')
    expect(route.query.reason).toBe('server')
  })

  it('goes to login when a request in the guard ended the session', async () => {
    refreshApi.mockResolvedValue('access')
    meApi.mockImplementation(async () => {
      authFailureHandler?.()
      throw new Error('Session expired. Please log in again.')
    })
    const route = await reloadAt('/accounts')
    expect(route.name).toBe('Login')
    expect(route.query.redirect).toBe('/accounts')
  })

  it('reaches /unavailable without a session', async () => {
    const route = await reloadAt('/unavailable?redirect=/accounts')
    expect(route.name).toBe('Unavailable')
    expect(refreshApi).not.toHaveBeenCalled()
  })
})

describe('links from emails (#78, #65)', () => {
  it.each([
    ['/confirm-email', 'ConfirmEmail'],
    ['/reset-password', 'ResetPassword'],
  ])('%s opens without a session and keeps the token in the fragment', async (path, name) => {
    const route = await reloadAt(`${path}#token=abc`)
    expect(route.name).toBe(name)
    expect(route.hash).toBe('#token=abc')
    expect(refreshApi).not.toHaveBeenCalled()
  })
})

describe('/forgot-password (#65)', () => {
  it('opens without a session', async () => {
    expect((await reloadAt('/forgot-password')).name).toBe('ForgotPassword')
    expect(refreshApi).not.toHaveBeenCalled()
  })
})

describe('/register (#61)', () => {
  it('opens while registration is enabled', async () => {
    vi.mocked(authConfig).mockResolvedValue({ registrationEnabled: true, passwordResetEnabled: true })
    expect((await reloadAt('/register')).name).toBe('Register')
  })

  it('redirects to login when registration is closed', async () => {
    vi.mocked(authConfig).mockResolvedValue({ registrationEnabled: false, passwordResetEnabled: true })
    // From another public page, so the redirect to login is a real navigation
    await router.push('/unavailable')
    expect((await reloadAt('/register')).name).toBe('Login')
  })

  it('opens when the API does not answer', async () => {
    vi.mocked(authConfig).mockRejectedValue(new NetworkError())
    expect((await reloadAt('/register')).name).toBe('Register')
  })
})
