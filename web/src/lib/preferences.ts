import { api } from './api'
import { setLocale, type Locale } from './i18n'

// Local preference is written immediately; the server update is best effort
// and can be retried/queued by a later sync feature.
export function chooseLocale(locale: Locale): void {
  setLocale(locale)
  void api.put('/me/locale', { locale }).catch(() => undefined)
}
