import { apiJson } from './client'
import type { EmailSettings } from '@/types/api'

/** Confirms an address with the token from the emailed link. 400: invalid, expired or already used. No session needed. */
export function verifyEmail(token: string): Promise<void> {
  return apiJson<void>('/api/auth/verify-email', {
    method: 'POST',
    body: JSON.stringify({ token }),
    skipAuth: true,
  })
}

export function emailSettings(): Promise<EmailSettings> {
  return apiJson<EmailSettings>('/api/email-settings')
}

/** Emails another confirmation link; does nothing if the address is already confirmed. 429 over the limit. */
export function sendVerificationEmail(): Promise<void> {
  return apiJson<void>('/api/email-settings/verification', { method: 'POST' })
}
