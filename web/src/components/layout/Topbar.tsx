import { useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { CircleAlert, WifiOff } from 'lucide-react'
import { instanceQuery } from '@/lib/queries'
import { useT } from '@/lib/i18n'
import type { Me } from '@/lib/auth'
import { useOnline } from '@/lib/online'
import { useSyncStatus } from '@/replica/hooks'
import { PendingQueue } from '@/components/PendingQueue'
import { Badge } from '@/components/ui/badge'
import { InstallButton } from '@/components/InstallButton'
import logo from '@/assets/brand/logo-on-dark.svg'

export function Topbar({ me }: { me: Me | null }) {
  const t = useT()
  const online = useOnline()
  const sync = useSyncStatus()
  const syncError = online && ['degraded', 'auth', 'app_version', 'quota'].includes(sync.state)
  const { data: instance } = useQuery(instanceQuery)
  const household = (instance?.household_name || me?.householdName || '').trim()
  const named = household !== '' && household.toLowerCase() !== 'kellerkind'

  return (
    <header data-testid="topbar" className="sticky top-0 z-20 flex h-14 items-center justify-between gap-3 border-b border-white/[.07] bg-background/95 px-5 backdrop-blur-xl">
      <Link to="/boxes" className={`inline-flex min-h-11 min-w-0 flex-col justify-center text-left ${named ? '' : 'md:hidden'}`}>
        <img src={logo} alt="Kellerkind" className="h-[22px] w-auto md:hidden" />
        {named && (
          <span data-testid="topbar-household" className="mt-0.5 block max-w-full truncate text-[10px] uppercase tracking-[.15em] text-muted-foreground">
            {household}
          </span>
        )}
      </Link>
      <div className="ml-auto flex shrink-0 items-center gap-2">
        <InstallButton />
        {syncError ? (
          <Badge variant="offline" data-testid="sync-error-indicator" title={sync.errorDetails || t('sync.degraded')}>
            <CircleAlert size={12} />
            {t('sync.degraded')}
          </Badge>
        ) : online ? (
          <span className="size-2 rounded-full bg-primary" aria-label={t('app.online')} />
        ) : (
          <Badge variant="offline">
            <WifiOff size={12} />
            {t('app.offline')}
          </Badge>
        )}
        <PendingQueue />
      </div>
    </header>
  )
}
