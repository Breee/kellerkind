import { DoorClosed, Layers, Rows3, Snowflake } from 'lucide-react'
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
