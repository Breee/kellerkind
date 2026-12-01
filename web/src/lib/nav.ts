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

// KK-UI-02: the rail carries two screens the phone reaches through "More".
export interface RailItem {
  label: 'nav.plan' | 'nav.expiry'
  to: '/plan' | '/expiry'
}

export const railItems: RailItem[] = [
  { label: 'nav.plan', to: '/plan' },
  { label: 'nav.expiry', to: '/expiry' },
]
