import { useMemo, useState } from 'react'
import { ArrowLeft, Check, ChevronRight, LayoutGrid, MapPin, X } from 'lucide-react'
import { useT } from '@/lib/i18n'
import { locationPath } from '@/lib/paths'
import { blockOf, isShelfMap, withShelfLayout } from '@/lib/plan'
import { useReplicaList } from '@/replica/hooks'
import type { BoxRow, CodeRow, LocationRow } from '@/replica/types'
import { ShelfFront } from '@/components/Shelf'
import { KindIcon, kindOf } from '@/components/PlaceKind'
import type { MessageKey } from '@/lib/i18n'
import { Button } from '@/components/ui/button'

// F07-04: a bottom sheet on the phone, not a <select>. Paths are computed.
export function LocationPicker({
  value, locations: stored, onChange,
}: { value: string | null; locations: LocationRow[]; onChange: (id: string | null) => void }) {
  const locations = useMemo(() => withShelfLayout(stored), [stored])
  const t = useT()
  const [open, setOpen] = useState(false)
  const [shelfId, setShelfId] = useState<string | null>(null)
  const boxes = useReplicaList<BoxRow>('box')
  const codes = useReplicaList<CodeRow>('code')
  const live = (id: string | null) => locations.find((row) => row.id === id && !row.deleted_at)
  const shelf = live(shelfId)
  const pick = (id: string | null) => { onChange(id); setOpen(false) }
  // F19-14: the sheet opens on the shelf the box is in.
  function show() {
    const now = live(value)
    const home = now && isShelfMap(now, locations) ? now : now && live(now.parent_id)
    setShelfId(home && isShelfMap(home, locations) ? home.id : null)
    setOpen(true)
  }
  const path = locationPath(value, locations).join(' / ')
  const childrenOf = (parent: string | null) =>
    locations.filter((row) => !row.deleted_at && row.parent_id === parent).sort((a, b) => a.sort - b.sort)

  const node = (row: LocationRow, depth: number) => (
    <div key={row.id}>
      <button type="button" data-testid="location-option" onClick={() => (isShelfMap(row, locations) ? setShelfId(row.id) : pick(row.id))}
        className="flex min-h-12 w-full items-center gap-2 rounded-xl px-3 text-left text-[13px]"
        style={{ paddingLeft: 12 + depth * 18 }}>
        <KindIcon row={row} decorative className="text-primary" />
        <span className="min-w-0 flex-1 truncate">{row.name}</span>
        <span className="shrink-0 text-[11px] text-muted-foreground" data-testid="kind-word">{t(`place.${kindOf(row)}` as MessageKey)}</span>
        {value === row.id && <Check size={16} className="text-primary" />}
        {isShelfMap(row, locations) && <LayoutGrid size={15} className="text-muted-foreground" />}
      </button>
      {!isShelfMap(row, locations) && childrenOf(row.id).map((child) => node(child, depth + 1))}
    </div>
  )

  return (
    <>
      <button type="button" data-testid="location-picker" onClick={show}
        className="flex min-h-12 w-full items-center gap-2 rounded-2xl border border-white/[.1] bg-secondary px-4 text-left text-[13px]">
        {live(value) ? <KindIcon row={live(value)!} size={16} className="text-primary" /> : <MapPin size={16} className="shrink-0 text-primary" />}
        <span className="min-w-0 flex-1 truncate">{path || t('boxes.unknownLocation')}</span>
        <ChevronRight size={15} className="text-muted-foreground" />
      </button>
      {open && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/60" data-testid="location-sheet" onClick={() => setOpen(false)}>
          <div className="max-h-[75dvh] w-full max-w-[430px] overflow-y-auto rounded-t-[26px] border-t border-white/10 bg-[#15171b] p-5 pb-10"
            onClick={(event) => event.stopPropagation()}>
            <div className="mb-4 flex items-center justify-between">
              <h2 className="font-display text-lg font-bold tracking-[-.04em]">{t('locations.title')}</h2>
              <button type="button" aria-label={t('sections.cancel')} onClick={() => setOpen(false)} className="flex size-11 items-center justify-center rounded-full border border-white/[.12] text-muted-foreground"><X size={18} /></button>
            </div>
            {shelf ? (
              <div data-testid="shelf-pick">
                <button type="button" onClick={() => setShelfId(null)} className="mb-3 flex min-h-11 items-center gap-2 text-xs text-muted-foreground"><ArrowLeft size={15} /> {t('shelf.all')}</button>
                <p className="eyebrow mb-1">{t('plan.front')}</p>
                <p className="mb-3 text-[15px] font-bold">{shelf.name}</p>
                <ShelfFront shelf={shelf} locations={locations} boxes={boxes} codes={codes} selected={value} onSelect={pick} />
                <p className="mt-2 text-[11px] text-muted-foreground">{t('shelf.pick')}</p>
                <div className="mt-3 flex flex-wrap gap-2">
                  <button type="button" data-testid="shelf-whole" aria-pressed={value === shelf.id} onClick={() => pick(shelf.id)}
                    className="min-h-11 rounded-full border border-white/[.12] px-3.5 py-2.5 text-[12px] font-semibold aria-pressed:border-primary aria-pressed:text-primary">{t('shelf.whole')}</button>
                  {childrenOf(shelf.id).filter((row) => !blockOf(row)).map((row) => (
                    <button key={row.id} type="button" data-testid="location-option" aria-pressed={value === row.id} onClick={() => pick(row.id)}
                      className="min-h-11 min-w-11 rounded-full border border-white/[.12] px-3.5 py-2.5 text-[12px] font-semibold aria-pressed:border-primary aria-pressed:text-primary">{row.name}</button>
                  ))}
                </div>
              </div>
            ) : (
              <>
              <button type="button" data-testid="location-option-unknown" onClick={() => pick(null)}
                className="flex min-h-12 w-full items-center gap-2 rounded-xl px-3 text-left text-[13px]">
                <MapPin size={14} className="text-muted-foreground" />
                <span className="flex-1">{t('boxes.unknownLocation')}</span>
                {value === null && <Check size={16} className="text-primary" />}
              </button>
              <div className="mt-2">{childrenOf(null).map((row) => node(row, 0))}</div>
              </>
            )}
            <Button type="button" variant="outline" className="mt-5 w-full" onClick={() => setOpen(false)}>{t('sections.cancel')}</Button>
          </div>
        </div>
      )}
    </>
  )
}
