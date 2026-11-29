import { api } from './api'
import { setLocale, type Locale } from './i18n'

// The local choice is the replica of the preference. A failed PUT stays
// queued and is retried on the next connection (F04-03, offline).
const PENDING = 'kellerkind:locale:pending'
let flushing = false

function pendingLocale(): Locale | null {
  try {
    const value = localStorage.getItem(PENDING)
    return value === 'de' || value === 'en' ? value : null
  } catch {
    return null
  }
}

export function chooseLocale(locale: Locale): void {
  setLocale(locale)
  try {
    localStorage.setItem(PENDING, locale)
  } catch {
    // The in-memory locale still changes when storage is unavailable.
  }
  void flushPendingLocale()
}

export async function flushPendingLocale(): Promise<void> {
  const locale = pendingLocale()
  if (!locale || flushing || (typeof navigator !== 'undefined' && !navigator.onLine)) return
  flushing = true
  try {
    await api.put('/me/locale', { locale })
    localStorage.removeItem(PENDING)
  } catch {
    // Keep the choice queued until the next connection.
  } finally {
    flushing = false
  }
}

if (typeof window !== 'undefined') {
  window.addEventListener('online', () => void flushPendingLocale())
}
