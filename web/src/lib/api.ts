import { localeTag, t, type MessageKey } from './i18n'

export const APP_VERSION = import.meta.env.VITE_APP_VERSION ?? '0.1.0'
// The Go server accepts sync clients whose major version is 1 (checkClientVersion).
export const CLIENT_HEADER = `v1.${APP_VERSION}`

export class ApiError extends Error {
  status: number
  code?: string
  requestId?: string

  constructor(message: string, status: number, code?: string, requestId?: string) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.code = code
    this.requestId = requestId
  }
}

const CODE_KEYS: Record<string, MessageKey> = {
  unauthorized: 'error.unauthorized',
  forbidden: 'error.forbidden',
  not_found: 'error.not_found',
  invalid: 'error.invalid',
  conflict: 'error.conflict',
  rate_limited: 'error.rate_limited',
  offline_not_supported: 'error.offline_not_supported',
}

function isOfflineFailure(error: unknown): boolean {
  return !(error instanceof ApiError) && error instanceof Error && error.name === 'TypeError'
}

function messageFor(payload: unknown, status: number, code?: string): string {
  if (payload && typeof payload === 'object' && typeof (payload as { message?: unknown }).message === 'string') {
    return (payload as { message: string }).message // localised by the server, F04-05
  }
  if (code && code in CODE_KEYS) return t(CODE_KEYS[code])
  return t('error.request', { status })
}

export async function responseError(response: Response): Promise<ApiError> {
  const text = await response.text()
  let payload: unknown = null
  if (text) {
    try { payload = JSON.parse(text) } catch { payload = text }
  }
  const code = payload && typeof payload === 'object' && typeof (payload as { error?: unknown }).error === 'string'
    ? (payload as { error: string }).error
    : undefined
  return new ApiError(
    messageFor(payload, response.status, code), response.status, code,
    response.headers.get('X-Request-Id') ?? undefined,
  )
}

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  const headers: Record<string, string> = {
    'X-Kellerkind-Client': CLIENT_HEADER,
    'Accept-Language': localeTag(),
  }
  if (body !== undefined) headers['Content-Type'] = 'application/json'

  let response: Response
  try {
    response = await fetch(`/api${path}`, {
      method,
      credentials: 'include',
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    })
  } catch (error) {
    if (isOfflineFailure(error)) throw new ApiError(t('app.offline'), 0, 'offline')
    throw error
  }

  const text = await response.text()
  let payload: unknown = null
  if (text) {
    try {
      payload = JSON.parse(text)
    } catch {
      payload = text
    }
  }
  if (!response.ok) {
    const code = payload && typeof payload === 'object' && typeof (payload as { error?: unknown }).error === 'string'
      ? (payload as { error: string }).error
      : undefined
    throw new ApiError(
      messageFor(payload, response.status, code), response.status, code,
      response.headers.get('X-Request-Id') ?? undefined,
    )
  }
  return payload as T
}

export const api = {
  get: <T>(path: string) => request<T>('GET', path),
  post: <T>(path: string, body?: unknown) => request<T>('POST', path, body ?? {}),
  put: <T>(path: string, body: unknown) => request<T>('PUT', path, body),
  delete: <T>(path: string) => request<T>('DELETE', path),
}

export function errorMessage(error: unknown): string {
  return error instanceof Error && error.message ? error.message : t('error.title')
}
