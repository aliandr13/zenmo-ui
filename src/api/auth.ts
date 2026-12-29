import { apiJson } from './client'
import type { AuthConfig, LoginRequest, RegisterRequest, TokensResponse, CurrentUser } from '@/types/api'

/** Public settings of the API, readable without a session. */
export function authConfig(): Promise<AuthConfig> {
  return apiJson<AuthConfig>('/api/auth/config', { skipAuth: true })
}

export function register(body: RegisterRequest): Promise<TokensResponse> {
  return apiJson<TokensResponse>('/api/auth/register', {
    method: 'POST',
    body: JSON.stringify(body),
    skipAuth: true,
  })
}

export function login(body: LoginRequest): Promise<TokensResponse> {
  return apiJson<TokensResponse>('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify(body),
    skipAuth: true,
  })
}

/** Emails a password reset link if the address is registered; the answer is the same if not. 429 over the limit. */
export function forgotPassword(email: string): Promise<void> {
  return apiJson<void>('/api/auth/forgot-password', {
    method: 'POST',
    body: JSON.stringify({ email }),
    skipAuth: true,
  })
}

/** Sets a new password with the token from the emailed link and ends all sessions. 400: invalid, expired or used link. */
export function resetPassword(token: string, newPassword: string): Promise<void> {
  return apiJson<void>('/api/auth/reset-password', {
    method: 'POST',
    body: JSON.stringify({ token, newPassword }),
    skipAuth: true,
  })
}

export function me(): Promise<CurrentUser> {
  return apiJson<CurrentUser>('/api/auth/me')
}
