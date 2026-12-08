/* ════════════════════════════════════════
   API CLIENT
   Single gateway to the backend.
   - attaches the access token
   - refreshes it once on 401 and retries
   - surfaces typed errors to the stores
   ════════════════════════════════════════ */

const rawBase = (import.meta.env.VITE_API_BASE_URL as string | undefined)?.trim()
export const API_BASE = (rawBase && rawBase.length ? rawBase : '/api').replace(/\/+$/, '')

const TOKEN_KEY = 'hr-api-token'
const REFRESH_KEY = 'hr-api-refresh'

const safeStorage = {
  get(key: string) {
    try {
      return localStorage.getItem(key)
    } catch {
      return null
    }
  },
  set(key: string, value: string | null) {
    try {
      if (value === null) localStorage.removeItem(key)
      else localStorage.setItem(key, value)
    } catch {
      /* storage unavailable */
    }
  },
}

let accessToken: string | null = safeStorage.get(TOKEN_KEY)
let refreshToken: string | null = safeStorage.get(REFRESH_KEY)
let refreshing: Promise<boolean> | null = null

export const getAccessToken = () => accessToken
export const getRefreshToken = () => refreshToken

export function setTokens(token: string | null, refresh: string | null = refreshToken) {
  accessToken = token
  refreshToken = refresh
  safeStorage.set(TOKEN_KEY, token)
  safeStorage.set(REFRESH_KEY, refresh)
}

export function clearTokens() {
  setTokens(null, null)
}

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly details?: unknown,
  ) {
    super(message)
    this.name = 'ApiError'
  }
}

function currentTenant() {
  if (typeof window === 'undefined') return undefined
  return new URLSearchParams(window.location.search).get('tenant') ?? undefined
}

function authHeaders(): Record<string, string> {
  const headers: Record<string, string> = {}
  if (accessToken) headers.Authorization = `Bearer ${accessToken}`
  const tenant = currentTenant()
  if (tenant) headers['X-Tenant'] = tenant
  return headers
}

interface RequestOptions {
  method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE'
  body?: unknown
  formData?: FormData
  signal?: AbortSignal
  /** Skip the automatic refresh/retry pass. */
  noRetry?: boolean
}

async function parse<T>(response: Response): Promise<T> {
  if (response.status === 204) return undefined as T
  const text = await response.text()
  if (!text) return undefined as T
  try {
    return JSON.parse(text) as T
  } catch {
    return text as unknown as T
  }
}

async function refreshSession(): Promise<boolean> {
  if (!refreshToken) return false
  if (!refreshing) {
    refreshing = (async () => {
      try {
        const res = await fetch(`${API_BASE}/auth/refresh`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ refreshToken }),
        })
        if (!res.ok) {
          clearTokens()
          return false
        }
        const data = (await res.json()) as { token: string; refreshToken: string }
        setTokens(data.token, data.refreshToken)
        return true
      } catch {
        return false
      } finally {
        /* allow a later refresh attempt */
        setTimeout(() => { refreshing = null }, 0)
      }
    })()
  }
  return refreshing
}

export async function api<T = unknown>(path: string, options: RequestOptions = {}): Promise<T> {
  const { method = 'GET', body, formData, signal, noRetry } = options
  const headers = authHeaders()
  let payload: BodyInit | undefined

  if (formData) {
    payload = formData
  } else if (body !== undefined) {
    headers['Content-Type'] = 'application/json'
    payload = JSON.stringify(body)
  }

  let response: Response
  try {
    response = await fetch(`${API_BASE}${path}`, { method, headers, body: payload, signal })
  } catch {
    throw new ApiError(0, 'NETWORK_ERROR', 'تعذّر الاتصال بالخادم، تحقق من الشبكة')
  }

  if (response.status === 401 && !noRetry) {
    const refreshed = await refreshSession()
    if (refreshed) return api<T>(path, { ...options, noRetry: true })
  }

  const data = await parse<{ error?: { code?: string; message?: string; details?: unknown } } & T>(response)

  if (!response.ok) {
    const error = (data as { error?: { code?: string; message?: string; details?: unknown } })?.error
    throw new ApiError(
      response.status,
      error?.code ?? 'REQUEST_FAILED',
      error?.message ?? 'حدث خطأ غير متوقع',
      error?.details,
    )
  }

  return data as T
}

export const apiGet = <T>(path: string) => api<T>(path)
export const apiPost = <T>(path: string, body?: unknown) => api<T>(path, { method: 'POST', body })
export const apiPatch = <T>(path: string, body?: unknown) => api<T>(path, { method: 'PATCH', body })
export const apiPut = <T>(path: string, body?: unknown) => api<T>(path, { method: 'PUT', body })
export const apiDelete = <T>(path: string) => api<T>(path, { method: 'DELETE' })

/** Authenticated file download → object URL the browser can open. */
export async function fetchFileUrl(path: string): Promise<string> {
  const response = await fetch(`${API_BASE}${path}`, { headers: authHeaders() })
  if (!response.ok) {
    throw new ApiError(response.status, 'DOWNLOAD_FAILED', 'تعذّر تحميل الملف')
  }
  const blob = await response.blob()
  return URL.createObjectURL(blob)
}
