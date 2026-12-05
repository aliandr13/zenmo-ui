import { apiJson } from './client'
import type { TransferRequest, TransferResponse } from '@/types/api'

export function getTransfer(id: string): Promise<TransferResponse> {
  return apiJson<TransferResponse>(`/api/transfers/${id}`)
}

export function createTransfer(body: TransferRequest): Promise<TransferResponse> {
  return apiJson<TransferResponse>('/api/transfers', {
    method: 'POST',
    body: JSON.stringify(body),
  })
}

export function updateTransfer(id: string, body: TransferRequest): Promise<TransferResponse> {
  return apiJson<TransferResponse>(`/api/transfers/${id}`, {
    method: 'PUT',
    body: JSON.stringify(body),
  })
}

/** Deletes both sides of a transfer. */
export function deleteTransfer(id: string): Promise<void> {
  // apiJson turns an error response into its `message` (not the raw JSON); a 204 has no body.
  return apiJson<void>(`/api/transfers/${id}`, { method: 'DELETE' })
}
