import { useEffect, useMemo, useRef, useState, type FormEvent, type MouseEvent, type PointerEvent as ReactPointerEvent, type ReactElement } from 'react'
import { Link } from '@tanstack/react-router'
import {
  ArrowDown, ArrowLeft, ArrowRight, ArrowUp, ChevronRight, Package, Pencil, X,
} from 'lucide-react'
import { useT } from '@/lib/i18n'
import { runWrite } from '@/lib/writes'
import { boxCode } from '@/lib/paths'
import {
  PLAN_SIZE, blockOf, childKind, fits, hasPlan, moved, overlaps, placeAt, resized, shelfEntries, withDescendants, type Block,
  stackedBlocks, withShelfLayout,
} from '@/lib/plan'
import { useReplicaList } from '@/replica/hooks'
import { writeBatch, writeEntity } from '@/replica/db'
import { locationDepth, validateLocation } from '@/replica/validation'
import type { BoxRow, CodeRow, LocationRow } from '@/replica/types'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Empty } from '@/components/Empty'
import { CompartmentContent, ShelfSize, compartmentClass, shelfFrame } from '@/components/Shelf'
import { FormError, inputClass } from '@/components/forms'
import { Sheet } from '@/components/Sheet'

const percent = (cells: number) => `${(cells * 100) / PLAN_SIZE}%`

// One plan (F19). `embedded` is the shelf inside a sheet on the room plan: no page header, selection kept by the caller.
export function Plan({ id, at, onSelect, embedded = false, startEditing = false }: {
  id: string; at?: string; onSelect: (block?: string) => void; embedded?: boolean; startEditing?: boolean
}) {
  const t = useT()
  const stored = useReplicaList<LocationRow>('location', false)
  const locations = useMemo(() => withShelfLayout(stored), [stored])
  const boxes = useReplicaList<BoxRow>('box')
  const codes = useReplicaList<CodeRow>('code')
  const grid = useRef<HTMLDivElement>(null)
  const [editing, setEditing] = useState(startEditing)
  const [inside, setInside] = useState<{ id: string; at?: string } | null>(null)
  const [placing, setPlacing] = useState<string | null>(null)
  const [drag, setDrag] = useState<{ id: string; block: Block } | null>(null)
  const [name, setName] = useState('')
  const [error, setError] = useState('')
  const [size, setSize] = useState({ cols: 0, rows: 0 })
  const [fill, setFill] = useState({ cols: 2, rows: 3 })

  // A dropped block is shown where it was put until the replica list has caught up.
  useEffect(() => {
    if (!drag) return
    const row = locations.find((item) => item.id === drag.id)
    const stored = row ? blockOf(row) : null
    if (stored && stored.x === drag.block.x && stored.y === drag.block.y && stored.w === drag.block.w && stored.h === drag.block.h) setDrag(null)
  }, [locations, drag])

  useEffect(() => {
    if (!editing) return
    const shelfRow = stored.find((row) => row.id === id)
    const blocks = shelfRow ? stackedBlocks(shelfRow, stored) : new Map<string, Block>()
    if (blocks.size === 0) return
    void runWrite(() => writeBatch([...blocks].map(([rowId, block]) => ({
      entity: 'location' as const, id: rowId, payload: { plan_x: block.x, plan_y: block.y, plan_w: block.w, plan_h: block.h },
    }))))
  }, [editing, id, stored])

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
  const select = onSelect

  const shelf = room.kind === 'furniture'
  // A shelf on the lowest level cannot have compartments below it.
  const sized = room.kind === 'room' && locationDepth(room, locations) < 3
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
    const message = await runWrite(async () => {
      created = await writeEntity('location', { name: name.trim(), parent_id: id, kind, sort: children.length })
      if (sized && size.cols > 0) await writeBatch(shelfEntries(created, size.cols, size.rows, [], (number) => t('shelf.name', { number })))
    })
    if (message) { setError(message); return }
    setError('')
    setName('')
    setSize({ cols: 0, rows: 0 })
    setPlacing(created)
    grid.current?.scrollIntoView({ block: 'nearest' })
  }

  const cellCount = fill.cols * fill.rows
  const fillNote = children.length === 0 ? undefined
    : children.length > cellCount ? t('shelf.tooMany', { fit: cellCount, rest: children.length - cellCount })
      : t('shelf.rearrange', { count: cellCount - children.length, existing: children.length })

  async function addCompartments() {
    const message = await runWrite(() => writeBatch(shelfEntries(id, fill.cols, fill.rows, children, (number) => t('shelf.name', { number }))))
    setError(message ?? '')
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

  // A shelf opens in a sheet on top of the room plan; other plans are their own page.
  const open = (row: LocationRow, testId: string) => {
    if (!hasPlan(row)) return null
    const className = 'flex shrink-0 items-center gap-1 text-[12px] font-semibold text-primary'
    const label = <>{t(row.kind === 'furniture' ? 'plan.openFront' : 'plan.openAbove')}<ChevronRight size={14} /></>
    return row.kind === 'furniture'
      ? <button type="button" data-testid={testId} className={className} onClick={() => setInside({ id: row.id })}>{label}</button>
      : <Link to="/plan/$id" params={{ id: row.id }} data-testid={testId} className={className}>{label}</Link>
  }

  return (
    <section className={embedded ? '' : 'mx-auto max-w-[760px] px-5 pb-28 pt-6'}>
      {!embedded && (room.parent_id
        ? <Link to="/plan/$id" params={{ id: room.parent_id }} search={{ at: room.id }} className="flex items-center gap-2 text-xs text-muted-foreground"><ArrowLeft size={15} /> {locations.find((row) => row.id === room.parent_id)?.name}</Link>
        : <Link to="/plan" className="flex items-center gap-2 text-xs text-muted-foreground"><ArrowLeft size={15} /> {t('route.plan.title')}</Link>)}
      <div className={`flex items-end justify-between gap-3 ${embedded ? '' : 'mt-4'}`}>
        <div className="min-w-0">
          <p className={`eyebrow ${embedded ? '' : 'mb-2'}`} data-testid="plan-view">{t(room.kind === 'furniture' ? 'plan.front' : 'plan.above')}</p>
          {!embedded && <h1 className="display-title truncate">{room.name}<span className="text-primary">.</span></h1>}
        </div>
        <Button variant={editing ? 'default' : 'outline'} data-testid="plan-edit" aria-pressed={editing}
          onClick={() => { setEditing(!editing); setPlacing(null); setDrag(null); setError('') }}>
          {editing ? t('plan.done') : <><Pencil size={14} />{t('plan.edit')}</>}
        </Button>
      </div>

      <div ref={grid} data-testid="plan-grid" onClick={tapGrid}
        className={`mt-5 lg:max-w-[560px] ${editing ? 'touch-none' : ''} ${shelf
          ? `${shelfFrame} w-full ${placing ? '!border-primary' : ''}`
          : `relative aspect-square w-full overflow-hidden rounded-2xl border bg-card ${placing ? 'border-primary' : 'border-white/[.12]'}`}`}
        style={shelf && !editing ? undefined : {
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
              className={`${editing ? 'touch-none cursor-grab' : 'cursor-pointer'} ${shelf
                ? `${compartmentClass(active, count > 0)} ${clash ? '!border-destructive' : ''}`
                : `absolute flex select-none flex-col justify-between overflow-hidden rounded-lg border p-1 text-left text-[10px] font-semibold leading-tight md:p-1.5 md:text-[11px] ${
                  active ? 'border-primary bg-primary text-primary-foreground'
                    : clash ? 'border-destructive bg-secondary' : count > 0 ? 'border-primary/70 bg-secondary' : 'border-white/[.16] bg-secondary'}`}`}
              style={{ left: percent(block.x), top: percent(block.y), width: percent(block.w), height: percent(block.h), padding: block.w === 1 || block.h === 1 ? 3 : undefined }}>
              {shelf && <CompartmentContent name={row.name} boxes={boxesIn(row)} codes={codes} active={active} />}
              {!shelf && <span className="pointer-events-none line-clamp-2 break-words">{row.name}</span>}
              {!shelf && count > 0 && <span className={`pointer-events-none flex items-center gap-1 text-[10px] ${active ? '' : 'text-primary'}`}><Package size={11} />{count}</span>}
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
              <div className="mb-3 flex items-center justify-between gap-3">
                <p className="eyebrow">{selected.name}</p>
                {open(selected, 'plan-open-edit')}
              </div>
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
          <form onSubmit={(event) => void addChild(event)}>
            <div className="flex gap-2">
              <input className={inputClass} value={name} maxLength={40} aria-label={t('plan.newName')} placeholder={t(sized ? 'plan.newShelf' : 'plan.newName')}
                onChange={(event) => setName(event.target.value)} />
              <Button type="submit" disabled={!name.trim()}>{t('plan.add')}</Button>
            </div>
            {sized && name.trim() && <Card className="mt-3 p-4"><ShelfSize cols={size.cols} rows={size.rows} onChange={(cols, rows) => setSize({ cols, rows })} /></Card>}
          </form>
          {shelf && (
            <Card className="p-4" data-testid="shelf-fill">
              <p className="eyebrow mb-3">{t('shelf.create')}</p>
              <ShelfSize min={1} cols={fill.cols} rows={fill.rows} note={fillNote} onChange={(cols, rows) => setFill({ cols, rows })} />
              <Button type="button" variant="outline" className="mt-3 w-full" onClick={() => void addCompartments()}>{t('shelf.create')}</Button>
            </Card>
          )}
        </div>
      )}

      {!editing && placed.length === 0 && <Empty icon="putAway" text={t('plan.empty')} className="mt-5" />}
      {!editing && placed.length > 0 && !selected && <p className="mt-4 text-[12px] text-muted-foreground">{t('plan.tapHint')}</p>}

      {!editing && selected && (
        <Card className="mt-4 overflow-hidden" data-testid="plan-selected">
          <div className="flex min-h-14 items-center justify-between gap-3 px-4">
            <span className="min-w-0 truncate text-[14px] font-bold">{selected.name}</span>
            {open(selected, 'plan-open')}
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
      {inside && (
        <Sheet title={locations.find((row) => row.id === inside.id)?.name ?? ''} testId="shelf-sheet" onClose={() => setInside(null)}>
          <Plan embedded id={inside.id} at={inside.at} startEditing={editing} onSelect={(block) => setInside({ id: inside.id, at: block })} />
        </Sheet>
      )}
    </section>
  )
}
