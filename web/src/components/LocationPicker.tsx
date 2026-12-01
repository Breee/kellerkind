import { useMemo, useState } from 'react'
import { ArrowLeft, Check, ChevronRight, MapPin, X } from 'lucide-react'
import { useT } from '@/lib/i18n'
import { locationPath } from '@/lib/paths'
import { blockOf, gridOf, hasPlan, isShelfMap, withShelfLayout } from '@/lib/plan'
import { useReplicaList } from '@/replica/hooks'
import type { BoxRow, CodeRow, LocationRow } from '@/replica/types'
import { ShelfFront } from '@/components/Shelf'
import { KindIcon, kindOf } from '@/components/PlaceKind'
import type { MessageKey } from '@/lib/i18n'
import { Button } from '@/components/ui/button'

// F07-04: a bottom sheet that goes step by step: place, room plan, shelf front, compartment.
export function LocationPicker({
  value, locations: stored, onChange,
}: { value: string | null; locations: LocationRow[]; onChange: (id: string | null) => void }) {
  const locations = useMemo(() => withShelfLayout(stored), [stored])
  const t = useT()
  const [open, setOpen] = useState(false)
  const [atId, setAtId] = useState<string | null>(null)
  const boxes = useReplicaList<BoxRow>('box')
  const codes = useReplicaList<CodeRow>('code')
  const live = (id: string | null) => locations.find((row) => row.id === id && !row.deleted_at)
  const at = live(atId)
  const pick = (id: string | null) => { onChange(id); setOpen(false) }
  const childrenOf = (parent: string | null) =>
    locations.filter((row) => !row.deleted_at && row.parent_id === parent).sort((a, b) => a.sort - b.sort)
  const enter = (row: LocationRow) => (childrenOf(row.id).length > 0 ? setAtId(row.id) : pick(row.id))
  // F19-14: the sheet opens where the box is: on its shelf, or among its neighbours.
  function show() {
    const now = live(value)
    setAtId(now ? (isShelfMap(now, locations) ? now.id : live(now.parent_id)?.id ?? null) : null)
    setOpen(true)
  }
  const path = locationPath(value, locations).join(' / ')

  const option = (row: LocationRow) => (
    <button key={row.id} type="button" data-testid="location-option" onClick={() => enter(row)}
      className="flex min-h-12 w-full items-center gap-2 rounded-xl px-3 text-left text-[13px]">
      <KindIcon row={row} decorative className="text-primary" />
      <span className="min-w-0 flex-1 truncate">{row.name}</span>
      <span className="shrink-0 text-[11px] text-muted-foreground" data-testid="kind-word">{t(`place.${kindOf(row)}` as MessageKey)}</span>
      {value === row.id && <Check size={16} className="text-primary" />}
      {childrenOf(row.id).length > 0 && <ChevronRight size={15} className="text-muted-foreground" />}
    </button>
  )
  const chip = (row: LocationRow) => (
    <button key={row.id} type="button" data-testid="location-option" aria-pressed={value === row.id} onClick={() => enter(row)}
      className="flex min-h-11 min-w-11 items-center gap-1.5 rounded-full border border-white/[.12] px-3.5 py-2.5 text-[12px] font-semibold aria-pressed:border-primary aria-pressed:text-primary"><KindIcon row={row} decorative size={14} />{row.name}</button>
  )

  function body() {
    if (!at) {
      return (
        <>
          <button type="button" data-testid="location-option-unknown" onClick={() => pick(null)}
            className="flex min-h-12 w-full items-center gap-2 rounded-xl px-3 text-left text-[13px]">
            <MapPin size={14} className="text-muted-foreground" />
            <span className="flex-1">{t('boxes.unknownLocation')}</span>
            {value === null && <Check size={16} className="text-primary" />}
          </button>
          <div className="mt-2">{childrenOf(null).map(option)}</div>
        </>
      )
    }
    const kids = childrenOf(at.id)
    const here = (
      <button type="button" data-testid="shelf-whole" aria-pressed={value === at.id} onClick={() => pick(at.id)}
        className="min-h-11 rounded-full border border-white/[.12] px-3.5 py-2.5 text-[12px] font-semibold aria-pressed:border-primary aria-pressed:text-primary">
        {isShelfMap(at, locations) ? t('shelf.whole') : t('picker.here')}
      </button>
    )
    if (isShelfMap(at, locations)) {
      return (
        <div data-testid="shelf-pick">
          <p className="eyebrow mb-2">{t('plan.front')}</p>
          <ShelfFront shelf={at} locations={locations} boxes={boxes} codes={codes} selected={value} onSelect={pick} />
          <p className="mt-2 text-[11px] text-muted-foreground">{t('shelf.pick')}</p>
          <div className="mt-3 flex flex-wrap gap-2">{here}{kids.filter((row) => !blockOf(row)).map(chip)}</div>
        </div>
      )
    }
    const placed = kids.filter((row) => blockOf(row))
    if (hasPlan(at) && placed.length > 0) {
      const size = gridOf(at)
      const px = (cells: number) => `${(cells * 100) / size.w}%`
      const py = (cells: number) => `${(cells * 100) / size.h}%`
      return (
        <div data-testid="plan-pick">
          <p className="eyebrow mb-2">{t('plan.above')}</p>
          <div className="relative mx-auto w-full overflow-hidden rounded-2xl border border-white/[.12] bg-[#0d0e10]"
            style={{ aspectRatio: `${size.w} / ${size.h}`, maxWidth: `calc(50dvh * ${size.w / size.h})` }}>
            {placed.map((row) => {
              const block = blockOf(row)!
              const active = isInside(value, row.id, locations)
              return (
                <button key={row.id} type="button" data-testid="plan-pick-block" aria-pressed={active} onClick={() => enter(row)}
                  className="absolute flex flex-col items-center justify-center gap-1 overflow-hidden rounded-[10px] border border-white/[.14] bg-[#1d2025] px-1 text-center text-[10px] font-semibold leading-tight aria-pressed:border-primary aria-pressed:bg-primary aria-pressed:text-primary-foreground"
                  style={{ left: `calc(${px(block.x)} + 2px)`, top: `calc(${py(block.y)} + 2px)`, width: `calc(${px(block.w)} - 4px)`, height: `calc(${py(block.h)} - 4px)` }}>
                  <KindIcon row={row} decorative size={block.w > 1 && block.h > 1 ? 18 : 12} />
                  <span className="line-clamp-2 max-w-full break-words">{row.name}</span>
                </button>
              )
            })}
          </div>
          <p className="mt-2 text-[11px] text-muted-foreground">{t('picker.tapPlace')}</p>
          <div className="mt-3 flex flex-wrap gap-2">{here}{kids.filter((row) => !blockOf(row)).map(chip)}</div>
        </div>
      )
    }
    return (
      <>
        <div className="mb-3">{here}</div>
        {kids.map(option)}
      </>
    )
  }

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
          <div className="max-h-[85dvh] w-full max-w-[430px] overflow-y-auto rounded-t-[26px] border-t border-white/10 bg-[#15171b] p-5 pb-10"
            onClick={(event) => event.stopPropagation()}>
            <div className="mb-3 flex items-center justify-between gap-2">
              <h2 className="min-w-0 truncate font-display text-lg font-bold tracking-[-.04em]" data-testid="picker-title">{at ? at.name : t('locations.title')}</h2>
              <button type="button" aria-label={t('sections.cancel')} onClick={() => setOpen(false)} className="flex size-11 shrink-0 items-center justify-center rounded-full border border-white/[.12] text-muted-foreground"><X size={18} /></button>
            </div>
            {at && (
              <button type="button" data-testid="picker-back" onClick={() => setAtId(live(at.parent_id)?.id ?? null)}
                className="mb-3 flex min-h-11 items-center gap-2 text-xs text-muted-foreground">
                <ArrowLeft size={15} /> {live(at.parent_id)?.name ?? t('shelf.all')}
              </button>
            )}
            {body()}
            <Button type="button" variant="outline" className="mt-5 w-full" onClick={() => setOpen(false)}>{t('sections.cancel')}</Button>
          </div>
        </div>
      )}
    </>
  )
}

function isInside(id: string | null, ancestor: string, locations: LocationRow[]): boolean {
  for (let row = locations.find((item) => item.id === id); row; row = locations.find((item) => item.id === row!.parent_id)) {
    if (row.id === ancestor) return true
  }
  return false
}
