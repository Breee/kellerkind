// Ported from Wedwise (MIT, Julian Wachter); see NOTICE.md.
import { Copy } from 'lucide-react'
import { copyText } from '@/lib/clipboard'
import { useT } from '@/lib/i18n'
import { Button } from '@/components/ui/button'

// Shown after a failed passkey attempt: browsers inside chat apps cannot reach
// the device's passkeys, and nothing tells the page beforehand.
export function PasskeyHelp() {
  const t = useT()
  return (
    <div role="note" className="card space-y-2 p-3 text-[11px] leading-relaxed text-muted-foreground">
      <p>{t('login.passkey.help')}</p>
      <Button
        type="button"
        variant="outline"
        size="default"
        className="w-full"
        onClick={() => void copyText(location.href)}
      >
        <Copy size={14} />
        {t('users.link.copy')}
      </Button>
    </div>
  )
}
