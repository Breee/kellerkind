import { useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { WifiOff } from 'lucide-react'
import { instanceQuery } from '@/lib/queries'
import { useT } from '@/lib/i18n'
import type { Me } from '@/lib/auth'
import { useOnline } from '@/lib/online'
import { usePendingCount } from '@/lib/pending'
import { Badge } from '@/components/ui/badge'
import { InstallButton } from '@/components/InstallButton'
import logo from '@/assets/brand/logo-on-dark.svg'

export function Topbar({ me }: { me: Me | null }) {
  const t = useT()
  const online = useOnline()
  const pending = usePendingCount()
  const { data: instance } = useQuery(instanceQuery)

  return (
    <header className="sticky top-0 z-20 flex items-center justify-between gap-3 border-b border-white/[.07] bg-background/95 px-5 py-3.5 backdrop-blur-xl">
      <Link to="/boxes" className="inline-flex min-h-11 min-w-0 flex-col justify-center text-left">
        <img src={logo} alt="Kellerkind" className="h-[22px] w-auto md:hidden" />
        <span className="mt-0.5 block max-w-full truncate text-[10px] uppercase tracking-[.15em] text-muted-foreground">
          {instance?.household_name || me?.householdName || t('app.household')}
        </span>
      </Link>
      <div className="flex shrink-0 items-center gap-2">
        <InstallButton />
        {online ? (
          <span className="size-2 rounded-full bg-primary" aria-label={t('app.online')} />
        ) : (
          <Badge variant="offline">
            <WifiOff size={12} />
            {t('app.offline')}
          </Badge>
        )}
        {pending > 0 && (
          <span
            className="flex size-6 items-center justify-center rounded-full bg-primary text-[10px] font-bold text-primary-foreground"
            title={t('app.pending', { count: pending })}
          >
            {pending}
          </span>
        )}
      </div>
    </header>
  )
}
