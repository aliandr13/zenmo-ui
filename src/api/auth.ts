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

export function me(): Promise<CurrentUser> {
  return apiJson<CurrentUser>('/api/auth/me')
}
