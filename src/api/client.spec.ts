import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError, AuthExpiredError, NetworkError, apiJson, refreshAccessToken } from './client'

const fetchMock = vi.fn<typeof fetch>()

beforeEach(() => {
  vi.stubGlobal('fetch', fetchMock)
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('refreshAccessToken (ZEN-060)', () => {
  it('throws NetworkError when the API cannot be reached', async () => {
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'))
    await expect(refreshAccessToken()).rejects.toBeInstanceOf(NetworkError)
  })

  it('throws NetworkError on the proxy’s own 502', async () => {
    fetchMock.mockResolvedValue(new Response('', { status: 502 }))
    await expect(refreshAccessToken()).rejects.toBeInstanceOf(NetworkError)
  })

  it('throws AuthExpiredError when the refresh token is rejected', async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ message: 'Invalid refresh token' }), { status: 401 }))
    await expect(refreshAccessToken()).rejects.toBeInstanceOf(AuthExpiredError)
  })

  it('rethrows other fetch errors unchanged', async () => {
    const abort = new DOMException('Aborted', 'AbortError')
    fetchMock.mockRejectedValue(abort)
    await expect(refreshAccessToken()).rejects.toBe(abort)
  })
})

describe('apiJson errors (#78)', () => {
  it('throws ApiError with the status and the API’s message', async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ message: 'This link is invalid' }), { status: 400 }))
    const error = await apiJson('/api/x', { skipAuth: true }).catch((e: unknown) => e)
    expect(error).toBeInstanceOf(ApiError)
    expect(error).toMatchObject({ status: 400, message: 'This link is invalid' })
  })

  it('throws NetworkError, not ApiError, on the proxy’s own 502', async () => {
    fetchMock.mockResolvedValue(new Response('', { status: 502 }))
    await expect(apiJson('/api/x', { skipAuth: true })).rejects.toBeInstanceOf(NetworkError)
  })
})
