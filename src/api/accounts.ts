import { apiJson } from './client'
import type { AccountPatchRequest, AccountRequest, AccountResponse } from '@/types/api'

export function listAccounts(): Promise<AccountResponse[]> {
  return apiJson<AccountResponse[]>('/api/accounts')
}

export function getAccount(id: string): Promise<AccountResponse> {
  return apiJson<AccountResponse>(`/api/accounts/${id}`)
}

export function createAccount(body: AccountRequest): Promise<AccountResponse> {
  return apiJson<AccountResponse>('/api/accounts', {
    method: 'POST',
    body: JSON.stringify(body),
  })
}

/** Partial update: send only the changed fields (see {@link AccountPatchRequest}). */
export function updateAccount(id: string, body: AccountPatchRequest): Promise<AccountResponse> {
  return apiJson<AccountResponse>(`/api/accounts/${id}`, {
    method: 'PATCH',
    body: JSON.stringify(body),
  })
}

export function deleteAccount(id: string): Promise<void> {
  // apiJson turns an error response into its `message` (not the raw JSON); a 204 has no body.
  return apiJson<void>(`/api/accounts/${id}`, { method: 'DELETE' })
}
