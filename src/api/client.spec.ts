import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  ApiError,
  AuthExpiredError,
  NetworkError,
  apiJson,
  getAccessToken,
  logoutSession,
  refreshAccessToken,
  setAccessToken,
  setAuthFailureHandler,
} from './client'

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

describe('refresh in several tabs (#65)', () => {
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

describe('logout during a refresh (#88)', () => {
  const calls = () => fetchMock.mock.calls.map(([url]) => String(url).replace(/^.*\/api\//, ''))
  const onAuthFailure = vi.fn()

  /** The refresh stays open until `answer` is called; everything else is answered from `others`. */
  function holdRefresh(others: (path: string, init?: RequestInit) => Response) {
    let answer!: (res: Response) => void
    const held = new Promise<Response>((resolve) => (answer = resolve))
    fetchMock.mockImplementation((url, init) =>
      String(url).endsWith('/refresh') ? held : Promise.resolve(others(String(url), init)),
    )
    return answer
  }

  const loggedOut = () => new Response(null, { status: 204 })

  beforeEach(() => {
    setAuthFailureHandler(onAuthFailure)
    setAccessToken('old')
  })

  it('waits for the refresh of another tab, so it revokes the new token', async () => {
    const request = stubLocks()
    vi.resetModules()
    const otherTab = await import('./client')
    const answer = holdRefresh(loggedOut)
    const refresh = otherTab.refreshAccessToken()
    const logout = logoutSession()
    await vi.waitFor(() => expect(request).toHaveBeenCalledTimes(2))
    expect(getAccessToken()).toBeNull()
    expect(calls()).toEqual(['auth/refresh'])
    answer(tokens('b'))
    await Promise.all([refresh, logout])
    expect(calls()).toEqual(['auth/refresh', 'auth/logout'])
  })

  it.each([true, false])('drops the refresh and the request waiting for it (Web Locks: %s)', async (locks) => {
    if (locks) stubLocks()
    const answer = holdRefresh((path) => (path.endsWith('/logout') ? loggedOut() : new Response('', { status: 401 })))
    const waiting = apiJson('/api/accounts').catch((e: unknown) => e)
    await vi.waitFor(() => expect(calls()).toContain('auth/refresh'))
    const logout = logoutSession()
    answer(tokens('late'))
    await logout
    expect(await waiting).toMatchObject({ status: 401 })
    expect(getAccessToken()).toBeNull()
    expect(calls().filter((path) => path === 'accounts')).toHaveLength(1)
    expect(onAuthFailure).not.toHaveBeenCalled()
  })

  it('leaves a login right after logout alone', async () => {
    const answer = holdRefresh((path) => (path.endsWith('/logout') ? loggedOut() : new Response('', { status: 401 })))
    const waiting = apiJson('/api/accounts').catch((e: unknown) => e)
    await vi.waitFor(() => expect(calls()).toContain('auth/refresh'))
    await logoutSession()
    setAccessToken('new')
    answer(new Response('{}', { status: 401 }))
    await waiting
    expect(getAccessToken()).toBe('new')
    expect(onAuthFailure).not.toHaveBeenCalled()
  })

  it('ignores a late 401 of a request from before the login', async () => {
    let answer!: (res: Response) => void
    fetchMock.mockReturnValue(new Promise((resolve) => (answer = resolve)))
    const old = apiJson('/api/accounts').catch((e: unknown) => e)
    setAccessToken('new')
    answer(new Response('', { status: 401 }))
    expect(await old).toMatchObject({ status: 401 })
    expect(calls()).toEqual(['accounts'])
    expect(getAccessToken()).toBe('new')
  })

  it('logs out anyway when another tab holds its turn too long, or offline', async () => {
    const timeout = vi.spyOn(AbortSignal, 'timeout')
    stubLocks().mockRejectedValue(new DOMException('Timed out', 'TimeoutError'))
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'))
    await logoutSession()
    expect(timeout).toHaveBeenCalledWith(3000)
    expect(calls()).toEqual(['auth/logout'])
    expect(getAccessToken()).toBeNull()
  })

  it.each([true, false])(
    'does not restore the session while it runs, even if it fails (Web Locks: %s)',
    async (locks) => {
      if (locks) stubLocks()
      let failLogout!: (e: Error) => void
      fetchMock.mockImplementation((url) =>
        String(url).endsWith('/logout')
          ? new Promise((_, reject) => (failLogout = reject))
          : Promise.resolve(tokens('restored')),
      )
      const logout = logoutSession()
      const settled = vi.fn()
      const refresh = refreshAccessToken().catch((e: unknown) => e)
      void refresh.then(settled)
      await vi.waitFor(() => expect(calls()).toEqual(['auth/logout']))
      expect(settled).not.toHaveBeenCalled()
      failLogout(new TypeError('Failed to fetch'))
      await logout
      expect(await refresh).toBeInstanceOf(AuthExpiredError)
      expect(getAccessToken()).toBeNull()
      expect(calls()).toEqual(['auth/logout'])
      // Over: a later refresh is a normal one again
      await expect(refreshAccessToken()).resolves.toBe('restored')
    },
  )

  it('sends one request for two clicks', async () => {
    fetchMock.mockImplementation(async () => loggedOut())
    await Promise.all([logoutSession(), logoutSession()])
    expect(calls()).toEqual(['auth/logout'])
  })

  it('still ends an expired session and reports it once', async () => {
    fetchMock.mockImplementation(async () => new Response('{}', { status: 401 }))
    await Promise.allSettled([apiJson('/api/accounts'), apiJson('/api/bills')])
    expect(getAccessToken()).toBeNull()
    expect(onAuthFailure).toHaveBeenCalledTimes(1)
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
