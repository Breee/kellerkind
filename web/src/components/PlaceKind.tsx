import { DoorClosed, DoorOpen, House, Layers, Rows3, Snowflake, Square } from 'lucide-react'
import { useT } from '@/lib/i18n'
import type { MessageKey } from '@/lib/i18n'
import type { LocationKind, LocationRow } from '@/replica/types'

// F19-20: what stands in a room. Shelf, cabinet and freezer are furniture with an icon; a stack is its own kind.
export type Place = 'shelf' | 'cabinet' | 'freezer' | 'stack'
export const PLACES: Place[] = ['shelf', 'cabinet', 'freezer', 'stack']
export const FURNITURE: Place[] = ['shelf', 'cabinet', 'freezer']

export function placeOf(row: Pick<LocationRow, 'kind' | 'icon'>): Place | null {
  if (row.kind === 'stack') return 'stack'
  if (row.kind !== 'furniture') return null
  return row.icon === 'cabinet' || row.icon === 'freezer' ? row.icon : 'shelf'
}

export function placeFields(place: Place): { kind: LocationKind; icon: string } {
  return place === 'stack' ? { kind: 'stack', icon: '' } : { kind: 'furniture', icon: place === 'shelf' ? '' : place }
}

const icons = { shelf: Rows3, cabinet: DoorClosed, freezer: Snowflake, stack: Layers }

export function PlaceIcon({ place, size = 14 }: { place: Place; size?: number }) {
  const Icon = icons[place]
  return <Icon size={size} data-testid="place-icon" data-place={place} className="shrink-0" />
}

// F07-05: every place has the icon and word of its kind, wherever it is listed.
export type Kind = Place | 'site' | 'room' | 'position'
const kindIcons = { ...icons, site: House, room: DoorOpen, position: Square }

export function kindOf(row: Pick<LocationRow, 'kind' | 'icon'>): Kind {
  return placeOf(row) ?? (row.kind === 'site' || row.kind === 'room' ? row.kind : 'position')
}

export function KindIcon({ row, size = 14, className = '', decorative = false }: { row: Pick<LocationRow, 'kind' | 'icon'>; size?: number; className?: string; decorative?: boolean }) {
  const t = useT()
  const kind = kindOf(row)
  const Icon = kindIcons[kind]
  const name = decorative ? { 'aria-hidden': true } : { role: 'img', 'aria-label': t(`place.${kind}` as MessageKey) }
  return <Icon size={size} {...name} data-testid="kind-icon" data-kind={kind} className={`shrink-0 ${className}`} />
}

export function PlaceChooser({ value, onChange, options = PLACES }: { value: Place; onChange: (place: Place) => void; options?: Place[] }) {
  const t = useT()
  return (
    <div className="grid grid-cols-2 gap-2" data-testid="place-chooser">
      {options.map((place) => (
        <button key={place} type="button" aria-pressed={value === place} onClick={() => onChange(place)}
          className={`flex min-h-12 items-center gap-2 rounded-2xl px-3.5 text-left text-[13px] font-semibold ${value === place ? 'bg-primary text-primary-foreground' : 'border border-white/[.12]'}`}>
          <PlaceIcon place={place} size={18} />{t(`place.${place}` as MessageKey)}
        </button>
      ))}
    </div>
  )
}
