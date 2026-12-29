/** Same-origin API via Caddy: build with VITE_API_URL=relative. Else absolute base or local dev default. */
function resolveApiBaseUrl(): string {
  const raw = import.meta.env.VITE_API_URL as string | undefined
  if (raw === 'relative') return ''
  if (raw !== undefined && raw !== '') return raw
  return 'http://localhost:8080'
}

const baseUrl = resolveApiBaseUrl()
const baseUrlLabel = baseUrl === '' ? 'same origin (/api)' : baseUrl

export type RequestInitWithAuth = RequestInit & { skipAuth?: boolean }

/**
 * Access token lives in memory only. The refresh token is an HttpOnly cookie set by the API
 * (scoped to /api/auth) — JavaScript never sees or stores it, so a reload restores the session via
 * a cookie-based refresh instead of reading anything from localStorage.
 */
let accessToken: string | null = null
let refreshPromise: Promise<string> | null = null
let logoutPromise: Promise<void> | null = null
/**
 * Changes when a session starts or ends (login, logout, expiry), not on refresh. A request or refresh started in another
 * session must not touch the current one.
 */
let sessionGeneration = 0
let onAuthFailure: (() => void) | null = null

/** The refresh token is invalid, expired or revoked: the user must log in again. */
export class AuthExpiredError extends Error {
  constructor(message = 'Session expired') {
    super(message)
    this.name = 'AuthExpiredError'
  }
}

/**
 * The API can't be reached: the request failed at the network level, or the reverse proxy answered
 * 502/503/504 because the API behind it is down. The message is shown to the user as is; the
 * technical detail goes to the console.
 */
export class NetworkError extends Error {
  constructor(message = "Can't connect to Zenmo right now. Check your connection and try again.") {
    super(message)
    this.name = 'NetworkError'
  }
}

/** The API answered with an error status; `message` is the API's own text, ready to show. */
export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message)
    this.name = 'ApiError'
  }
}

/** `fetch` rejects with a TypeError whose message depends on the browser (Chrome, Safari, Firefox). */
function isFetchNetworkFailure(e: unknown): boolean {
  if (!(e instanceof Error)) return false
  const msg = e.message
  return msg === 'Failed to fetch' || msg === 'Load failed' || msg.includes('NetworkError')
}

/** Statuses a reverse proxy (Caddy) returns when the API behind it is down or unreachable. */
function isGatewayStatus(status: number): boolean {
  return status === 502 || status === 503 || status === 504
}

function logUnreachable(path: string, detail: unknown) {
  console.error(
    `Cannot reach API at ${baseUrlLabel} (${path}). Is the backend running? CORS must allow this origin.`,
    detail,
  )
}

export function setAccessToken(access: string) {
  accessToken = access
  refreshPromise = null
  sessionGeneration++
}

export function clearTokens() {
  accessToken = null
  refreshPromise = null
  sessionGeneration++
}

export function getAccessToken(): string | null {
  return accessToken
}

/** Called when a request fails because the session can no longer be refreshed. */
export function setAuthFailureHandler(handler: () => void) {
  onAuthFailure = handler
}

async function doRefresh(generation: number): Promise<string> {
  // The session can end while this waits for its turn or for the answer
  const checkSession = () => {
    if (generation !== sessionGeneration) throw new AuthExpiredError()
  }
  checkSession()
  // The API can't be reached: the session may still be valid, so keep it (the caller shows Retry, not login).
  let res: Response
  try {
    res = await fetch(`${baseUrl}/api/auth/refresh`, { method: 'POST', credentials: 'include' })
  } catch (e) {
    if (!isFetchNetworkFailure(e)) throw e
    logUnreachable('/api/auth/refresh', e)
    throw new NetworkError()
  }
  if (!res.ok) {
    const err = await res.json().catch(() => ({}))
    if (isGatewayStatus(res.status) && !err.message) {
      logUnreachable('/api/auth/refresh', `HTTP ${res.status}`)
      throw new NetworkError()
    }
    if (res.status === 400 || res.status === 401) throw new AuthExpiredError(err.message)
    throw new Error(err.message || `Refresh failed (HTTP ${res.status})`)
  }
  const data = await res.json()
  checkSession()
  accessToken = data.accessToken
  return data.accessToken
}

/** Longest waits for another tab's turn, so that one stuck tab can't block the others. */
const REFRESH_WAIT_MS = 10_000
const LOGOUT_WAIT_MS = 3_000

/**
 * Runs what changes the refresh cookie in one tab at a time. The tabs share the cookie and the API accepts each token
 * once: of two parallel refreshes one would get a 401 and go to login, and a logout during a refresh would send the
 * already replaced token, which revokes nothing. The tab that waited sends the cookie the first one received.
 */
async function inTurn<T>(waitMs: number, action: () => Promise<T>): Promise<T> {
  // Only in secure contexts (HTTPS, localhost); elsewhere, e.g. a dev server opened over the LAN, tabs don't wait.
  if (!navigator.locks) return action()
  let started = false
  try {
    return await navigator.locks.request('zenmo-refresh', { signal: AbortSignal.timeout(waitMs) }, () => {
      started = true
      return action()
    })
  } catch (e) {
    if (started) throw e
    return action()
  }
}

/** Single-flight: parallel 401s share one refresh call (the refresh token rotates on every use). */
export async function refreshAccessToken(): Promise<string> {
  // The page stays usable while a logout runs: a click then must not restore the session, e.g. if the logout fails.
  // Rejected only once it is done, or the login page could open and a login there be revoked by this logout.
  if (logoutPromise) {
    await logoutPromise
    throw new AuthExpiredError()
  }
  if (!refreshPromise) {
    const generation = sessionGeneration
    const refresh = inTurn(REFRESH_WAIT_MS, () => doRefresh(generation)).finally(() => {
      if (refreshPromise === refresh) refreshPromise = null
    })
    refreshPromise = refresh
  }
  return refreshPromise
}

/**
 * Ends the session here at once, then revokes the refresh token on the server and clears the cookie. Best effort. Waits
 * for a running refresh, also of this tab, so that it revokes the newest token.
 */
export function logoutSession(): Promise<void> {
  clearTokens()
  logoutPromise ??= revokeSession().finally(() => {
    logoutPromise = null
  })
  return logoutPromise
}

async function revokeSession(): Promise<void> {
  try {
    await inTurn(LOGOUT_WAIT_MS, () => fetch(`${baseUrl}/api/auth/logout`, { method: 'POST', credentials: 'include' }))
  } catch {
    /* offline: the cookie stays until it expires */
  }
}

/** The browser's IANA time zone (e.g. `America/New_York`), or undefined when the runtime can't tell. */
function browserTimeZone(): string | undefined {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || undefined
  } catch {
    return undefined
  }
}

export async function apiFetch(path: string, init: RequestInitWithAuth = {}): Promise<Response> {
  const { skipAuth, ...opts } = init
  const url = path.startsWith('http') ? path : `${baseUrl}${path}`

  const doRequest = (token: string | null) => {
    const headers = new Headers(opts.headers)
    if (token) headers.set('Authorization', `Bearer ${token}`)
    // The API computes "today" (statement status, closing dates) in this zone, not the server's (ZEN-063)
    const zone = browserTimeZone()
    if (zone && !headers.has('X-Time-Zone')) headers.set('X-Time-Zone', zone)
    if (!headers.has('Content-Type') && opts.body && typeof opts.body === 'string') {
      headers.set('Content-Type', 'application/json')
    }
    // 'include' so the browser stores/sends the refresh cookie on /api/auth/* (also cross-origin in dev)
    return fetch(url, { credentials: 'include', ...opts, headers })
  }

  const generation = sessionGeneration
  const sessionEnded = () =>
    new Response(JSON.stringify({ message: 'Session expired. Please log in again.' }), { status: 401 })
  let res = await doRequest(skipAuth ? null : accessToken)

  if (!skipAuth && res.status === 401) {
    // Logged out (and maybe in again) meanwhile: neither refresh nor end the current session for this old request
    if (generation !== sessionGeneration) return sessionEnded()
    try {
      const newAccess = await refreshAccessToken()
      res = await doRequest(newAccess)
    } catch (e) {
      if (!(e instanceof AuthExpiredError)) throw e
      if (generation === sessionGeneration) {
        clearTokens()
        onAuthFailure?.()
      }
      return sessionEnded()
    }
  }

  return res
}

export async function apiJson<T>(path: string, init: RequestInitWithAuth = {}): Promise<T> {
  let res: Response
  try {
    res = await apiFetch(path, init)
  } catch (e) {
    if (isFetchNetworkFailure(e)) {
      logUnreachable(path, e)
      throw new NetworkError()
    }
    throw e
  }
  const text = await res.text()
  if (!res.ok) {
    let err: { message?: string; detail?: string; title?: string; error?: string } = {}
    try {
      if (text) err = JSON.parse(text)
    } catch {
      /* ignore */
    }
    const apiMsg = err.message || err.detail || err.title || (typeof err.error === 'string' ? err.error : undefined)
    // The proxy's own 502/503/504 (empty or non-JSON body): the API is down. Keep an API's own 503 message.
    if (isGatewayStatus(res.status) && !apiMsg) {
      logUnreachable(path, `HTTP ${res.status}${text ? `: ${text.slice(0, 200)}` : ''}`)
      throw new NetworkError()
    }
    throw new ApiError(apiMsg || text || `HTTP ${res.status}`, res.status)
  }
  return text ? JSON.parse(text) : (null as T)
}
