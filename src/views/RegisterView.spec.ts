import { describe, expect, it, vi } from 'vitest'
import { flushPromises, mount, RouterLinkStub } from '@vue/test-utils'
import RegisterView from './RegisterView.vue'

const register = vi.fn()

vi.mock('vue-router', () => ({ useRouter: () => ({ push: vi.fn() }) }))
vi.mock('@/stores/auth', () => ({ useAuthStore: () => ({ register }) }))

async function submit(password: string) {
  const wrapper = mount(RegisterView, { global: { stubs: { RouterLink: RouterLinkStub } } })
  await wrapper.find('#register-email').setValue('a@b.c')
  await wrapper.find('#register-password').setValue(password)
  await wrapper.find('form').trigger('submit')
  await flushPromises()
  return wrapper
}

describe('RegisterView (#65)', () => {
  it('explains a too long password instead of sending it', async () => {
    const wrapper = await submit('ж'.repeat(37))
    expect(wrapper.text()).toContain('Password is too long')
    expect(register).not.toHaveBeenCalled()
  })

  it('registers with a valid password', async () => {
    await submit('ж'.repeat(36))
    expect(register).toHaveBeenCalledExactlyOnceWith('a@b.c', 'ж'.repeat(36))
  })
})
