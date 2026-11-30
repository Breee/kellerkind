import {
  Apple, Archive, Baby, Bike, Book, Box, Briefcase, Cable, Car, Coffee, Dumbbell, Fish, Flower2, Gamepad2, Gift,
  Hammer, Lightbulb, Music, Package, Paintbrush, PawPrint, Plug, Scissors, Shirt, Snowflake, Sparkles, Tent,
  TreePine, Utensils, Wine, Wrench, type LucideIcon,
} from 'lucide-react'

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

export function IconPicker({ value, onChange, label }: { value: string; onChange: (name: string) => void; label: string }) {
  return (
    <div role="group" aria-label={label} className="flex flex-wrap gap-2">
      {Object.entries(ICONS).map(([key, Icon]) => (
        <button key={key} type="button" aria-label={key} aria-pressed={value === key} data-testid={`icon-${key}`}
          onClick={() => onChange(value === key ? '' : key)}
          className={`flex size-11 items-center justify-center rounded-xl border ${value === key ? 'border-primary bg-primary/10 text-primary' : 'border-white/10 text-muted-foreground'}`}>
          <Icon size={18} />
        </button>
      ))}
    </div>
  )
}
