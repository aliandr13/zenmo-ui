import { apiJson } from './client'
import type { StatementRequest, StatementResponse, StatementSuggestion } from '@/types/api'

/** Statements of a credit card (ZEN-063), newest closing date first. */
export function listStatements(accountId: string): Promise<StatementResponse[]> {
  return apiJson<StatementResponse[]>(`/api/accounts/${accountId}/statements`)
}

/**
 * Prefilled statement for `closingDate` (`YYYY-MM-DD`), or, when omitted, for the card's most recent closing date
 * before today.
 */
export function getStatementSuggestion(accountId: string, closingDate?: string): Promise<StatementSuggestion> {
  const query = closingDate ? `?closingDate=${encodeURIComponent(closingDate)}` : ''
  return apiJson<StatementSuggestion>(`/api/accounts/${accountId}/statements/suggestion${query}`)
}

export function createStatement(accountId: string, body: StatementRequest): Promise<StatementResponse> {
  return apiJson<StatementResponse>(`/api/accounts/${accountId}/statements`, {
    method: 'POST',
    body: JSON.stringify(body),
  })
}

export function updateStatement(accountId: string, id: string, body: StatementRequest): Promise<StatementResponse> {
  return apiJson<StatementResponse>(`/api/accounts/${accountId}/statements/${id}`, {
    method: 'PUT',
    body: JSON.stringify(body),
  })
}

export function deleteStatement(accountId: string, id: string): Promise<void> {
  return apiJson<void>(`/api/accounts/${accountId}/statements/${id}`, { method: 'DELETE' })
}
