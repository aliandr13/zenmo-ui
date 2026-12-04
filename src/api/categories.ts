import { apiJson } from './client'
import type { CategoryRequest, CategoryResponse } from '@/types/api'

export function listCategories(): Promise<CategoryResponse[]> {
  return apiJson<CategoryResponse[]>('/api/categories')
}

export function getCategory(id: string): Promise<CategoryResponse> {
  return apiJson<CategoryResponse>(`/api/categories/${id}`)
}

export function createCategory(body: CategoryRequest): Promise<CategoryResponse> {
  return apiJson<CategoryResponse>('/api/categories', {
    method: 'POST',
    body: JSON.stringify(body),
  })
}

export function updateCategory(id: string, body: CategoryRequest): Promise<CategoryResponse> {
  return apiJson<CategoryResponse>(`/api/categories/${id}`, {
    method: 'PUT',
    body: JSON.stringify(body),
  })
}

export function deleteCategory(id: string): Promise<void> {
  // apiJson turns an error response into its `message` (not the raw JSON); a 204 has no body.
  return apiJson<void>(`/api/categories/${id}`, { method: 'DELETE' })
}
