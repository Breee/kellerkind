import { queryOptions } from '@tanstack/react-query'
import { api } from './api'
import type { PasskeyRecord } from './webauthn'

export interface User {
  id: string
  username: string
  display_name: string
  role: 'admin' | 'member'
  active: boolean
  locale: string
  created_at: string
  last_seen_at: string | null
  totp: boolean
}

export interface Session {
  id: string
  user_agent: string
  created_at: string
  last_seen_at: string
  expires_at: string
  current: boolean
}

export interface Instance {
  household_name: string
  default_locale: string
  sync_cut: number
}

export const usersQuery = queryOptions({
  queryKey: ['users'],
  queryFn: () => api.get<{ users: User[] }>('/users').then((r) => r.users),
})

export const sessionsQuery = queryOptions({
  queryKey: ['sessions'],
  queryFn: () => api.get<{ sessions: Session[] }>('/me/sessions').then((r) => r.sessions),
})

export const passkeysQuery = queryOptions({
  queryKey: ['passkeys'],
  queryFn: () => api.get<{ passkeys: PasskeyRecord[] }>('/me/passkeys').then((r) => r.passkeys),
})

export const instanceQuery = queryOptions({
  queryKey: ['instance'],
  queryFn: () => api.get<Instance>('/instance'),
})
