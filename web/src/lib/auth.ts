import { redirect } from '@tanstack/react-router'
import { queryOptions, type QueryClient } from '@tanstack/react-query'
import { api, ApiError } from './api'

export interface Me {
  authenticated: boolean
  id?: string
  username?: string
  display_name?: string
  /** Kept for the shell's cached identity from before snake_case was adopted. */
  displayName?: string
  role?: 'admin' | 'member'
  locale?: string
  permissions?: string[]
  has_totp?: boolean
  has_passkey?: boolean
  has_password?: boolean
  two_factor_setup_required?: boolean
  householdName?: string
}

const CACHE_KEY = 'kellerkind:me'

export function normalizeMe(raw: Me): Me {
  return {
    ...raw,
    displayName: raw.display_name ?? raw.displayName,
    two_factor_setup_required: raw.two_factor_setup_required ?? false,
  }
}

export function loadCachedMe(): Me | null {
  try {
    const raw = localStorage.getItem(CACHE_KEY)
    if (!raw) return null
    const me = normalizeMe(JSON.parse(raw) as Me)
    return me.authenticated ? me : null
  } catch {
    return null
  }
}

export function cacheMe(me: Me): void {
  if (me.authenticated) localStorage.setItem(CACHE_KEY, JSON.stringify(me))
  else localStorage.removeItem(CACHE_KEY)
}

export function clearCachedMe(): void {
  localStorage.removeItem(CACHE_KEY)
}

export const meQuery = queryOptions({
  queryKey: ['me'],
  queryFn: async (): Promise<Me> => {
    const me = normalizeMe(await api.get<Me>('/me'))
    cacheMe(me)
    return me
  },
  retry: false,
  staleTime: 30_000,
})

// A device that signed in once keeps opening the app offline from the replica.
// Only a definite online 401/403 ends the session.
export async function getIdentity(queryClient: QueryClient): Promise<Me | null> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) return loadCachedMe()
  try {
    const me = await queryClient.ensureQueryData(meQuery)
    if (!me.authenticated) {
      clearCachedMe()
      return null
    }
    return me
  } catch (error) {
    if (error instanceof ApiError && (error.code === 'offline' || error.status === 0 || error.status >= 500)) {
      return loadCachedMe()
    }
    clearCachedMe()
    return null
  }
}

export async function logout(queryClient: QueryClient): Promise<void> {
  await api.post('/logout').catch(() => undefined)
  clearCachedMe()
  queryClient.setQueryData(meQuery.queryKey, { authenticated: false } satisfies Me)
}

// #64: admin-only screens (Benutzer, Haushalt) are hidden for non-admins.
export function isAdmin(me: Me | null | undefined): boolean {
  if (!me) return false
  return me.role === 'admin' || me.permissions?.includes('user.manage') === true
}

export async function requireAdmin(queryClient: QueryClient): Promise<Me> {
  const me = await queryClient.ensureQueryData(meQuery)
  if (!me.authenticated) throw redirect({ to: '/login' })
  if (!isAdmin(me)) throw redirect({ to: '/scan' })
  return me
}
