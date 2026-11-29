import { useState } from 'react'
import { Check, ChevronRight, MapPin, X } from 'lucide-react'
import { useT } from '@/lib/i18n'
import { locationPath } from '@/lib/paths'
import type { LocationRow } from '@/replica/types'
import { Button } from '@/components/ui/button'

// F07-04: a bottom sheet on the phone, not a <select>. Paths are computed.
export function LocationPicker({
  value, locations, onChange,
}: { value: string | null; locations: LocationRow[]; onChange: (id: string | null) => void }) {
  const t = useT()
  const [open, setOpen] = useState(false)
  const path = locationPath(value, locations).join(' / ')
  const childrenOf = (parent: string | null) =>
    locations.filter((row) => !row.deleted_at && row.parent_id === parent).sort((a, b) => a.sort - b.sort)

  const node = (row: LocationRow, depth: number) => (
    <div key={row.id}>
      <button type="button" data-testid="location-option" onClick={() => { onChange(row.id); setOpen(false) }}
        className="flex min-h-12 w-full items-center gap-2 rounded-xl px-3 text-left text-[13px]"
        style={{ paddingLeft: 12 + depth * 18 }}>
        <MapPin size={14} className="shrink-0 text-primary" />
        <span className="min-w-0 flex-1 truncate">{row.name}</span>
        {value === row.id && <Check size={16} className="text-primary" />}
      </button>
      {childrenOf(row.id).map((child) => node(child, depth + 1))}
    </div>
  )

  return (
    <>
      <button type="button" data-testid="location-picker" onClick={() => setOpen(true)}
        className="flex min-h-12 w-full items-center gap-2 rounded-2xl border border-white/[.1] bg-secondary px-4 text-left text-[13px]">
        <MapPin size={16} className="shrink-0 text-primary" />
        <span className="min-w-0 flex-1 truncate">{path || t('boxes.unknownLocation')}</span>
        <ChevronRight size={15} className="text-muted-foreground" />
      </button>
      {open && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/60" data-testid="location-sheet" onClick={() => setOpen(false)}>
          <div className="max-h-[75dvh] w-full max-w-[430px] overflow-y-auto rounded-t-[26px] border-t border-white/10 bg-[#15171b] p-5 pb-10"
            onClick={(event) => event.stopPropagation()}>
            <div className="mb-4 flex items-center justify-between">
              <h2 className="font-display text-lg font-bold tracking-[-.04em]">{t('locations.title')}</h2>
              <button type="button" aria-label={t('sections.cancel')} onClick={() => setOpen(false)}><X size={18} /></button>
            </div>
            <button type="button" data-testid="location-option-unknown" onClick={() => { onChange(null); setOpen(false) }}
              className="flex min-h-12 w-full items-center gap-2 rounded-xl px-3 text-left text-[13px]">
              <MapPin size={14} className="text-muted-foreground" />
              <span className="flex-1">{t('boxes.unknownLocation')}</span>
              {value === null && <Check size={16} className="text-primary" />}
            </button>
            <div className="mt-2">{childrenOf(null).map((row) => node(row, 0))}</div>
            <Button type="button" variant="outline" className="mt-5 w-full" onClick={() => setOpen(false)}>{t('sections.cancel')}</Button>
          </div>
        </div>
      )}
    </>
  )
}
