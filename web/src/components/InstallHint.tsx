import { useSyncExternalStore } from 'react'
import { Download } from 'lucide-react'
import { useT } from '@/lib/i18n'
import { getInstallOffer, subscribeInstall, takeInstallOffer } from '@/lib/install'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'

export function InstallHint() {
  const t = useT()
  const offer = useSyncExternalStore(subscribeInstall, getInstallOffer, getInstallOffer)

  return (
    <Card className="p-4">
      <p className="flex items-center gap-2 text-[13px] font-semibold">
        <Download size={17} className="text-primary" />
        {t('install.title')}
      </p>
      {offer ? (
        <Button className="mt-4" onClick={() => void takeInstallOffer()}>
          {t('install.button')}
        </Button>
      ) : (
        <>
          <p className="mt-2 text-[11px] leading-relaxed text-muted-foreground">{t('install.hint')}</p>
          <p className="mt-1 text-[11px] leading-relaxed text-muted-foreground">{t('install.ios')}</p>
        </>
      )}
    </Card>
  )
}
