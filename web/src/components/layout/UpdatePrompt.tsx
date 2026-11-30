import { RefreshCw } from 'lucide-react'
import { useT } from '@/lib/i18n'
import { pwa, useNeedRefresh } from '@/pwa'
import { Button } from '@/components/ui/button'

export function UpdatePrompt() {
  const t = useT()
  const needRefresh = useNeedRefresh()
  if (!needRefresh) return null

  return (
    <div
      data-testid="update-prompt"
      className="print:hidden fixed bottom-24 left-1/2 z-40 flex w-[calc(100%-2rem)] max-w-[400px] -translate-x-1/2 items-center justify-between gap-3 rounded-[20px] border border-primary/30 bg-card p-4 shadow-2xl"
    >
      <p className="text-[13px] font-semibold">{t('update.title')}</p>
      <Button
        size="default"
        onClick={() => {
          void pwa.apply(true)
          pwa.dismiss()
        }}
      >
        <RefreshCw size={15} />
        {t('update.button')}
      </Button>
    </div>
  )
}
