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
