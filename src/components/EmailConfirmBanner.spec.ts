import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { ApiError } from '@/api/client'
import { emailSettings, sendVerificationEmail } from '@/api/email'
import type { EmailSettings } from '@/types/api'
import EmailConfirmBanner from './EmailConfirmBanner.vue'

vi.mock('@/api/email')
const settingsApi = vi.mocked(emailSettings)
const sendApi = vi.mocked(sendVerificationEmail)

const unconfirmed: EmailSettings = { email: 'a@b.c', emailVerified: false, emailEnabled: true }
const confirmed: EmailSettings = { ...unconfirmed, emailVerified: true }

async function mountBanner() {
  const wrapper = mount(EmailConfirmBanner)
  await flushPromises()
  return { wrapper, banner: () => wrapper.find('[data-test="email-banner"]') }
}

async function returnToTab(event: 'focus' | 'visibilitychange' = 'focus') {
  if (event === 'focus') window.dispatchEvent(new Event(event))
  else document.dispatchEvent(new Event(event))
  await flushPromises()
}

beforeEach(() => {
  settingsApi.mockResolvedValue(unconfirmed)
})

afterEach(() => {
  vi.useRealTimers()
})

describe('EmailConfirmBanner (#78)', () => {
  it('asks to confirm the address', async () => {
    const { banner } = await mountBanner()
    expect(banner().text()).toContain('Please confirm your email address (a@b.c).')
  })

  it.each([
    ['the address is confirmed', confirmed],
    ['the API sends no email', { ...unconfirmed, emailEnabled: false }],
  ])('is hidden when %s, and does not ask again', async (_, settings) => {
    settingsApi.mockResolvedValue(settings)
    const { banner } = await mountBanner()
    expect(banner().exists()).toBe(false)
    await returnToTab()
    expect(settingsApi).toHaveBeenCalledOnce()
  })

  it('is hidden when the status cannot be loaded, and tries again on return', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    settingsApi.mockRejectedValueOnce(new Error('HTTP 500'))
    const { banner } = await mountBanner()
    expect(banner().exists()).toBe(false)
    await returnToTab()
    expect(banner().exists()).toBe(true)
  })

  it.each(['focus', 'visibilitychange'] as const)('disappears after confirming in another tab (%s)', async (event) => {
    const { banner } = await mountBanner()
    settingsApi.mockResolvedValue(confirmed)
    await returnToTab(event)
    expect(banner().exists()).toBe(false)
  })

  it('sends the email and says where it went', async () => {
    let answer!: () => void
    sendApi.mockReturnValue(new Promise((resolve) => (answer = resolve)))
    const { wrapper } = await mountBanner()
    await wrapper.find('[data-test="send"]').trigger('click')
    expect(wrapper.find('[data-test="send"]').attributes('disabled')).toBeDefined()
    answer()
    await flushPromises()
    expect(sendApi).toHaveBeenCalledOnce()
    expect(wrapper.find('[data-test="sent"]').text()).toContain('a@b.c')
  })

  it('can send again after a minute, and shows the limit once it is reached', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] })
    sendApi
      .mockResolvedValueOnce(undefined)
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(new ApiError('Too many attempts. Please try again in 59 minutes.', 429))
    const { wrapper } = await mountBanner()
    const button = () => wrapper.find('[data-test="send"]')
    for (const calls of [1, 2]) {
      await button().trigger('click')
      await flushPromises()
      expect(sendApi).toHaveBeenCalledTimes(calls)
      expect(wrapper.find('[data-test="sent"]').exists()).toBe(true)
      expect(button().text()).toBe('Send again in 60 s')
      expect(button().attributes('disabled')).toBeDefined()
      await vi.advanceTimersByTimeAsync(59_000)
      expect(button().text()).toBe('Send again in 1 s')
      expect(button().attributes('disabled')).toBeDefined()
      await vi.advanceTimersByTimeAsync(1000)
      expect(button().text()).toBe('Send again')
      expect(button().attributes('disabled')).toBeUndefined()
    }
    await button().trigger('click')
    await flushPromises()
    expect(wrapper.find('[data-test="send-error"]').text()).toContain('59 minutes')
    expect(button().text()).toBe('Send again')
  })

  it('disappears on send when the address was confirmed meanwhile', async () => {
    sendApi.mockResolvedValue(undefined)
    const { wrapper, banner } = await mountBanner()
    settingsApi.mockResolvedValue(confirmed)
    await wrapper.find('[data-test="send"]').trigger('click')
    await flushPromises()
    expect(banner().exists()).toBe(false)
  })

  it('shows the message over the limit and keeps the button', async () => {
    sendApi.mockRejectedValue(new ApiError('Too many attempts. Please try again in 20 minutes.', 429))
    const { wrapper } = await mountBanner()
    await wrapper.find('[data-test="send"]').trigger('click')
    await flushPromises()
    expect(wrapper.find('[data-test="send-error"]').text()).toContain('20 minutes')
    expect(wrapper.find('[data-test="send"]').attributes('disabled')).toBeUndefined()
  })

  it('stops the countdown once unmounted', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] })
    sendApi.mockResolvedValue(undefined)
    const { wrapper } = await mountBanner()
    await wrapper.find('[data-test="send"]').trigger('click')
    await flushPromises()
    expect(vi.getTimerCount()).toBe(1)
    wrapper.unmount()
    expect(vi.getTimerCount()).toBe(0)
  })

  it('stops listening once unmounted', async () => {
    const { wrapper } = await mountBanner()
    wrapper.unmount()
    await returnToTab()
    await returnToTab('visibilitychange')
    expect(settingsApi).toHaveBeenCalledOnce()
  })
})
