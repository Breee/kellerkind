import { useEffect, useState, useSyncExternalStore } from 'react'
import { Download } from 'lucide-react'
import { useT } from '@/lib/i18n'
import { getInstallOffer, subscribeInstall, takeInstallOffer } from '@/lib/install'
import { Button } from '@/components/ui/button'
import { Sheet } from '@/components/Sheet'

function isStandalone() {
  return matchMedia('(display-mode: standalone)').matches || ('standalone' in navigator && navigator.standalone === true)
}

// iPadOS reports itself as a Mac; a Mac has no touch points.
function isIos() {
  return /iphone|ipad|ipod/i.test(navigator.userAgent) || (/macintosh/i.test(navigator.userAgent) && navigator.maxTouchPoints > 1)
}

// F01-08: shown while the app is not installed.
export function InstallButton() {
  const t = useT()
  const offer = useSyncExternalStore(subscribeInstall, getInstallOffer, getInstallOffer)
  const [installed, setInstalled] = useState(isStandalone)
  const [help, setHelp] = useState(false)

  useEffect(() => {
    const onInstalled = () => setInstalled(true)
    window.addEventListener('appinstalled', onInstalled)
    return () => window.removeEventListener('appinstalled', onInstalled)
  }, [])

  if (installed) return null

  return (
    <>
      <Button variant="outline" className="px-3.5 text-[12px]" data-testid="install-button" aria-label={t('install.title')}
        onClick={() => (offer ? void takeInstallOffer() : setHelp(true))}>
        <Download size={15} />
        {t('install.button')}
      </Button>
      {help && (
        <Sheet title={t('install.title')} testId="install-sheet" onClose={() => setHelp(false)}>
          <p className="text-[13px] leading-relaxed">
            {t(!window.isSecureContext ? 'install.insecure' : isIos() ? 'install.iosSteps' : 'install.hint')}
          </p>
        </Sheet>
      )}
    </>
  )
}
