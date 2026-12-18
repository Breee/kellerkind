import { Link } from '@tanstack/react-router'
import { useEffect, useState } from 'react'
import { AlertTriangle, CloudOff, Copy, Database, RefreshCw, X } from 'lucide-react'
import { copyText } from '@/lib/clipboard'
import { useT } from '@/lib/i18n'
import { useSyncStatus, usePendingCount } from '@/replica/hooks'
import { acceptUserSwitch, dismissConflict, dismissSwitch, dismissSyncError } from '@/replica/sync'
import { Button } from '@/components/ui/button'

export function SyncBanners({ meId }: { meId: string }) {
  const t = useT()
  const status = useSyncStatus()
  const pending = usePendingCount()
  const [copied, setCopied] = useState(false)
  useEffect(() => { setCopied(false) }, [status.errorDetails])

  return (
    <div className="print:hidden fixed bottom-20 left-1/2 z-40 flex w-[calc(100%-2rem)] max-w-[400px] -translate-x-1/2 flex-col gap-2 md:bottom-6">
      {status.switchUser && (
        <div data-testid="sync-switch" className="card border-warning/30 p-4 text-[12px]">
          <p>{t('sync.switch')}</p>
          <div className="mt-3 flex gap-2">
            <Button className="flex-1" onClick={() => void acceptUserSwitch(meId)}>
              {t('sync.switch.confirm')}
            </Button>
            <Button variant="outline" onClick={dismissSwitch}>{t('sync.switch.cancel')}</Button>
          </div>
        </div>
      )}
      {status.state === 'auth' && (
        <Link to="/login" data-testid="sync-auth" className="card flex items-center gap-2 border-warning/30 p-4 text-[12px] font-semibold">
          <CloudOff size={16} className="text-warning" />
          {t('sync.auth')}
          {pending > 0 && <span className="ml-auto text-warning">{pending}</span>}
        </Link>
      )}
      {status.state === 'app_version' && (
        <div data-testid="sync-app-version" className="card flex items-center gap-2 border-destructive/30 p-4 text-[12px] font-semibold">
          <AlertTriangle size={16} className="text-destructive" />
          {t('sync.appVersion')}
        </div>
      )}
      {status.state === 'degraded' && (
        <div data-testid="sync-degraded" role="alert" className="card space-y-2 border-warning/30 p-4 text-[12px]">
          <p className="flex items-start gap-2 font-semibold"><RefreshCw className="mt-0.5 shrink-0" size={16} />{t('sync.degraded')}</p>
          {status.errorDetails && (
            <>
              <pre data-testid="sync-error-details" className="max-h-32 overflow-auto whitespace-pre-wrap break-words rounded bg-muted p-2 font-mono text-[11px] select-text">{status.errorDetails}</pre>
              <div className="flex flex-wrap gap-2">
                <Button variant="outline" onClick={() => void copyText(status.errorDetails!).then(setCopied)}>
                  <Copy size={14} />{copied ? t('sync.copied') : t('sync.copy')}
                </Button>
                <Button variant="ghost" aria-label={t('sync.dismissError')} onClick={() => void dismissSyncError()}><X size={16} /></Button>
              </div>
            </>
          )}
        </div>
      )}
      {status.state === 'quota' && (
        <div className="card flex items-center gap-2 border-destructive/30 p-3 text-[11px]">
          <Database size={14} className="text-destructive" /> {t('sync.quota')}
        </div>
      )}
      {status.conflict && (
        <div data-testid="conflict-toast" role="alert" className="card flex items-center gap-2 border-warning/30 p-4 text-[12px]">
          <AlertTriangle size={16} className="shrink-0 text-warning" />
          <span className="flex-1">{status.conflict.text}</span>
          <button aria-label={t('sync.dismiss')} onClick={dismissConflict} className="flex size-11 shrink-0 items-center justify-center rounded-full text-muted-foreground">
            <X size={16} />
          </button>
        </div>
      )}
    </div>
  )
}
