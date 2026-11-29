import { Languages } from 'lucide-react'
import { useLocale, useT } from '@/lib/i18n'
import { chooseLocale } from '@/lib/preferences'
import { cn } from '@/lib/utils'

export function LanguageToggle() {
  const t = useT()
  const locale = useLocale()

  return (
    <div
      role="group"
      aria-label={t('lang.title')}
      className="flex gap-2 rounded-[18px] border border-white/[.07] bg-secondary p-2"
    >
      {(['de', 'en'] as const).map((lang) => (
        <button
          key={lang}
          type="button"
          aria-pressed={locale === lang}
          onClick={() => chooseLocale(lang)}
          className={cn(
            'flex min-h-12 flex-1 items-center justify-center gap-2 rounded-xl px-3 text-xs transition-colors',
            locale === lang ? 'bg-primary font-bold text-primary-foreground' : 'text-muted-foreground',
          )}
        >
          <Languages size={15} />
          {t(lang === 'de' ? 'lang.de' : 'lang.en')}
        </button>
      ))}
    </div>
  )
}
