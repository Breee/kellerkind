import { Link, useMatchRoute, useNavigate } from '@tanstack/react-router'
import { useQueryClient } from '@tanstack/react-query'
import { CalendarClock, Camera, Grid2X2, ScanBarcode, LogOut, Map, Menu, Printer, Search, Settings, UserRound, Users } from 'lucide-react'
import { logout } from '@/lib/auth'
import { useT } from '@/lib/i18n'
import { navItems, railItems, type NavItem, type RailItem } from '@/lib/nav'
import { cn } from '@/lib/utils'
import logo from '@/assets/brand/logo-on-dark.svg'

const icons: Record<NavItem['label'] | RailItem['label'], typeof Camera> = {
  'nav.scan': Camera,
  'nav.boxes': Grid2X2,
  'nav.search': Search,
  'nav.more': Menu,
  'nav.plan': Map,
  'nav.barcodes': ScanBarcode,
  'nav.expiry': CalendarClock,
  'route.print.title': Printer,
  'route.account.title': UserRound,
  'route.users.title': Users,
  'route.settings.title': Settings,
}

const activeClass = 'text-primary'
const idleClass = 'text-[#82858a]'

export function BottomNav() {
  const t = useT()
  const match = useMatchRoute()
  return (
    <nav
      data-testid="bottom-nav"
      aria-label={t('nav.aria')}
      className="fixed bottom-0 left-1/2 z-30 grid w-full max-w-[430px] -translate-x-1/2 grid-cols-4 border-t border-white/[.08] bg-[#101114]/95 px-2 pb-[max(env(safe-area-inset-bottom),10px)] pt-2 backdrop-blur-xl md:hidden"
    >
      {navItems.map(({ label, to }) => {
        const Icon = icons[label]
        return (
          <Link
            key={to}
            to={to}
            data-tour={`nav${to.replaceAll('/', '-')}`}
            className={cn(
              'flex min-h-12 flex-col items-center justify-center gap-1 text-[10px] font-medium transition-colors',
              match({ to }) ? activeClass : idleClass,
            )}
          >
            <Icon size={19} strokeWidth={1.8} />
            {t(label)}
          </Link>
        )
      })}
    </nav>
  )
}

export function LeftRail({ isAdmin }: { isAdmin?: boolean }) {
  const t = useT()
  const match = useMatchRoute()
  const items = railItems.filter((item) => !item.admin || isAdmin)
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  return (
    <nav
      data-testid="left-rail"
      aria-label={t('nav.aria')}
      className="fixed inset-y-0 left-0 z-30 hidden w-60 flex-col gap-1 border-r border-white/[.07] bg-[#101114] px-4 py-6 md:flex"
    >
      <Link to="/scan" className="mb-6 px-3">
        <img src={logo} alt="Kellerkind" className="h-6 w-auto" />
      </Link>
      {items.map(({ label, to }) => {
        const Icon = icons[label]
        return (
          <Link
            key={to}
            to={to}
            data-tour={`nav${to.replaceAll('/', '-')}`}
            className={cn(
              'flex min-h-11 items-center gap-3 rounded-full px-4 text-[13px] font-semibold transition-colors',
              match({ to, fuzzy: true }) ? cn('bg-primary/[.08]', activeClass) : idleClass,
            )}
          >
            <Icon size={19} strokeWidth={1.8} />
            {t(label)}
          </Link>
        )
      })}
      <button
        type="button"
        data-testid="logout"
        onClick={() => void logout(queryClient).then(() => navigate({ to: '/login' }))}
        className={cn(
          'mt-auto flex min-h-11 items-center gap-3 rounded-full px-4 text-[13px] font-semibold transition-colors hover:text-primary',
          idleClass,
        )}
      >
        <LogOut size={19} strokeWidth={1.8} />
        {t('action.logout')}
      </button>
    </nav>
  )
}
