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
  label: 'nav.scan' | 'nav.boxes' | 'nav.search' | 'nav.plan' | 'nav.expiry' | 'route.print.title' | 'route.account.title' | 'route.users.title' | 'route.settings.title' | 'nav.barcodes'
  to: '/scan' | '/boxes' | '/search' | '/plan' | '/expiry' | '/print' | '/barcodes' | '/more/account' | '/more/users' | '/more/settings'
  /** Admin-only screen (user admin). Hidden from non-admins. #64 */
  admin?: boolean
}

export const railItems: RailItem[] = [
  { label: 'nav.scan', to: '/scan' },
  { label: 'nav.boxes', to: '/boxes' },
  { label: 'nav.search', to: '/search' },
  { label: 'nav.plan', to: '/plan' },
  { label: 'nav.expiry', to: '/expiry' },
  { label: 'nav.barcodes', to: '/barcodes' },
  { label: 'route.print.title', to: '/print' },
  { label: 'route.account.title', to: '/more/account' },
  { label: 'route.users.title', to: '/more/users', admin: true },
  { label: 'route.settings.title', to: '/more/settings' },
]
