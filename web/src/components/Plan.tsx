import { useEffect, useMemo, useRef, useState, type FormEvent, type MouseEvent, type PointerEvent as ReactPointerEvent } from 'react'
import { Link } from '@tanstack/react-router'
import { ArrowLeft, ChevronRight, Package, Pencil, Trash2, X } from 'lucide-react'
import { useT } from '@/lib/i18n'
import { runWrite } from '@/lib/writes'
import { boxCode } from '@/lib/paths'
import {
  PLAN_SIZE, blockOf, childKind, fits, hasPlan, moved, overlaps, pile, placeAt, removal, removalEntries, resized, shelfEntries, shelfSize, withDescendants, type Block,
  withShelfLayout,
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
import { PLACES, PlaceIcon, placeFields, placeOf, type Place } from '@/components/PlaceKind'
import { EntityIcon } from '@/lib/icons'
import type { MessageKey } from '@/lib/i18n'

export function deleteNote(t: ReturnType<typeof useT>, places: number, boxes: number, target?: string) {
  return [
    places > 0 ? t('locations.deleteInside', { count: places }) : '',
    boxes > 0 ? (target ? t('locations.deleteBoxes', { count: boxes, target }) : t('locations.deleteBoxesNowhere', { count: boxes })) : '',
  ].filter(Boolean).join(' ')
}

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
  const [adding, setAdding] = useState<Place | null>(null)
  const [fill, setFill] = useState<{ cols: number; rows: number } | null>(null)
  // What the finger carries: a new shelf, stack … from the palette, or a box between compartments.
  const [carry, setCarry] = useState<{ place?: Place; box?: BoxRow; x: number; y: number } | null>(null)
  const [asked, setAsked] = useState<string | null>(null)
  const undo = useRef<{ id: string; block: Block | null }[]>([])
  const keys = useRef<((event: KeyboardEvent) => void) | null>(null)
  keys.current = null

  useEffect(() => {
    const listen = (event: KeyboardEvent) => keys.current?.(event)
    window.addEventListener('keydown', listen)
    return () => window.removeEventListener('keydown', listen)
  }, [])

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
  const asking = !!selected && asked === selected.id
  const boxesIn = (row: LocationRow) => {
    const ids = withDescendants(row.id, locations)
    return row.kind === 'stack' ? pile(row.id, boxes) : boxes.filter((box) => box.location_id !== null && ids.has(box.location_id))
  }
  const select = onSelect

  const shelf = room.kind === 'furniture'
  // A shelf on the lowest level cannot have compartments below it.
  const chooses = room.kind === 'room'
  const unsorted = shelf ? boxes.filter((box) => box.location_id === id) : []
  const current = (row: LocationRow) => (drag?.id === row.id ? drag.block : blockOf(row))

  async function store(row: LocationRow, block: Block | null, remember = true) {
    if (remember) undo.current.push({ id: row.id, block: current(row) })
    setDrag(block ? { id: row.id, block } : null)
    const message = await runWrite(() => writeEntity('location', {
      plan_x: block?.x ?? 0, plan_y: block?.y ?? 0, plan_w: block?.w ?? 0, plan_h: block?.h ?? 0,
    }, row.id))
    setError(message ?? '')
    if (message) setDrag(null)
  }

  function startDrag(event: ReactPointerEvent<HTMLDivElement>, row: LocationRow) {
    const start = current(row)
    if (!editing || shelf || !start || !grid.current) return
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

  const cellAt = (x: number, y: number) => {
    const box = grid.current!.getBoundingClientRect()
    if (x < box.left || x >= box.right || y < box.top || y >= box.bottom) return null
    const cell = box.width / PLAN_SIZE
    return { x: Math.min(PLAN_SIZE - 1, Math.floor((x - box.left) / cell)), y: Math.min(PLAN_SIZE - 1, Math.floor((y - box.top) / cell)) }
  }

  // F19-22: a new shelf, cabinet, freezer or stack gets its name by itself and lands where it was dropped.
  async function createPlace(kindOf: Place, x: number, y: number) {
    const cell = cellAt(x, y)
    if (!cell) return
    const block = placeAt(cell.x, cell.y, '', children)
    if (!block) { setError(t('plan.noRoom')); return }
    const base = t(`place.${kindOf}` as MessageKey)
    const taken = new Set(children.map((row) => row.name.toLowerCase()))
    let label = base
    for (let number = 2; taken.has(label.toLowerCase()); number++) label = `${base} ${number}`
    const fields = placeFields(kindOf)
    let created = ''
    const message = await runWrite(async () => {
      created = await writeEntity('location', {
        name: label, parent_id: id, ...fields, sort: children.length, plan_x: block.x, plan_y: block.y, plan_w: block.w, plan_h: block.h,
      })
    })
    setAdding(null)
    setError(message ?? '')
    if (message) return
    select(created)
  }

  async function moveBox(box: BoxRow, x: number, y: number) {
    const target = (document.elementFromPoint(x, y)?.closest('[data-drop]') as HTMLElement | null)?.dataset.drop
    if (!target || target === box.location_id) return
    setError(await runWrite(() => writeEntity('box', { location_id: target, placed_at: new Date().toISOString() }, box.id)) ?? '')
  }

  function grab(event: ReactPointerEvent<HTMLElement>, item: { place?: Place; box?: BoxRow }) {
    const element = event.currentTarget
    const origin = { x: event.clientX, y: event.clientY }
    let far = false
    element.setPointerCapture(event.pointerId)
    const move = (next: PointerEvent) => {
      if (!far && Math.hypot(next.clientX - origin.x, next.clientY - origin.y) < 8) return
      far = true
      setCarry({ ...item, x: next.clientX, y: next.clientY })
    }
    const stop = () => {
      element.removeEventListener('pointermove', move)
      element.removeEventListener('pointerup', end)
      element.removeEventListener('pointercancel', stop)
      setCarry(null)
    }
    const end = (last: PointerEvent) => {
      stop()
      if (item.box && far) void moveBox(item.box, last.clientX, last.clientY)
      else if (item.place && far) void createPlace(item.place, last.clientX, last.clientY)
      else if (item.place) { setAdding(adding === item.place ? null : item.place); setPlacing(null); setError('') }
    }
    element.addEventListener('pointermove', move)
    element.addEventListener('pointerup', end)
    element.addEventListener('pointercancel', stop)
  }

  function tapGrid(event: MouseEvent<HTMLDivElement>) {
    if (event.target !== event.currentTarget) return
    if (editing && adding) { void createPlace(adding, event.clientX, event.clientY); return }
    const row = loose.find((child) => child.id === placing)
    const cell = cellAt(event.clientX, event.clientY)
    if (!editing || !row || !cell) { select(); return }
    const block = placeAt(cell.x, cell.y, row.id, children)
    if (!block) { setError(t('plan.noRoom')); return }
    setPlacing(null)
    void store(row, block).then(() => select(row.id))
  }

  async function addChild(event: FormEvent) {
    event.preventDefault()
    const kind = childKind(room!.kind)
    const problem = validateLocation({ id: '', name, parent_id: id, kind }, locations, boxes)
    if (problem) { setError(t(problem)); return }
    let created = ''
    const message = await runWrite(async () => {
      created = await writeEntity('location', { name: name.trim(), parent_id: id, kind, sort: children.length })
    })
    if (message) { setError(message); return }
    setError('')
    setName('')
    setPlacing(created)
    grid.current?.scrollIntoView({ block: 'nearest' })
  }

  async function rename(row: LocationRow, value: string) {
    if (value.trim() === row.name) return
    const problem = validateLocation({ id: row.id, name: value, parent_id: row.parent_id, kind: row.kind }, locations, boxes)
    if (problem) { setError(t(problem)); return }
    setError(await runWrite(() => writeEntity('location', { name: value.trim() }, row.id)) ?? '')
  }

  async function destroy(row: LocationRow) {
    const message = await runWrite(() => writeBatch(removalEntries(row.id, stored, boxes, new Date().toISOString())))
    setError(message ?? '')
    setAsked(null)
    if (!message) select()
  }
  const doomed = selected ? removal(selected.id, stored, boxes) : null
  const askOrDestroy = (row: LocationRow) => {
    if (asking || (doomed!.places === 0 && doomed!.boxes.length === 0)) void destroy(row)
    else setAsked(row.id)
  }

  // F19-23: the keyboard works on the selected block of a plan from above.
  if (editing && !shelf && !inside) keys.current = (event) => {
    const target = event.target as HTMLElement
    if (target.closest('input, textarea, select, [contenteditable]')) return
    if (event.key === 'Escape') {
      if (asking) setAsked(null)
      else if (adding || placing) { setAdding(null); setPlacing(null) }
      else select()
      return
    }
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z') {
      const last = undo.current.pop()
      const row = last && children.find((child) => child.id === last.id)
      if (row && (!last.block || fits(last.block, row.id, children))) { event.preventDefault(); void store(row, last.block, false) }
      return
    }
    if (!selected || event.ctrlKey || event.metaKey || event.altKey) return
    if (event.key === 'Delete' || event.key === 'Backspace') { event.preventDefault(); askOrDestroy(selected); return }
    const step = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key]
    const start = current(selected)
    if (!step || !start) return
    event.preventDefault()
    const block = event.shiftKey ? resized(start, step[0], step[1]) : moved(start, step[0], step[1])
    const changed = block.x !== start.x || block.y !== start.y || block.w !== start.w || block.h !== start.h
    if (changed && fits(block, selected.id, children)) void store(selected, block)
  }

  // F19-12: a shelf is an even grid of compartments, named in order.
  const shelfNow = shelfSize(children)
  const want = fill ?? shelfNow ?? { cols: 2, rows: 3 }
  const surplus = children.length - want.cols * want.rows
  async function applySize() {
    const message = await runWrite(() => writeBatch(shelfEntries(id, want.cols, want.rows, stored.filter((row) => !row.deleted_at && row.parent_id === id).sort((a, b) => a.sort - b.sort),
      (number) => t('shelf.name', { number }), boxes, new Date().toISOString())))
    setError(message ?? '')
    if (!message) setFill(null)
  }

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
          onClick={() => { setEditing(!editing); setPlacing(null); setAdding(null); setDrag(null); setFill(null); setError('') }}>
          {editing ? t('plan.done') : <><Pencil size={14} />{t('plan.edit')}</>}
        </Button>
      </div>

      <div ref={grid} data-testid="plan-grid" onClick={tapGrid}
        className={`mt-5 lg:max-w-[560px] ${editing && !shelf ? 'touch-none' : ''} ${shelf
          ? `${shelfFrame} w-full`
          : `relative aspect-square w-full overflow-hidden rounded-2xl border bg-[#0d0e10] ${placing || adding ? 'border-primary' : 'border-white/[.12]'}`}`}
        style={shelf ? undefined : {
          backgroundImage: 'linear-gradient(rgb(255 255 255 / .05) 1px, transparent 1px), linear-gradient(90deg, rgb(255 255 255 / .05) 1px, transparent 1px)',
          backgroundSize: `${percent(1)} ${percent(1)}`,
        }}>
        {placed.map((row) => {
          const block = current(row)!
          const count = boxesIn(row).length
          const active = selected?.id === row.id
          const clash = editing && placed.some((other) => other.id !== row.id && overlaps(block, blockOf(other)!))
          return (
            <div key={row.id} role="button" tabIndex={0} aria-pressed={active} data-testid="plan-block" data-block={`${block.x},${block.y},${block.w},${block.h}`} data-drop={shelf && editing ? row.id : undefined}
              onPointerDown={(event) => startDrag(event, row)}
              onClick={() => select(row.id)}
              onKeyDown={(event) => { if (event.key === 'Enter') select(row.id) }}
              className={`${editing && !shelf ? 'touch-none cursor-grab' : 'cursor-pointer'} ${shelf
                ? `${compartmentClass(active, count > 0)} ${clash ? '!border-destructive' : ''}`
                : `absolute flex select-none flex-col items-center justify-center gap-1 overflow-hidden rounded-[10px] border px-1 text-center text-[10px] font-semibold leading-tight outline-none focus-visible:ring-2 focus-visible:ring-primary md:text-[11px] ${
                  active ? 'border-primary bg-primary text-primary-foreground shadow-lg shadow-primary/20'
                    : clash ? 'border-destructive bg-[#1d2025]' : count > 0 ? 'border-primary/60 bg-[#1d2025]' : 'border-white/[.14] bg-[#1d2025]'}`}`}
              style={shelf
                ? { left: percent(block.x), top: percent(block.y), width: percent(block.w), height: percent(block.h) }
                : { left: `calc(${percent(block.x)} + 2px)`, top: `calc(${percent(block.y)} + 2px)`, width: `calc(${percent(block.w)} - 4px)`, height: `calc(${percent(block.h)} - 4px)` }}>
              {shelf && <CompartmentContent name={row.name} boxes={boxesIn(row)} codes={codes} active={active}
                onGrab={editing ? (event, box) => grab(event, { box }) : undefined} grabbed={carry?.box?.id} />}
              {!shelf && placeOf(row) && <span className={`pointer-events-none ${active ? '' : 'text-primary'}`}><PlaceIcon place={placeOf(row)!} size={block.w > 1 && block.h > 1 ? 20 : 14} /></span>}
              {!shelf && <span className="pointer-events-none line-clamp-2 max-w-full break-words">{row.name}</span>}
              {!shelf && count > 0 && (
                <span data-testid="plan-count" className={`pointer-events-none absolute right-1 top-1 rounded-full px-1.5 text-[9px] leading-4 ${active ? 'bg-black/20' : 'bg-primary text-primary-foreground'}`}>{count}</span>
              )}
              {editing && !shelf && (
                <span data-handle="" data-testid="plan-handle" className="absolute bottom-0 right-0 size-6 cursor-nwse-resize">
                  <span className="pointer-events-none absolute bottom-1 right-1 size-2 rounded-br-[5px] border-b-2 border-r-2 border-current opacity-50" />
                </span>
              )}
            </div>
          )
        })}
      </div>
      <FormError>{error}</FormError>

      {shelf && (editing || unsorted.length > 0) && (
        <div className={`mt-3 rounded-2xl border border-dashed px-3 py-3 ${editing ? 'border-primary/50' : 'border-white/[.12]'}`} data-testid="shelf-unsorted" data-drop={editing ? id : undefined}>
          <p className="eyebrow mb-2">{t('shelf.unsorted')}</p>
          <div className="flex flex-wrap gap-2">
            {unsorted.length === 0 && <p className="text-[11px] text-muted-foreground">{t('shelf.dragHint')}</p>}
            {unsorted.map((box) => editing ? (
              <span key={box.id} data-testid="shelf-box" onPointerDown={(event) => grab(event, { box })}
                className={`flex min-h-10 cursor-grab touch-none select-none items-center gap-1.5 rounded-full bg-white/[.07] px-3 text-[12px] font-semibold ${carry?.box?.id === box.id ? 'opacity-30' : ''}`}>
                <EntityIcon name={box.icon} size={13} className="shrink-0 text-primary" />{box.name || boxCode(codes, box.id)?.code}
              </span>
            ) : (
              <Link key={box.id} to="/boxes/$id" params={{ id: box.id }} data-testid="shelf-box"
                className="flex min-h-10 items-center gap-1.5 rounded-full bg-white/[.07] px-3 text-[12px] font-semibold">
                <EntityIcon name={box.icon} size={13} className="shrink-0 text-primary" />{box.name || boxCode(codes, box.id)?.code}
              </Link>
            ))}
          </div>
        </div>
      )}

      {editing && shelf && locationDepth(room, locations) < 4 && (
        <Card className="mt-4 p-4" data-testid="shelf-fill">
          <p className="eyebrow mb-3">{t('shelf.size')}</p>
          <ShelfSize min={1} cols={want.cols} rows={want.rows} onChange={(cols, rows) => setFill({ cols, rows })}
            note={surplus > 0 ? t('shelf.shrink', { count: surplus }) : undefined} />
          <Button type="button" className="mt-3 w-full" data-testid="shelf-apply"
            disabled={shelfNow !== null && shelfNow.cols === want.cols && shelfNow.rows === want.rows && children.every((row, index) => row.name === t('shelf.name', { number: index + 1 }))}
            onClick={() => void applySize()}>{t('shelf.apply')}</Button>
        </Card>
      )}

      {editing && !shelf && (
        <div className="mt-4 space-y-4">
          {chooses && (
            <div>
              <p className="eyebrow mb-2">{t('plan.palette')}</p>
              <div className="grid grid-cols-4 gap-2" data-testid="plan-palette">
                {PLACES.map((item) => (
                  <button key={item} type="button" data-testid={`palette-${item}`} aria-pressed={adding === item} onPointerDown={(event) => grab(event, { place: item })}
                    className={`flex min-h-[72px] touch-none select-none flex-col items-center justify-center gap-1.5 rounded-2xl px-1 text-[11px] font-semibold ${
                      adding === item ? 'bg-primary text-primary-foreground' : 'border border-white/[.12] bg-card'}`}>
                    <span className={adding === item ? '' : 'text-primary'}><PlaceIcon place={item} size={24} /></span>{t(`place.${item}` as MessageKey)}
                  </button>
                ))}
              </div>
              {adding && <p className="mt-2 text-[11px] text-primary" role="status">{t('plan.placeHint')}</p>}
            </div>
          )}
          <dl className="hidden flex-wrap gap-x-5 gap-y-2 text-[11px] text-muted-foreground md:flex" data-testid="plan-keys">
            {([['← ↑ → ↓', 'plan.keyMove'], ['Shift + ← ↑ → ↓', 'plan.keySize'], ['Del', 'plan.keyDelete'], ['Ctrl + Z', 'plan.keyUndo'], ['Esc', 'plan.keyEscape']] as const).map(([key, label]) => (
              <div key={label} className="flex items-center gap-1.5">
                <dt><kbd className="rounded-md border border-white/[.16] bg-card px-1.5 py-0.5 font-mono text-[10px] text-foreground">{key}</kbd></dt>
                <dd>{t(label)}</dd>
              </div>
            ))}
            {!selected && <p className="w-full">{t('plan.keysFirst')}</p>}
          </dl>
          {selected && (
            <Card className="p-4" data-testid="plan-tools">
              <input key={selected.id + selected.name} className={inputClass} defaultValue={selected.name} maxLength={40} aria-label={t('plan.rename')} data-testid="plan-rename"
                onBlur={(event) => void rename(selected, event.target.value)}
                onKeyDown={(event) => { if (event.key === 'Enter') event.currentTarget.blur() }} />
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <button type="button" data-testid="plan-delete" onClick={() => askOrDestroy(selected)}
                  className="flex h-11 items-center gap-1.5 rounded-full border border-destructive/50 px-4 text-[11px] font-semibold text-destructive"><Trash2 size={14} />{t('locations.delete')}</button>
                <button type="button" onClick={() => { void store(selected, null); select() }}
                  className="flex h-11 items-center gap-1.5 rounded-full border border-white/[.12] px-4 text-[11px] font-semibold text-muted-foreground"><X size={14} />{t('plan.remove')}</button>
                <span className="ml-auto">{open(selected, 'plan-open-edit')}</span>
              </div>
              {asking && doomed && (
                <p className="mt-3 text-[12px] text-destructive" role="alert" data-testid="plan-delete-ask">
                  {deleteNote(t, doomed.places, doomed.boxes.length, room.name)} {t('locations.deleteAgain')}
                </p>
              )}
            </Card>
          )}
          {loose.length > 0 && (
            <div>
              <p className="eyebrow mb-2">{t('plan.loose')}</p>
              <div className="flex flex-wrap gap-2">
                {loose.map((row) => (
                  <button key={row.id} type="button" data-testid="plan-chip" aria-pressed={placing === row.id}
                    onClick={() => { setPlacing(placing === row.id ? null : row.id); setAdding(null); setError('') }}
                    className={`rounded-full px-3.5 py-2.5 text-[12px] font-semibold ${placing === row.id ? 'bg-primary text-primary-foreground' : 'border border-white/[.12]'}`}>{row.name}</button>
                ))}
              </div>
              {placing && <p className="mt-2 text-[11px] text-primary" role="status">{t('plan.placeHint')}</p>}
            </div>
          )}
          {!chooses && (
            <form onSubmit={(event) => void addChild(event)} className="flex gap-2">
              <input className={inputClass} value={name} maxLength={40} aria-label={t('plan.newName')} placeholder={t('plan.newName')}
                onChange={(event) => setName(event.target.value)} />
              <Button type="submit" disabled={!name.trim()}>{t('plan.add')}</Button>
            </form>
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
          {selected.kind === 'stack' && boxesIn(selected).length > 1 && <p className="border-t border-white/[.06] px-4 py-2 text-[11px] text-muted-foreground">{t('stack.order')}</p>}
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
      {carry && (
        <div className="pointer-events-none fixed z-[100] flex -translate-x-1/2 -translate-y-1/2 items-center gap-1.5 rounded-full bg-primary px-3 py-2 text-[12px] font-semibold text-primary-foreground shadow-xl"
          style={{ left: carry.x, top: carry.y }} data-testid="plan-carry">
          {carry.place ? <><PlaceIcon place={carry.place} size={16} />{t(`place.${carry.place}` as MessageKey)}</>
            : <><EntityIcon name={carry.box!.icon} size={14} />{carry.box!.name || boxCode(codes, carry.box!.id)?.code}</>}
        </div>
      )}
      {inside && (
        <Sheet title={locations.find((row) => row.id === inside.id)?.name ?? ''} testId="shelf-sheet" onClose={() => setInside(null)}>
          <Plan embedded id={inside.id} at={inside.at} startEditing={editing} onSelect={(block) => setInside({ id: inside.id, at: block })} />
        </Sheet>
      )}
    </section>
  )
}
