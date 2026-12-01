import {
  Apple, Archive, Baby, Bike, Book, Box, Briefcase, Cable, Car, Coffee, Dumbbell, Fish, Flower2, Gamepad2, Gift,
  Hammer, Lightbulb, Music, Package, Paintbrush, PawPrint, Plug, Scissors, Shirt, Snowflake, Sparkles, Tent,
  TreePine, Utensils, Wine, Wrench, type LucideIcon,
} from 'lucide-react'
import { useRef, useState } from 'react'
import { useT, type MessageKey } from '@/lib/i18n'

// Icon names are stored in section.icon and box.icon. Unknown or empty names
// fall back to the default glyph, so the list can grow without a migration.
export const ICONS: Record<string, LucideIcon> = {
  package: Package, archive: Archive, box: Box, apple: Utensils, fruit: Apple, wine: Wine, coffee: Coffee,
  fish: Fish, shirt: Shirt, baby: Baby, snowflake: Snowflake, tent: Tent, bike: Bike, dumbbell: Dumbbell,
  wrench: Wrench, hammer: Hammer, paintbrush: Paintbrush, scissors: Scissors, cable: Cable, plug: Plug,
  lightbulb: Lightbulb, book: Book, briefcase: Briefcase, gamepad: Gamepad2, music: Music, gift: Gift,
  tree: TreePine, flower: Flower2, paw: PawPrint, car: Car, sparkles: Sparkles,
}

export function EntityIcon({ name, fallback = Archive, ...props }:
  { name?: string | null; fallback?: LucideIcon; size?: number; strokeWidth?: number; className?: string }) {
  const Icon = (name && ICONS[name]) || fallback
  return <Icon {...props} />
}

// F08-01: folded to the current symbol; "change" opens the list, a choice folds it again.
export function IconPicker({ value, onChange, label }: { value: string; onChange: (name: string) => void; label: string }) {
  const t = useT()
  const [open, setOpen] = useState(false)
  const change = useRef<HTMLButtonElement>(null)
  const name = (key: string) => t(`icon.${key}` as MessageKey)
  return (
    <div role="group" aria-label={label}>
      <div className="flex items-center gap-3">
        <span className="flex size-11 shrink-0 items-center justify-center rounded-xl border border-white/10 text-primary">
          <EntityIcon name={value} size={18} />
        </span>
        <span className="min-w-0 flex-1 truncate text-[13px]" data-testid="icon-current">{value in ICONS ? name(value) : t('icon.none')}</span>
        <button type="button" ref={change} data-testid="icon-change" aria-expanded={open} onClick={() => setOpen(!open)}
          className="flex min-h-11 shrink-0 items-center rounded-full border border-white/[.12] px-4 text-[12px] font-semibold">
          {t('icon.change')}
        </button>
      </div>
      {open && (
        <div className="mt-3 flex flex-wrap gap-2" data-testid="icon-list">
          {Object.entries(ICONS).map(([key, Icon]) => (
            <button key={key} type="button" aria-label={name(key)} title={name(key)} aria-pressed={value === key} data-testid={`icon-${key}`}
              onClick={() => { onChange(value === key ? '' : key); setOpen(false); change.current?.focus() }}
              className={`flex size-11 items-center justify-center rounded-xl border ${value === key ? 'border-primary bg-primary/10 text-primary' : 'border-white/10 text-muted-foreground'}`}>
              <Icon size={18} />
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
