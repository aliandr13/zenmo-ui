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

describe('refresh in several tabs (#65)', () => {
  /** Web Locks of one browser, shared by "tabs" (module instances): runs the callbacks one after another. */
  function stubLocks() {
    let last: Promise<unknown> = Promise.resolve()
    const request = vi.fn((_name: string, _options: LockOptions, callback: () => Promise<unknown>) => {
      const result = last.then(callback)
      last = result.catch(() => {})
      return result
    })
    vi.stubGlobal('navigator', { locks: { request } })
    return request
  }

  const tokens = (accessToken: string) => new Response(JSON.stringify({ accessToken }), { status: 200 })

  it('waits for the refresh of another tab', async () => {
    const request = stubLocks()
    vi.resetModules()
    const otherTab = await import('./client')
    let answerFirst!: (res: Response) => void
    fetchMock.mockReturnValueOnce(new Promise((resolve) => (answerFirst = resolve))).mockResolvedValueOnce(tokens('b'))
    const first = refreshAccessToken()
    const second = otherTab.refreshAccessToken()
    await vi.waitFor(() => expect(request).toHaveBeenCalledTimes(2))
    expect(fetchMock).toHaveBeenCalledTimes(1)
    answerFirst(tokens('a'))
    await expect(first).resolves.toBe('a')
    await expect(second).resolves.toBe('b')
    expect(request.mock.calls[0]?.[0]).toBe(request.mock.calls[1]?.[0])
  })

  it('passes on a rejected refresh without a second try', async () => {
    stubLocks()
    fetchMock.mockResolvedValue(new Response('{}', { status: 401 }))
    await expect(refreshAccessToken()).rejects.toBeInstanceOf(AuthExpiredError)
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('refreshes anyway when the other tab takes too long', async () => {
    stubLocks().mockRejectedValue(new DOMException('Timed out', 'TimeoutError'))
    fetchMock.mockResolvedValue(tokens('a'))
    await expect(refreshAccessToken()).resolves.toBe('a')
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
