import {
  browserSupportsWebAuthn,
  browserSupportsWebAuthnAutofill,
  startAuthentication,
  startRegistration,
} from '@simplewebauthn/browser'
import { api } from './api'

type RegistrationOptions = Parameters<typeof startRegistration>[0]['optionsJSON']
type AuthenticationOptions = Parameters<typeof startAuthentication>[0]['optionsJSON']

export interface PasskeyBegin {
  session_id: string
  options: unknown
}

export function webauthnSupported(): boolean {
  return browserSupportsWebAuthn()
}

export async function autofillSupported(): Promise<boolean> {
  return webauthnSupported() && browserSupportsWebAuthnAutofill()
}

// The server's `options` is already the inner optionsJSON object. Tolerate a
// `publicKey` envelope as well (some WebAuthn libraries return that shape).
function optionsJSON(options: unknown): RegistrationOptions & AuthenticationOptions {
  const envelope = options as { publicKey?: unknown }
  return (envelope?.publicKey ?? options) as RegistrationOptions & AuthenticationOptions
}

export async function registerPasskey(begin: PasskeyBegin, name?: string) {
  const credential = await startRegistration({ optionsJSON: optionsJSON(begin.options) })
  return { session_id: begin.session_id, credential, ...(name ? { name } : {}) }
}

export async function signPasskey(begin: PasskeyBegin, autofill = false) {
  return startAuthentication({
    optionsJSON: optionsJSON(begin.options),
    useBrowserAutofill: autofill,
    verifyBrowserAutofillInput: false,
  })
}

export const passkeyApi = {
  loginBegin: () => api.post<PasskeyBegin>('/passkey/begin'),
  loginFinish: (body: { session_id: string; credential: unknown }) => api.post<LoginResult>('/passkey', body),
  setupBegin: (token: string) => api.post<PasskeyBegin>(`/setup/${encodeURIComponent(token)}/passkey/begin`),
  setupFinish: (token: string, body: { session_id: string; credential: unknown }) =>
    api.post<SetupResult>(`/setup/${encodeURIComponent(token)}/passkey`, body),
  addBegin: () => api.post<PasskeyBegin>('/me/passkey/begin'),
  addFinish: (body: { session_id: string; credential: unknown; name?: string }) =>
    api.post<PasskeyRecord>('/me/passkey', body),
}

export interface LoginResult {
  authenticated?: boolean
  id?: string
  username?: string
  display_name?: string
  role?: string
  locale?: string
  permissions?: string[]
  has_totp?: boolean
  has_passkey?: boolean
  two_factor_setup_required?: boolean
}

export interface SetupResult {
  signed_in: boolean
  two_factor_setup_required: boolean
}

export interface PasskeyRecord {
  id: number | string
  name: string
  created_at: string
  last_used_at?: string | null
}
