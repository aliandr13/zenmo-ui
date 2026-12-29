import { authConfig } from '@/api/auth'
import type { AuthConfig } from '@/types/api'

/**
 * What to offer on the login page: sign-up (`zenmo.registration-enabled`, #61) and password reset (email is on, #65).
 * Everything when the API can't tell: it enforces both itself, so a failed request must not hide them.
 */
export async function authOptions(): Promise<AuthConfig> {
  try {
    return await authConfig()
  } catch {
    return { registrationEnabled: true, passwordResetEnabled: true }
  }
}
