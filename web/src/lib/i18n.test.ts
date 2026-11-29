import { beforeEach, describe, expect, it } from 'vitest'
import { de } from '@/locales/de'
import { en } from '@/locales/en'
import { formatDate, formatNumber, resolveLocale, setLocale, t } from './i18n'

describe('i18n', () => {
  beforeEach(() => setLocale('de', false))

  it('resolves locale: account -> instance default -> browser -> de', () => {
    expect(resolveLocale('en', 'de', 'de-DE')).toBe('en')
    expect(resolveLocale(undefined, 'en', 'de-DE')).toBe('en')
    expect(resolveLocale(undefined, undefined, 'en-US')).toBe('en')
    expect(resolveLocale(undefined, undefined, 'fr-FR')).toBe('de')
    expect(resolveLocale()).toBe('de')
  })

  it('keeps both dictionaries in sync', () => {
    expect(Object.keys(en).sort()).toEqual(Object.keys(de).sort())
  })

  it('returns the active text and interpolates variables', () => {
    expect(t('app.pending', { count: 3 })).toBe('3 ausstehend')
    setLocale('en', false)
    expect(t('app.pending', { count: 3 })).toBe('3 pending')
    expect(t('nav.boxes')).toBe('Boxes')
  })

  it('formats dates de-DE / en-GB', () => {
    const date = new Date(2026, 2, 7, 12)
    expect(formatDate(date, 'de')).toBe('07.03.2026')
    expect(formatDate(date, 'en')).toBe('07/03/2026')
  })

  it('uses a decimal comma for German quantities', () => {
    expect(formatNumber(1234.5, 'de')).toBe('1.234,5')
    expect(formatNumber(1234.5, 'en')).toBe('1,234.5')
  })
})
