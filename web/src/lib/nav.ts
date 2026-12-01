export interface NavItem {
  label: 'nav.scan' | 'nav.boxes' | 'nav.search' | 'nav.more'
  to: '/scan' | '/boxes' | '/search' | '/more'
}

export const navItems: NavItem[] = [
  { label: 'nav.scan', to: '/scan' },
  { label: 'nav.boxes', to: '/boxes' },
  { label: 'nav.search', to: '/search' },
  { label: 'nav.more', to: '/more' },
]

// KK-UI-02: the rail lists every screen and has no "More".
export interface RailItem {
  label: 'nav.scan' | 'nav.boxes' | 'nav.search' | 'nav.plan' | 'nav.expiry' | 'route.print.title' | 'route.sections.title' | 'route.account.title' | 'route.users.title' | 'users.household.title'
  to: '/scan' | '/boxes' | '/search' | '/plan' | '/expiry' | '/print' | '/more/sections' | '/more/account' | '/more/users' | '/more/household'
  /** Admin-only screen (user admin / household). Hidden from non-admins. #64 */
  admin?: boolean
}

export const railItems: RailItem[] = [
  { label: 'nav.scan', to: '/scan' },
  { label: 'nav.boxes', to: '/boxes' },
  { label: 'nav.search', to: '/search' },
  { label: 'nav.plan', to: '/plan' },
  { label: 'nav.expiry', to: '/expiry' },
  { label: 'route.print.title', to: '/print' },
  { label: 'route.sections.title', to: '/more/sections' },
  { label: 'route.account.title', to: '/more/account' },
  { label: 'route.users.title', to: '/more/users', admin: true },
  { label: 'users.household.title', to: '/more/household', admin: true },
]
