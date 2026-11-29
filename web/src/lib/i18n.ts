import { useSyncExternalStore } from 'react'
import { de } from '@/locales/de'
import { en } from '@/locales/en'

export type Locale = 'de' | 'en'
export type MessageKey = keyof typeof de

const CHOICE = 'kellerkind:locale'
const dictionaries: Record<Locale, Record<MessageKey, string>> = { de, en }

let current: Locale = 'de'
const listeners = new Set<() => void>()

function notify() {
  listeners.forEach((fn) => fn())
}

export function subscribeLocale(fn: () => void): () => void {
  listeners.add(fn)
  return () => {
    listeners.delete(fn)
  }
}

export function getLocale(): Locale {
  return current
}

function isLocale(value: string | null | undefined): value is Locale {
  return value === 'de' || value === 'en'
}

export function setLocale(locale: Locale, persist = true): void {
  const changed = current !== locale
  current = locale
  if (typeof document !== 'undefined') document.documentElement.lang = locale
  if (persist && typeof localStorage !== 'undefined') localStorage.setItem(CHOICE, locale)
  if (changed) notify()
}

// Chain: account.locale -> instance default -> browser language -> de.
export function resolveLocale(meLocale?: string, defaultLocale?: string, navigatorLanguage?: string): Locale {
  if (isLocale(meLocale)) return meLocale
  if (isLocale(defaultLocale)) return defaultLocale
  return navigatorLanguage?.toLowerCase().startsWith('en') ? 'en' : 'de'
}

export function getStoredLocale(): Locale | null {
  const stored = typeof localStorage !== 'undefined' ? localStorage.getItem(CHOICE) : null
  return isLocale(stored) ? stored : null
}

// A sign-in starts from the account's language. Later changes on this device
// win locally and are pushed to the server by chooseLocale (F04).
export function adoptAccountLocale(meLocale?: string): void {
  if (isLocale(meLocale)) setLocale(meLocale)
}

// A choice made on this device is the local replica of the preference (F04-03).
export function initLocale(meLocale?: string, defaultLocale?: string): Locale {
  const stored = typeof localStorage !== 'undefined' ? localStorage.getItem(CHOICE) : null
  const next = isLocale(stored)
    ? stored
    : resolveLocale(
        meLocale,
        defaultLocale,
        typeof navigator !== 'undefined' ? navigator.language : undefined,
      )
  setLocale(next, false)
  return next
}

export function t(key: MessageKey, vars?: Record<string, string | number>): string {
  const text = dictionaries[current][key]
  if (!vars) return text
  return text.replace(/\{(\w+)\}/g, (match, name: string) => (name in vars ? String(vars[name]) : match))
}

export function useT() {
  useSyncExternalStore(subscribeLocale, getLocale, getLocale)
  return t
}

export function useLocale(): Locale {
  return useSyncExternalStore(subscribeLocale, getLocale, getLocale)
}

export function localeTag(locale: Locale = current): string {
  return locale === 'en' ? 'en-GB' : 'de-DE'
}

export function formatDate(value: Date | string | number, locale: Locale = current): string {
  return new Intl.DateTimeFormat(localeTag(locale), {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(new Date(value))
}

export function formatNumber(value: number, locale: Locale = current, options?: Intl.NumberFormatOptions): string {
  return new Intl.NumberFormat(localeTag(locale), options).format(value)
}
