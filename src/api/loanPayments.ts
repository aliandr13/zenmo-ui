import { apiJson } from './client'
import type { LoanPaymentRequest, LoanPaymentResponse } from '@/types/api'

/** Payments of a loan (#21), newest first, with the running remaining / paid %. */
export function listLoanPayments(accountId: string): Promise<LoanPaymentResponse[]> {
  return apiJson<LoanPaymentResponse[]>(`/api/accounts/${accountId}/loan-payments`)
}

export function createLoanPayment(accountId: string, body: LoanPaymentRequest): Promise<LoanPaymentResponse> {
  return apiJson<LoanPaymentResponse>(`/api/accounts/${accountId}/loan-payments`, {
    method: 'POST',
    body: JSON.stringify(body),
  })
}

/** Replaces the whole payment (its transactions are recreated). */
export function updateLoanPayment(
  accountId: string,
  id: string,
  body: LoanPaymentRequest,
): Promise<LoanPaymentResponse> {
  return apiJson<LoanPaymentResponse>(`/api/accounts/${accountId}/loan-payments/${id}`, {
    method: 'PUT',
    body: JSON.stringify(body),
  })
}

export function deleteLoanPayment(accountId: string, id: string): Promise<void> {
  return apiJson<void>(`/api/accounts/${accountId}/loan-payments/${id}`, { method: 'DELETE' })
}
