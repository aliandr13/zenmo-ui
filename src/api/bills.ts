import { apiJson } from './client'
import type { BillRequest, BillResponse } from '@/types/api'

/** The user's bills (#24), ordered by name (ignoring case). There is no GET of one bill. */
export function listBills(): Promise<BillResponse[]> {
  return apiJson<BillResponse[]>('/api/bills')
}

export function createBill(body: BillRequest): Promise<BillResponse> {
  return apiJson<BillResponse>('/api/bills', {
    method: 'POST',
    body: JSON.stringify(body),
  })
}

/** Replaces the whole bill: a missing or `null` `accountId` clears the paying account. */
export function updateBill(id: string, body: BillRequest): Promise<BillResponse> {
  return apiJson<BillResponse>(`/api/bills/${id}`, {
    method: 'PUT',
    body: JSON.stringify(body),
  })
}

/** Idempotent: 204 also for a bill that is already gone. */
export function deleteBill(id: string): Promise<void> {
  return apiJson<void>(`/api/bills/${id}`, { method: 'DELETE' })
}
