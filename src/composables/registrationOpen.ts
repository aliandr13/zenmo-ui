import { authConfig } from '@/api/auth'

/**
 * Whether to offer sign-up (`zenmo.registration-enabled` on the API, #61). True when the API can't tell: it enforces
 * the flag itself, so a failed request must not hide the form.
 */
export async function isRegistrationOpen(): Promise<boolean> {
  try {
    return (await authConfig()).registrationEnabled
  } catch {
    return true
  }
}
