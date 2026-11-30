import { useEffect, useRef, useState, type FormEvent, type MouseEvent, type PointerEvent as ReactPointerEvent, type ReactElement } from 'react'
import { Link, createFileRoute } from '@tanstack/react-router'
import {
  ArrowDown, ArrowLeft, ArrowRight, ArrowUp, ChevronRight, Package, Pencil, X,
} from 'lucide-react'
import { useT } from '@/lib/i18n'
import { runWrite } from '@/lib/writes'
import { boxCode } from '@/lib/paths'
import {
  PLAN_SIZE, blockOf, childKind, fits, hasPlan, moved, overlaps, placeAt, resized, withDescendants, type Block,
} from '@/lib/plan'
import { useReplicaList } from '@/replica/hooks'
import { writeEntity } from '@/replica/db'
import { validateLocation } from '@/replica/validation'
import type { BoxRow, CodeRow, LocationRow } from '@/replica/types'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Empty } from '@/components/Empty'
import { FormError, inputClass } from '@/components/forms'

export const Route = createFileRoute('/plan/$id')({
  validateSearch: (search: Record<string, unknown>): { at?: string } => (typeof search.at === 'string' ? { at: search.at } : {}),
  component: PlanScreen,
})

const percent = (cells: number) => `${(cells * 100) / PLAN_SIZE}%`

function PlanScreen() {
  const t = useT()
  const { id } = Route.useParams()
  const { at } = Route.useSearch()
  const navigate = Route.useNavigate()
  const locations = useReplicaList<LocationRow>('location', false)
  const boxes = useReplicaList<BoxRow>('box')
  const codes = useReplicaList<CodeRow>('code')
  const grid = useRef<HTMLDivElement>(null)
  const [editing, setEditing] = useState(false)
  const [placing, setPlacing] = useState<string | null>(null)
  const [drag, setDrag] = useState<{ id: string; block: Block } | null>(null)
  const [name, setName] = useState('')
  const [error, setError] = useState('')

  // A dropped block is shown where it was put until the replica list has caught up.
  useEffect(() => {
    if (!drag) return
    const row = locations.find((item) => item.id === drag.id)
    const stored = row ? blockOf(row) : null
    if (stored && stored.x === drag.block.x && stored.y === drag.block.y && stored.w === drag.block.w && stored.h === drag.block.h) setDrag(null)
  }, [locations, drag])

  const room = locations.find((row) => row.id === id && !row.deleted_at)
  if (!room || !hasPlan(room)) {
    return (
      <section className="px-5 pb-28 pt-6">
        <Link to="/plan" className="flex items-center gap-2 text-xs text-muted-foreground"><ArrowLeft size={15} /> {t('route.plan.title')}</Link>
        <Card className="mt-5 p-5 text-[13px]">{t('plan.unknown')}</Card>
      </section>
    )
  }

  const children = locations.filter((row) => !row.deleted_at && row.parent_id === id).sort((a, b) => a.sort - b.sort)
  const placed = children.filter((row) => blockOf(row))
  const loose = children.filter((row) => !blockOf(row))
  const selected = placed.find((row) => row.id === at)
  const boxesIn = (row: LocationRow) => {
    const ids = withDescendants(row.id, locations)
    return boxes.filter((box) => box.location_id !== null && ids.has(box.location_id))
  }
  const select = (block?: string) => void navigate({ search: block ? { at: block } : {}, replace: true })

  const current = (row: LocationRow) => (drag?.id === row.id ? drag.block : blockOf(row))

  async function store(row: LocationRow, block: Block | null) {
    setDrag(block ? { id: row.id, block } : null)
    const message = await runWrite(() => writeEntity('location', {
      plan_x: block?.x ?? 0, plan_y: block?.y ?? 0, plan_w: block?.w ?? 0, plan_h: block?.h ?? 0,
    }, row.id))
    setError(message ?? '')
    if (message) setDrag(null)
  }

  function startDrag(event: ReactPointerEvent<HTMLDivElement>, row: LocationRow) {
    const start = current(row)
    if (!editing || !start || !grid.current) return
    const resize = (event.target as HTMLElement).dataset.handle !== undefined
    const cell = grid.current.clientWidth / PLAN_SIZE
    const element = event.currentTarget
    const origin = { x: event.clientX, y: event.clientY }
    let last = start
    element.setPointerCapture(event.pointerId)
    const move = (next: PointerEvent) => {
      const dx = Math.round((next.clientX - origin.x) / cell)
      const dy = Math.round((next.clientY - origin.y) / cell)
      const block = resize ? resized(start, dx, dy) : moved(start, dx, dy)
      if (!fits(block, row.id, children)) return
      last = block
      setDrag({ id: row.id, block })
    }
    const end = () => {
      element.removeEventListener('pointermove', move)
      element.removeEventListener('pointerup', end)
      element.removeEventListener('pointercancel', end)
      const changed = last.x !== start.x || last.y !== start.y || last.w !== start.w || last.h !== start.h
      if (changed) void store(row, last)
      else setDrag(null)
    }
    element.addEventListener('pointermove', move)
    element.addEventListener('pointerup', end)
    element.addEventListener('pointercancel', end)
  }

  function tapGrid(event: MouseEvent<HTMLDivElement>) {
    if (event.target !== event.currentTarget) return
    const row = loose.find((child) => child.id === placing)
    if (!editing || !row) { select(); return }
    const box = event.currentTarget.getBoundingClientRect()
    const cell = box.width / PLAN_SIZE
    const block = placeAt(
      Math.min(PLAN_SIZE - 1, Math.floor((event.clientX - box.left) / cell)),
      Math.min(PLAN_SIZE - 1, Math.floor((event.clientY - box.top) / cell)), row.id, children,
    )
    if (!block) { setError(t('plan.noRoom')); return }
    setPlacing(null)
    void store(row, block).then(() => select(row.id))
  }

  function nudge(row: LocationRow, change: (block: Block) => Block) {
    const block = current(row)
    if (!block) return
    const next = change(block)
    if (fits(next, row.id, children)) void store(row, next)
    else setError(t('plan.noRoom'))
  }

  async function addChild(event: FormEvent) {
    event.preventDefault()
    const kind = childKind(room!.kind)
    const problem = validateLocation({ id: '', name, parent_id: id, kind }, locations, boxes)
    if (problem) { setError(t(problem)); return }
    let created = ''
    const message = await runWrite(async () => { created = await writeEntity('location', { name: name.trim(), parent_id: id, kind, sort: children.length }) })
    if (message) { setError(message); return }
    setError('')
    setName('')
    setPlacing(created)
  }

  const tools: { label: string; icon: ReactElement; change: (block: Block) => Block }[] = [
    { label: t('plan.left'), icon: <ArrowLeft size={16} />, change: (b) => moved(b, -1, 0) },
    { label: t('plan.right'), icon: <ArrowRight size={16} />, change: (b) => moved(b, 1, 0) },
    { label: t('plan.up'), icon: <ArrowUp size={16} />, change: (b) => moved(b, 0, -1) },
    { label: t('plan.down'), icon: <ArrowDown size={16} />, change: (b) => moved(b, 0, 1) },
    { label: t('plan.narrower'), icon: <span>↔−</span>, change: (b) => resized(b, -1, 0) },
    { label: t('plan.wider'), icon: <span>↔+</span>, change: (b) => resized(b, 1, 0) },
    { label: t('plan.shorter'), icon: <span>↕−</span>, change: (b) => resized(b, 0, -1) },
    { label: t('plan.taller'), icon: <span>↕+</span>, change: (b) => resized(b, 0, 1) },
  ]

  return (
    <section className="mx-auto max-w-[760px] px-5 pb-28 pt-6">
      {room.parent_id
        ? <Link to="/plan/$id" params={{ id: room.parent_id }} search={{ at: room.id }} className="flex items-center gap-2 text-xs text-muted-foreground"><ArrowLeft size={15} /> {locations.find((row) => row.id === room.parent_id)?.name}</Link>
        : <Link to="/plan" className="flex items-center gap-2 text-xs text-muted-foreground"><ArrowLeft size={15} /> {t('route.plan.title')}</Link>}
      <div className="mt-4 flex items-end justify-between gap-3">
        <div className="min-w-0">
          <p className="eyebrow mb-2" data-testid="plan-view">{t(room.kind === 'furniture' ? 'plan.front' : 'plan.above')}</p>
          <h1 className="display-title truncate">{room.name}<span className="text-primary">.</span></h1>
        </div>
        <Button variant={editing ? 'default' : 'outline'} data-testid="plan-edit" aria-pressed={editing}
          onClick={() => { setEditing(!editing); setPlacing(null); setDrag(null); setError('') }}>
          {editing ? t('plan.done') : <><Pencil size={14} />{t('plan.edit')}</>}
        </Button>
      </div>

      <div ref={grid} data-testid="plan-grid" onClick={tapGrid}
        className={`relative mt-5 aspect-square w-full overflow-hidden rounded-2xl lg:max-w-[560px] border bg-card ${placing ? 'border-primary' : 'border-white/[.12]'} ${editing ? 'touch-none' : ''}`}
        style={{
          backgroundImage: 'linear-gradient(rgb(255 255 255 / .05) 1px, transparent 1px), linear-gradient(90deg, rgb(255 255 255 / .05) 1px, transparent 1px)',
          backgroundSize: `${percent(1)} ${percent(1)}`,
        }}>
        {placed.map((row) => {
          const block = current(row)!
          const count = boxesIn(row).length
          const active = selected?.id === row.id
          const clash = editing && placed.some((other) => other.id !== row.id && overlaps(block, blockOf(other)!))
          return (
            <div key={row.id} role="button" tabIndex={0} aria-pressed={active} data-testid="plan-block" data-block={`${block.x},${block.y},${block.w},${block.h}`}
              onPointerDown={(event) => startDrag(event, row)}
              onClick={() => select(row.id)}
              onKeyDown={(event) => { if (event.key === 'Enter') select(row.id) }}
              className={`absolute flex select-none flex-col justify-between overflow-hidden rounded-lg border p-1 text-left text-[10px] font-semibold leading-tight md:p-1.5 md:text-[11px] ${editing ? 'touch-none cursor-grab' : 'cursor-pointer'} ${
                active ? 'border-primary bg-primary text-primary-foreground'
                  : clash ? 'border-destructive bg-secondary' : count > 0 ? 'border-primary/70 bg-secondary' : 'border-white/[.16] bg-secondary'}`}
              style={{ left: percent(block.x), top: percent(block.y), width: percent(block.w), height: percent(block.h), padding: block.w === 1 || block.h === 1 ? 3 : undefined }}>
              <span className="pointer-events-none line-clamp-2 break-words">{row.name}</span>
              {count > 0 && <span className={`pointer-events-none flex items-center gap-1 text-[10px] ${active ? '' : 'text-primary'}`}><Package size={11} />{count}</span>}
              {editing && <span data-handle="" data-testid="plan-handle" className={`absolute bottom-0 right-0 size-6 cursor-nwse-resize rounded-tl-lg ${active ? 'bg-black/25' : 'bg-primary/40'}`} />}
            </div>
          )
        })}
      </div>
      <FormError>{error}</FormError>

      {editing && (
        <div className="mt-4 space-y-4">
          {selected && (
            <Card className="p-4" data-testid="plan-tools">
              <p className="eyebrow mb-3">{selected.name}</p>
              <div className="flex flex-wrap gap-2">
                {tools.map((tool) => (
                  <button key={tool.label} type="button" aria-label={tool.label} title={tool.label} onClick={() => nudge(selected, tool.change)}
                    className="flex size-11 items-center justify-center rounded-full border border-white/[.12] text-[12px] font-semibold">{tool.icon}</button>
                ))}
                <button type="button" onClick={() => { void store(selected, null); select() }}
                  className="flex h-11 items-center gap-1.5 rounded-full border border-white/[.12] px-4 text-[11px] font-semibold text-muted-foreground"><X size={14} />{t('plan.remove')}</button>
              </div>
            </Card>
          )}
          {loose.length > 0 && (
            <div>
              <p className="eyebrow mb-2">{t('plan.loose')}</p>
              <div className="flex flex-wrap gap-2">
                {loose.map((row) => (
                  <button key={row.id} type="button" data-testid="plan-chip" aria-pressed={placing === row.id}
                    onClick={() => { setPlacing(placing === row.id ? null : row.id); setError('') }}
                    className={`rounded-full px-3.5 py-2.5 text-[12px] font-semibold ${placing === row.id ? 'bg-primary text-primary-foreground' : 'border border-white/[.12]'}`}>{row.name}</button>
                ))}
              </div>
              {placing && <p className="mt-2 text-[11px] text-primary" role="status">{t('plan.placeHint')}</p>}
            </div>
          )}
          <form onSubmit={(event) => void addChild(event)} className="flex gap-2">
            <input className={inputClass} value={name} maxLength={40} aria-label={t('plan.newName')} placeholder={t('plan.newName')}
              onChange={(event) => setName(event.target.value)} />
            <Button type="submit" disabled={!name.trim()}>{t('plan.add')}</Button>
          </form>
        </div>
      )}

      {!editing && placed.length === 0 && <Empty icon="putAway" text={t('plan.empty')} className="mt-5" />}
      {!editing && placed.length > 0 && !selected && <p className="mt-4 text-[12px] text-muted-foreground">{t('plan.tapHint')}</p>}

      {!editing && selected && (
        <Card className="mt-4 overflow-hidden" data-testid="plan-selected">
          <div className="flex min-h-14 items-center justify-between gap-3 px-4">
            <span className="min-w-0 truncate text-[14px] font-bold">{selected.name}</span>
            {hasPlan(selected) && (
              <Link to="/plan/$id" params={{ id: selected.id }} data-testid="plan-open"
                className="flex shrink-0 items-center gap-1 text-[12px] font-semibold text-primary">{t(selected.kind === 'furniture' ? 'plan.openFront' : 'plan.openAbove')}<ChevronRight size={14} /></Link>
            )}
          </div>
          {boxesIn(selected).length === 0 && <p className="border-t border-white/[.06] px-4 py-3 text-[12px] text-muted-foreground">{t('plan.noBoxes')}</p>}
          {boxesIn(selected).map((box) => (
            <Link key={box.id} to="/boxes/$id" params={{ id: box.id }} data-testid="plan-box"
              className="flex min-h-12 items-center gap-3 border-t border-white/[.06] px-4 text-[13px]">
              <Package size={15} className="shrink-0 text-primary" />
              <span className="min-w-0 flex-1 truncate font-semibold">{box.name || boxCode(codes, box.id)?.code}</span>
              {box.location_id !== selected.id && <span className="shrink-0 text-[11px] text-muted-foreground">{locations.find((row) => row.id === box.location_id)?.name}</span>}
              <ChevronRight size={14} className="shrink-0 text-muted-foreground" />
            </Link>
          ))}
        </Card>
      )}
    </section>
  )
}
