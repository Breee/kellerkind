import type { QueryClient } from '@tanstack/react-query'
import {
  createRootRouteWithContext,
  Link,
  Outlet,
  redirect,
  useMatchRoute,
} from '@tanstack/react-router'
import { cacheMe, getIdentity, isAdmin, loadCachedMe } from '@/lib/auth'
import { api } from '@/lib/api'
import { initLocale, useT } from '@/lib/i18n'
import { initReplica, replicaExists } from '@/replica/db'
import { ensureSyncLoop } from '@/replica/hooks'
import { checkUserSwitch } from '@/replica/sync'
import { SyncBanners } from '@/components/SyncBanners'
import { useAutoNames } from '@/lib/autoname'
import { Topbar } from '@/components/layout/Topbar'
import { BottomNav, LeftRail } from '@/components/layout/Nav'
import { UpdatePrompt } from '@/components/layout/UpdatePrompt'

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  beforeLoad: async ({ location, context }) => {
    const cached = loadCachedMe()
    let me = await getIdentity(context.queryClient)
    // Session died while the radio was back: the replica still opens the app
    // and the sync banner points to sign-in (F17-04, KK-SYNC-07).
    if (!me && cached && await replicaExists()) { cacheMe(cached); me = cached }
    const guestRoute = location.pathname === '/login' || location.pathname.startsWith('/setup/')
    // Signed-out pages use the instance default from health, not the build-time one.
    const healthDefault = guestRoute
      ? await api
          .get<{ default_locale?: string }>('/health')
          .then((r) => r.default_locale)
          .catch(() => undefined)
      : undefined
    initLocale(me?.locale, healthDefault ?? import.meta.env.VITE_DEFAULT_LOCALE)

    if (guestRoute) {
      if (me) throw redirect({ to: '/scan' })
      return { me: null }
    }
    if (!me) throw redirect({ to: '/login' })
    // The replica must exist before any screen can write or read inventory.
    await initReplica(me.id)
    ensureSyncLoop()
    checkUserSwitch(me.id)
    // F05-06: until a second factor exists, only the account page is reachable.
    if (me.two_factor_setup_required && location.pathname !== '/more/account') {
      throw redirect({ to: '/more/account' })
    }
    return { me }
  },
  component: RootLayout,
  notFoundComponent: NotFound,
})

function RootLayout() {
  const { me } = Route.useRouteContext()
  const match = useMatchRoute()
  const guest = match({ to: '/login' }) || match({ to: '/setup/$token' })
  if (guest) {
    return (
      <main className="min-h-svh">
        <Outlet />
      </main>
    )
  }

  return (
    <div className="min-h-svh bg-background text-foreground">
      <LeftRail isAdmin={isAdmin(me)} />
      <div className="app-frame mx-auto min-h-svh w-full max-w-[430px] border-x border-white/[.04] bg-background shadow-[0_0_100px_rgba(0,0,0,.28)] md:mx-0 md:ml-60 md:w-auto md:max-w-none md:border-0 md:shadow-none">
        <Topbar me={me} />
        <main className="min-h-[calc(100dvh-126px)] pb-24 md:pb-0">
          <Outlet />
        </main>
        <BottomNav />
      </div>
      <UpdatePrompt />
      {me?.id && <SyncBanners meId={me.id} />}
      <AutoNames />
    </div>
  )
}

function AutoNames() {
  useAutoNames()
  return null
}

function NotFound() {
  const t = useT()
  return (
    <section className="mx-auto max-w-[430px] px-5 pb-28 pt-16 text-center">
      <p className="font-display text-6xl font-extrabold tracking-[-.07em] text-primary">404</p>
      <p className="eyebrow mt-6">{t('notfound.eyebrow')}</p>
      <h1 className="display-title mt-2">{t('notfound.title')}</h1>
      <p className="mt-2 text-sm text-muted-foreground">{t('notfound.detail')}</p>
      <Link to="/scan" className="cta mx-auto mt-8 max-w-xs">
        {t('notfound.link')}
      </Link>
    </section>
  )
}
