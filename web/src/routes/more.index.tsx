import { Link, createFileRoute } from '@tanstack/react-router'
import { CalendarClock, MapPin, Printer, ScanBarcode, Settings, UserRound, Users } from 'lucide-react'
import { useT, type MessageKey } from '@/lib/i18n'
import { Card } from '@/components/ui/card'
import { groupExpiry } from '@/lib/expiry'
import { useQuery } from '@tanstack/react-query'
import { useReplicaList } from '@/replica/hooks'
import { isAdmin, meQuery } from '@/lib/auth'
import type { ItemRow } from '@/replica/types'

type LinkTarget = '/expiry' | '/barcodes' | '/print' | '/more/account' | '/plan' | '/more/users' | '/more/settings'

interface MoreLink {
  to: LinkTarget
  label: MessageKey
  icon: typeof UserRound
  /** Admin-only screen (user admin / household). Hidden from non-admins. #64 */
  admin?: boolean
}

const allLinks: MoreLink[] = [
  { to: '/expiry', label: 'route.expiry.title', icon: CalendarClock },
  { to: '/barcodes', label: 'nav.barcodes', icon: ScanBarcode },
  { to: '/print', label: 'route.print.title', icon: Printer },
  { to: '/more/account', label: 'route.account.title', icon: UserRound },
  { to: '/plan', label: 'route.locations.title', icon: MapPin },
  { to: '/more/users', label: 'route.users.title', icon: Users, admin: true },
  { to: '/more/settings', label: 'route.settings.title', icon: Settings },
]

export const Route = createFileRoute('/more/')({
  component: MoreScreen,
})

function MoreScreen() {
  const t = useT()
  const items = useReplicaList<ItemRow>('item')
  const expiryCount = groupExpiry(items).count
  const { data: me } = useQuery(meQuery)
  const admin = isAdmin(me)
  const links = allLinks.filter((link) => !link.admin || admin)
  return (
    <section className="px-5 pb-28 pt-6">
      <div className="mb-6">
        <p className="eyebrow mb-2">{t('route.more.eyebrow')}</p>
        <h1 className="display-title">
          {t('route.more.heading')}
          <span className="text-primary">.</span>
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">{t('empty.more')}</p>
      </div>
      <Card className="divide-y divide-white/[.06] overflow-hidden">
        {links.map(({ to, label, icon: Icon }) => (
          <Link key={to} to={to} data-tour={`more${to.replaceAll('/', '-')}`} className="flex min-h-14 items-center gap-3 px-4 py-3 text-left">
            <span className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-white/[.05] text-primary">
              <Icon size={17} />
            </span>
            <span className="flex-1 text-[13px] font-semibold">
              {t(label)}
              {to === '/expiry' && expiryCount > 0 && (
                <span data-testid="expiry-count" className="ml-2 rounded-full bg-warning/15 px-2 py-0.5 text-[10px] text-warning">
                  {expiryCount}
                </span>
              )}
            </span>
            <span className="text-primary">›</span>
          </Link>
        ))}
      </Card>
    </section>
  )
}
