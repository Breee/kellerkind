import { useEffect, useMemo, useRef, useState, type MouseEvent, type PointerEvent as ReactPointerEvent } from 'react'
import { Link, useNavigate } from '@tanstack/react-router'
import { ArrowLeft, ChevronRight, Minus, Package, Pencil, Plus, Settings2, Trash2, X } from 'lucide-react'
import { useT } from '@/lib/i18n'
import { runWrite } from '@/lib/writes'
import { boxCode } from '@/lib/paths'
import {
  MAX_ROOM, PLAN_SIZE, blockOf, fits, gridOf, holds, hasPlan, movedGroup, overlaps, pile, placeAt, removal, removalEntries, resized, shelfEntries, shelfSize, withDescendants, type Block,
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
import { Confirm } from '@/components/Confirm'
import { PLACES, PlaceIcon, placeFields, placeOf, type Place } from '@/components/PlaceKind'
import { EntityIcon } from '@/lib/icons'
import type { MessageKey } from '@/lib/i18n'

export function deleteNote(t: ReturnType<typeof useT>, places: number, boxes: number, target?: string) {
  return [
    places > 0 ? t('locations.deleteInside', { count: places }) : '',
    boxes > 0 ? (target ? t('locations.deleteBoxes', { count: boxes, target }) : t('locations.deleteBoxesNowhere', { count: boxes })) : '',
  ].filter(Boolean).join(' ')
}

const same = (a: Block, b: Block) => a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h

// One plan (F19). `embedded` is the front view inside a block's sheet: no page
// header, no edit button, the mode is the one of the room.
export function Plan({ id, at, onSelect, embedded = false, startEditing = false }: {
  id: string; at?: string; onSelect: (block?: string) => void; embedded?: boolean; startEditing?: boolean
}) {
  const t = useT()
  const stored = useReplicaList<LocationRow>('location', false)
  const locations = useMemo(() => withShelfLayout(stored), [stored])
  const boxes = useReplicaList<BoxRow>('box')
  const codes = useReplicaList<CodeRow>('code')
  const grid = useRef<HTMLDivElement>(null)
  const root = useRef<HTMLElement>(null)
  const [editState, setEditState] = useState(startEditing)
  const editing = embedded ? startEditing : editState
  const [sel, setSel] = useState<string | undefined>(at)
  const [sheet, setSheet] = useState<string | null>(null)
  const [roomOpen, setRoomOpen] = useState(false)
  const [placing, setPlacing] = useState<string | null>(null)
  const [drag, setDrag] = useState<Record<string, Block> | null>(null)
  const [error, setError] = useState('')
  const [adding, setAdding] = useState<Place | null>(null)
  const [fill, setFill] = useState<{ cols: number; rows: number } | null>(null)
  // What the finger carries: a new shelf, stack … from the palette, or a box between compartments.
  const [carry, setCarry] = useState<{ place?: Place; box?: BoxRow; count?: number; x: number; y: number } | null>(null)
  const [ask, setAsk] = useState<string[] | null>(null)
  // F19-24: several blocks of a plan from above, or several boxes of a shelf, picked together.
  const [group, setGroup] = useState<string[]>([])
  const [frame, setFrame] = useState<{ x0: number; y0: number; x1: number; y1: number } | null>(null)
  // F19-15: a shelf from the front grows with the fullest compartment.
  const [front, setFront] = useState(0)
  // A drag ends with a click on the grid; it must neither open a sheet nor clear the pick.
  const skipClick = useRef(false)
  const undo = useRef<{ id: string; block: Block | null }[][]>([])
  const keys = useRef<((event: KeyboardEvent) => void) | null>(null)
  keys.current = null

  useEffect(() => {
    const listen = (event: KeyboardEvent) => keys.current?.(event)
    window.addEventListener('keydown', listen)
    return () => window.removeEventListener('keydown', listen)
  }, [])

  // F19-08: `at` in the URL only highlights the block; the sheet opens on a tap.
  useEffect(() => { setSel(at) }, [at])

  // A dropped block is shown where it was put until the replica list has caught up.
  useEffect(() => {
    if (!drag) return
    const caught = Object.entries(drag).every(([key, block]) => {
      const row = locations.find((item) => item.id === key)
      const stored = row ? blockOf(row) : null
      return !row || (stored !== null && same(stored, block))
    })
    if (caught) setDrag(null)
  }, [locations, drag])

  // F19-15: the frame of a shelf grows until the fullest compartment is shown whole.
  useEffect(() => {
    const element = grid.current
    const plan = locations.find((row) => row.id === id && !row.deleted_at)
    if (!plan || plan.kind !== 'furniture' || !element) return
    const measure = () => {
      const width = element.clientWidth
      if (!width) return
      const need = [...element.querySelectorAll<HTMLElement>('[data-compartment]')].reduce((most, item) => {
        const row = locations.find((entry) => entry.id === item.dataset.compartment)
        const block = row ? blockOf(row) : null
        if (!block) return most
        // The list inside shrinks to fit, so the compartment's own height says nothing: add up what it holds.
        const style = getComputedStyle(item)
        const content = [...item.children].reduce((sum, child) => sum + child.scrollHeight + parseFloat(getComputedStyle(child).marginTop), 0)
        const whole = content + parseFloat(style.paddingTop) + parseFloat(style.paddingBottom) + item.offsetHeight - item.clientHeight
        return Math.max(most, whole / (block.h / PLAN_SIZE))
      }, width)
      const frame = element.offsetHeight - element.clientHeight
      setFront(Math.round(need) > Math.round(width) + 1 ? Math.ceil(need) + frame : 0)
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    return () => observer.disconnect()
  }, [id, locations, boxes])

  const navigate = useNavigate()
  const [askRoom, setAskRoom] = useState(false)
  const room = locations.find((row) => row.id === id && !row.deleted_at)
  if (!room || !hasPlan(room)) {
    return (
      <section className="px-5 pb-28 pt-6">
        <Link to="/plan" className="flex min-h-11 items-center gap-2 text-xs text-muted-foreground"><ArrowLeft size={15} /> {t('route.locations.title')}</Link>
        <Card className="mt-5 p-5 text-[13px]">{t('plan.unknown')}</Card>
      </section>
    )
  }

  const children = locations.filter((row) => !row.deleted_at && row.parent_id === id).sort((a, b) => a.sort - b.sort)
  const placed = children.filter((row) => blockOf(row))
  const loose = children.filter((row) => !blockOf(row))
  const selected = placed.find((row) => row.id === sel)
  const boxesIn = (row: LocationRow) => {
    const ids = withDescendants(row.id, locations)
    return row.kind === 'stack' ? pile(row.id, boxes) : boxes.filter((box) => box.location_id !== null && ids.has(box.location_id))
  }
  const select = (block?: string) => { setSel(block); onSelect(block) }

  const shelf = room.kind === 'furniture'
  const size = gridOf(room)
  const px = (cells: number) => `${(cells * 100) / size.w}%`
  const py = (cells: number) => `${(cells * 100) / size.h}%`
  // A shelf on the lowest level cannot have compartments below it.
  const chooses = room.kind === 'room'
  const otherRooms = chooses ? locations.filter((row) => !row.deleted_at && row.kind === 'room' && row.id !== id).sort((a, b) => a.name.localeCompare(b.name)) : []
  const unsorted = shelf ? boxes.filter((box) => box.location_id === id) : []
  const current = (row: LocationRow) => drag?.[row.id] ?? blockOf(row)
  const picked = shelf ? [] : group.length > 1 ? placed.filter((row) => group.includes(row.id)).map((row) => row.id) : selected ? [selected.id] : []
  const pickedRows = placed.filter((row) => picked.includes(row.id))
  const setPicked = (ids: string[]) => {
    if (ids.length > 1) { setGroup(ids); select() } else { setGroup([]); select(ids[0]) }
  }
  const modifier = (event: { shiftKey: boolean; ctrlKey: boolean; metaKey: boolean }) => event.shiftKey || event.ctrlKey || event.metaKey
  const apart = (rows: LocationRow[]) => children.filter((row) => !rows.includes(row))

  const sheetBlock = placed.find((row) => row.id === sheet)
  const sheetBoxes = sheetBlock ? boxesIn(sheetBlock) : []

  async function storeMany(changes: { row: LocationRow; block: Block | null; was?: Block | null }[], remember = true) {
    if (remember) undo.current.push(changes.map(({ row, was }) => ({ id: row.id, block: was === undefined ? current(row) : was })))
    setDrag((before) => {
      const next = { ...before }
      for (const { row, block } of changes) { if (block) next[row.id] = block; else delete next[row.id] }
      return Object.keys(next).length > 0 ? next : null
    })
    const message = await runWrite(() => writeBatch(changes.map(({ row, block }) => ({
      entity: 'location' as const, id: row.id, payload: { plan_x: block?.x ?? 0, plan_y: block?.y ?? 0, plan_w: block?.w ?? 0, plan_h: block?.h ?? 0 },
    }))))
    setError(message ?? '')
    if (message) setDrag(null)
  }
  const store = (row: LocationRow, block: Block | null, remember = true) => storeMany([{ row, block }], remember)

  // F19-07: a drag selects the block it moved; the click that follows must not open its sheet.
  const wasDragged = () => { skipClick.current = true }

  function startDrag(event: ReactPointerEvent<HTMLDivElement>, row: LocationRow) {
    const start = current(row)
    if (!editing || shelf || !start || !grid.current || modifier(event)) return
    const resize = (event.target as HTMLElement).dataset.handle !== undefined
    const rows = !resize && picked.length > 1 && picked.includes(row.id) ? pickedRows : [row]
    const starts = rows.map((member) => current(member)!)
    const others = apart(rows)
    const cell = grid.current.clientWidth / size.w
    const element = event.currentTarget
    const origin = { x: event.clientX, y: event.clientY }
    let last = starts
    let far = false
    element.setPointerCapture(event.pointerId)
    const move = (next: PointerEvent) => {
      if (!far && Math.hypot(next.clientX - origin.x, next.clientY - origin.y) >= 4) far = true
      const dx = Math.round((next.clientX - origin.x) / cell)
      const dy = Math.round((next.clientY - origin.y) / cell)
      const blocks = resize ? [resized(start, dx, dy, size)] : movedGroup(starts, dx, dy, size)
      if (!blocks.every((block) => fits(block, '', others, size))) return
      last = blocks
      setDrag((before) => ({ ...before, ...Object.fromEntries(rows.map((member, index) => [member.id, blocks[index]])) }))
    }
    const end = () => {
      element.removeEventListener('pointermove', move)
      element.removeEventListener('pointerup', end)
      element.removeEventListener('pointercancel', end)
      if (far) wasDragged()
      if (!last.some((block, index) => !same(block, starts[index]))) { setDrag(null); return }
      if (rows.length === 1) setPicked([row.id])
      void storeMany(rows.map((member, index) => ({ row: member, block: last[index], was: starts[index] })))
    }
    element.addEventListener('pointermove', move)
    element.addEventListener('pointerup', end)
    element.addEventListener('pointercancel', end)
  }

  const cellAt = (x: number, y: number) => {
    const box = grid.current!.getBoundingClientRect()
    if (x < box.left || x >= box.right || y < box.top || y >= box.bottom) return null
    const cell = box.width / size.w
    return { x: Math.min(size.w - 1, Math.floor((x - box.left) / cell)), y: Math.min(size.h - 1, Math.floor((y - box.top) / cell)) }
  }

  // F19-22: a new shelf, cabinet, freezer or stack gets its name by itself and lands where it was dropped.
  async function createPlace(kindOf: Place, x: number, y: number) {
    const cell = cellAt(x, y)
    if (!cell) return
    const block = placeAt(cell.x, cell.y, '', children, size)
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

  async function moveBoxes(list: BoxRow[], x: number, y: number) {
    const target = (document.elementFromPoint(x, y)?.closest('[data-drop]') as HTMLElement | null)?.dataset.drop
    const moving = target ? list.filter((box) => box.location_id !== target) : []
    if (!target || moving.length === 0) return
    const now = new Date().toISOString()
    setGroup([])
    setError(await runWrite(() => writeBatch(moving.map((box) => ({ entity: 'box' as const, id: box.id, payload: { location_id: target, placed_at: now } })))) ?? '')
  }

  // F19-24: with the mouse, a frame drawn on the plan picks every block (or box of a shelf) it touches.
  function startFrame(event: ReactPointerEvent<HTMLDivElement>) {
    if (!editing || adding || placing || event.pointerType !== 'mouse' || event.button !== 0) return
    const target = event.target as HTMLElement
    if (shelf ? target.closest('[data-box]') : target !== event.currentTarget) return
    const origin = { x: event.clientX, y: event.clientY }
    const base = modifier(event) ? (shelf ? group : picked) : []
    let far = false
    const move = (next: PointerEvent) => {
      if (!far && Math.hypot(next.clientX - origin.x, next.clientY - origin.y) < 4) return
      far = true
      setFrame({ x0: origin.x, y0: origin.y, x1: next.clientX, y1: next.clientY })
    }
    const end = (last: PointerEvent) => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', end)
      setFrame(null)
      if (!far) return
      wasDragged()
      const left = Math.min(origin.x, last.clientX), right = Math.max(origin.x, last.clientX)
      const top = Math.min(origin.y, last.clientY), bottom = Math.max(origin.y, last.clientY)
      const hit = [...(root.current?.querySelectorAll<HTMLElement>(shelf ? '[data-box]' : '[data-id]') ?? [])].filter((element) => {
        const box = element.getBoundingClientRect()
        return box.left < right && box.right > left && box.top < bottom && box.bottom > top
      }).map((element) => (shelf ? element.dataset.box! : element.dataset.id!))
      const ids = [...new Set([...base, ...hit])]
      if (shelf) setGroup(ids)
      else setPicked(ids)
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', end)
  }

  // F19-06: a tap opens the sheet of the block; a shelf only highlights its compartments.
  function openBlock(row: LocationRow) {
    setGroup([])
    select(row.id)
    if (!shelf) setSheet(row.id)
  }

  function clickBlock(event: { shiftKey: boolean; ctrlKey: boolean; metaKey: boolean }, row: LocationRow) {
    if (editing && (adding || placing)) return
    if (editing && modifier(event)) {
      if (shelf) return
      setPicked(picked.includes(row.id) ? picked.filter((item) => item !== row.id) : [...picked, row.id])
      return
    }
    if (picked.length > 1 && picked.includes(row.id)) return
    openBlock(row)
  }

  function grab(event: ReactPointerEvent<HTMLElement>, item: { place?: Place; box?: BoxRow }) {
    const element = event.currentTarget
    const origin = { x: event.clientX, y: event.clientY }
    const toggles = modifier(event)
    const many = item.box && group.length > 1 && group.includes(item.box.id) ? boxes.filter((box) => group.includes(box.id)) : item.box ? [item.box] : []
    let far = false
    element.setPointerCapture(event.pointerId)
    const move = (next: PointerEvent) => {
      if (!far && Math.hypot(next.clientX - origin.x, next.clientY - origin.y) < 8) return
      far = true
      setCarry({ ...item, count: many.length, x: next.clientX, y: next.clientY })
    }
    const stop = () => {
      element.removeEventListener('pointermove', move)
      element.removeEventListener('pointerup', end)
      element.removeEventListener('pointercancel', stop)
      setCarry(null)
    }
    const end = (last: PointerEvent) => {
      stop()
      if (item.box && far) void moveBoxes(many, last.clientX, last.clientY)
      else if (item.box && toggles) setGroup(group.includes(item.box.id) ? group.filter((box) => box !== item.box!.id) : [...group, item.box.id])
      else if (item.box) setGroup([])
      else if (item.place && far) void createPlace(item.place, last.clientX, last.clientY)
      else if (item.place) { setAdding(adding === item.place ? null : item.place); setPlacing(null); setError('') }
    }
    element.addEventListener('pointermove', move)
    element.addEventListener('pointerup', end)
    element.addEventListener('pointercancel', stop)
  }

  function tapGrid(event: MouseEvent<HTMLDivElement>) {
    if (event.target !== event.currentTarget || skipClick.current) return
    setGroup([])
    if (editing && adding) { void createPlace(adding, event.clientX, event.clientY); return }
    const row = loose.find((child) => child.id === placing)
    const cell = cellAt(event.clientX, event.clientY)
    if (!editing || !row || !cell) { select(); return }
    const block = placeAt(cell.x, cell.y, row.id, children, size)
    if (!block) { setError(t('plan.noRoom')); return }
    setPlacing(null)
    void store(row, block).then(() => select(row.id))
  }

  // F19-26: a place moved to another room arrives there off the plan.
  async function moveTo(row: LocationRow, target: string) {
    const problem = validateLocation({ id: row.id, name: row.name, parent_id: target, kind: row.kind }, locations, boxes)
    if (problem) { setError(t(problem)); return }
    select()
    setError(await runWrite(() => writeEntity('location', { parent_id: target, plan_x: 0, plan_y: 0, plan_w: 0, plan_h: 0 }, row.id)) ?? '')
  }

  async function destroyRoom() {
    const message = await runWrite(() => writeBatch(removalEntries(id, stored, boxes, new Date().toISOString())))
    if (message) { setAskRoom(false); setError(message); return }
    void navigate({ to: '/plan' })
  }

  async function rename(row: LocationRow, value: string) {
    if (value.trim() === row.name) return
    const problem = validateLocation({ id: row.id, name: value, parent_id: row.parent_id, kind: row.kind }, locations, boxes)
    if (problem) { setError(t(problem)); return }
    setError(await runWrite(() => writeEntity('location', { name: value.trim() }, row.id)) ?? '')
  }

  async function resizeRoom(side: 'w' | 'h', step: number) {
    const next = { ...size, [side]: size[side] + step }
    if (next[side] < 1 || next[side] > MAX_ROOM) return
    if (!holds(next, children)) { setError(t('plan.sizeBlocked')); return }
    setError(await runWrite(() => writeEntity('location', { grid_w: next.w, grid_h: next.h }, room!.id)) ?? '')
  }

  async function destroy(ids: string[]) {
    const now = new Date().toISOString()
    const message = await runWrite(() => writeBatch(ids.flatMap((item) => removalEntries(item, stored, boxes, now))))
    setError(message ?? '')
    setAsk(null)
    if (!message) setPicked([])
  }
  const doomed = (ask ?? []).map((item) => removal(item, stored, boxes))

  // F19-23: the keyboard works on the selected block of a plan from above.
  if (editing && !shelf && !sheet && !roomOpen && !ask) keys.current = (event) => {
    const target = event.target as HTMLElement
    if (target.closest('input, textarea, select, [contenteditable]')) return
    if (event.key === 'Escape') {
      if (adding || placing) { setAdding(null); setPlacing(null) }
      else setPicked([])
      return
    }
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z') {
      const last = undo.current.pop() ?? []
      const rows = last.map((entry) => children.find((child) => child.id === entry.id))
      const others = apart(rows.filter((row): row is LocationRow => !!row))
      if (last.length > 0 && rows.every(Boolean) && last.every((entry) => !entry.block || fits(entry.block, '', others, size))) {
        event.preventDefault()
        void storeMany(last.map((entry, index) => ({ row: rows[index]!, block: entry.block })), false)
      }
      return
    }
    if (pickedRows.length === 0 || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return
    if (event.key === 'Delete' || event.key === 'Backspace') { event.preventDefault(); setAsk(picked); return }
    const step = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key]
    if (!step) return
    event.preventDefault()
    const starts = pickedRows.map((row) => current(row)!)
    const blocks = movedGroup(starts, step[0], step[1], size)
    const others = apart(pickedRows)
    if (!same(blocks[0], starts[0]) && blocks.every((block) => fits(block, '', others, size))) void storeMany(pickedRows.map((row, index) => ({ row, block: blocks[index] })))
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

  const showsFill = editing && shelf && locationDepth(room, locations) < 4
  const fillCard = showsFill && (
    <Card className="p-4" data-testid="shelf-fill">
      <p className="eyebrow mb-3">{t('shelf.size')}</p>
      <ShelfSize min={1} cols={want.cols} rows={want.rows} onChange={(cols, rows) => setFill({ cols, rows })}
        note={surplus > 0 ? t('shelf.shrink', { count: surplus }) : undefined} />
      <Button type="button" className="mt-3 w-full" data-testid="shelf-apply"
        disabled={shelfNow !== null && shelfNow.cols === want.cols && shelfNow.rows === want.rows && children.every((row, index) => row.name === t('shelf.name', { number: index + 1 }))}
        onClick={() => void applySize()}>{t('shelf.apply')}</Button>
    </Card>
  )

  const board = (
    <div ref={grid} data-testid="plan-grid" data-grid={`${size.w},${size.h}`} onClick={tapGrid} onPointerDown={(event) => { skipClick.current = false; startFrame(event) }}
      className={`${fillCard ? 'mt-4' : 'mt-5'} ${editing ? 'select-none' : ''} ${editing && !shelf ? 'touch-none' : ''} ${shelf
        ? `${shelfFrame} aspect-square w-full`
        : `relative w-full overflow-hidden rounded-2xl border bg-[#0d0e10] ${placing || adding ? 'border-primary' : 'border-white/[.12]'}`}`}
      style={shelf ? { minHeight: front || undefined } : {
        aspectRatio: `${size.w} / ${size.h}`,
        maxWidth: `calc(70svh * ${size.w / size.h})`,
        backgroundImage: 'linear-gradient(rgb(255 255 255 / .05) 1px, transparent 1px), linear-gradient(90deg, rgb(255 255 255 / .05) 1px, transparent 1px)',
        backgroundSize: `${px(1)} ${py(1)}`,
      }}>
      {placed.map((row) => {
        const block = current(row)!
        const count = boxesIn(row).length
        const active = shelf ? selected?.id === row.id : picked.includes(row.id)
        const clash = editing && placed.some((other) => other.id !== row.id && overlaps(block, blockOf(other)!))
        return (
          <div key={row.id} role="button" tabIndex={0} aria-pressed={active} data-testid="plan-block" data-id={row.id} data-block={`${block.x},${block.y},${block.w},${block.h}`} data-drop={shelf && editing ? row.id : undefined}
            data-compartment={shelf ? row.id : undefined}
            onPointerDown={(event) => { skipClick.current = false; startDrag(event, row) }}
            onClick={(event) => {
              if (skipClick.current || (event.target as HTMLElement).closest('a, [data-testid="shelf-box"]')) return
              clickBlock(event, row)
            }}
            onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); openBlock(row) } }}
            className={`${editing && !shelf ? 'touch-none cursor-grab' : 'cursor-pointer'} ${shelf
              ? `${compartmentClass(active, count > 0)} ${clash ? '!border-destructive' : ''}`
              : `absolute flex select-none flex-col items-center justify-center gap-1 overflow-hidden rounded-[10px] border px-1 text-center text-[10px] font-semibold leading-tight outline-none focus-visible:ring-2 focus-visible:ring-primary md:text-[11px] ${
                active ? 'border-primary bg-primary text-primary-foreground shadow-lg shadow-primary/20'
                  : clash ? 'border-destructive bg-[#1d2025]' : count > 0 ? 'border-primary/60 bg-[#1d2025]' : 'border-white/[.14] bg-[#1d2025]'}`}`}
            style={shelf
              ? { left: px(block.x), top: py(block.y), width: px(block.w), height: py(block.h) }
              : { left: `calc(${px(block.x)} + 2px)`, top: `calc(${py(block.y)} + 2px)`, width: `calc(${px(block.w)} - 4px)`, height: `calc(${py(block.h)} - 4px)` }}>
            {shelf && <CompartmentContent name={row.name} boxes={boxesIn(row)} codes={codes} active={active} all link={!editing}
              onGrab={editing ? (event, box) => grab(event, { box }) : undefined} grabbed={carry?.box?.id} picked={editing ? group : undefined} />}
            {!shelf && placeOf(row) && <span className={`pointer-events-none ${active ? '' : 'text-primary'}`}><PlaceIcon place={placeOf(row)!} size={block.w > 1 && block.h > 1 ? 20 : 14} /></span>}
            {!shelf && <span className="pointer-events-none line-clamp-2 max-w-full break-words hyphens-auto" data-testid="plan-name">{row.name}</span>}
            {!shelf && count > 0 && (
              <span data-testid="plan-count" className={`pointer-events-none absolute right-1 top-1 rounded-full px-1.5 text-[9px] leading-4 ${active ? 'bg-black/20' : 'bg-primary text-primary-foreground'}`}>{count}</span>
            )}
            {editing && !shelf && !(picked.length > 1 && picked.includes(row.id)) && (
              <span data-handle="" data-testid="plan-handle" className="absolute bottom-0 right-0 size-6 cursor-nwse-resize">
                <span className="pointer-events-none absolute bottom-1 right-1 size-2 rounded-br-[5px] border-b-2 border-r-2 border-current opacity-50" />
              </span>
            )}
          </div>
        )
      })}
      {shelf && !editing && children.length === 0 && (
        <p className="pointer-events-none absolute inset-0 flex items-center justify-center px-6 text-center text-[12px] text-muted-foreground" data-testid="shelf-empty">{t('shelf.empty')}</p>
      )}
    </div>
  )

  const unsortedBlock = shelf && (editing || unsorted.length > 0) && (
    <div className={`mt-3 rounded-2xl border border-dashed px-3 py-3 ${editing ? 'border-primary/50' : 'border-white/[.12]'}`} data-testid="shelf-unsorted" data-drop={editing ? id : undefined}>
      <p className="eyebrow mb-2">{t('shelf.unsorted')}</p>
      <div className="flex flex-wrap gap-2">
        {unsorted.length === 0 && <p className="text-[11px] text-muted-foreground">{t('shelf.dragHint')}</p>}
        {unsorted.map((box) => editing ? (
          <span key={box.id} data-testid="shelf-box" data-box={box.id} aria-selected={group.includes(box.id) || undefined} onPointerDown={(event) => grab(event, { box })}
            className={`${group.includes(box.id) ? 'ring-2 ring-primary' : ''} flex min-h-11 cursor-grab touch-none select-none items-center gap-1.5 rounded-full bg-white/[.07] px-3 text-[12px] font-semibold ${carry?.box?.id === box.id ? 'opacity-30' : ''}`}>
            <EntityIcon name={box.icon} size={13} className="shrink-0 text-primary" />{box.name || boxCode(codes, box.id)?.code}
          </span>
        ) : (
          <Link key={box.id} to="/boxes/$id" params={{ id: box.id }} data-testid="shelf-box"
            className="flex min-h-11 items-center gap-1.5 rounded-full bg-white/[.07] px-3 text-[12px] font-semibold">
            <EntityIcon name={box.icon} size={13} className="shrink-0 text-primary" />{box.name || boxCode(codes, box.id)?.code}
          </Link>
        ))}
      </div>
    </div>
  )

  // Under the plan only what is needed to build stays. From 1024 px it stands beside the plan.
  const building = editing && !shelf && (
    <>
      {chooses && (
        <div>
          <p className={`mb-2 text-[11px] ${children.length === 0 ? 'font-semibold text-primary' : 'text-muted-foreground'}`} data-testid={children.length === 0 ? 'plan-step-shelf' : undefined}>
            {children.length === 0 ? t('plan.stepShelf') : t('plan.palette')}
          </p>
          <div className="grid grid-cols-4 gap-2 lg:grid-cols-2" data-testid="plan-palette">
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
      {picked.length > 1 && (
        <Card className="p-4" data-testid="plan-group">
          <p className="text-[14px] font-bold">{t('plan.many', { count: picked.length })}</p>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <button type="button" data-testid="plan-delete" onClick={() => setAsk(picked)}
              className="flex h-11 items-center gap-1.5 rounded-full border border-destructive/50 px-4 text-[11px] font-semibold text-destructive"><Trash2 size={14} />{t('locations.delete')}</button>
            <button type="button" onClick={() => { void storeMany(pickedRows.map((row) => ({ row, block: null }))); setPicked([]) }}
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
                onClick={() => { setPlacing(placing === row.id ? null : row.id); setAdding(null); setError('') }}
                className={`flex min-h-11 items-center justify-center rounded-full px-3.5 py-2.5 text-[12px] font-semibold ${placing === row.id ? 'bg-primary text-primary-foreground' : 'border border-white/[.12]'}`}>{row.name}</button>
            ))}
          </div>
          {placing && <p className="mt-2 text-[11px] text-primary" role="status">{t('plan.placeHint')}</p>}
        </div>
      )}
      <dl className="hidden flex-wrap gap-x-5 gap-y-2 text-[11px] text-muted-foreground lg:flex" data-testid="plan-keys">
        {([['← ↑ → ↓', 'plan.keyMove'], ['Del', 'plan.keyDelete'], ['Ctrl + Z', 'plan.keyUndo'], ['Esc', 'plan.keyEscape'], ['Shift', 'plan.keyMany']] as const).map(([key, label]) => (
          <div key={label} className="flex items-center gap-1.5">
            <dt><kbd className="rounded-md border border-white/[.16] bg-card px-1.5 py-0.5 font-mono text-[10px] text-foreground">{key}</kbd></dt>
            <dd>{t(label)}</dd>
          </div>
        ))}
        {picked.length === 0 && <p className="w-full">{t('plan.keysFirst')}</p>}
      </dl>
    </>
  )

  return (
    <section ref={root} className={embedded ? '' : 'page-wide px-5 pb-28 pt-6 md:pb-8'}>
      {!embedded && (shelf && room.parent_id
        ? <Link to="/plan/$id" params={{ id: room.parent_id }} search={{ at: room.id }} className="flex min-h-11 items-center gap-2 text-xs text-muted-foreground"><ArrowLeft size={15} /> {locations.find((row) => row.id === room.parent_id)?.name}</Link>
        : <Link to="/plan" className="flex min-h-11 items-center gap-2 text-xs text-muted-foreground"><ArrowLeft size={15} /> {t('route.locations.title')}</Link>)}
      <div className={`flex items-end justify-between gap-3 ${embedded ? '' : 'mt-4'}`}>
        <div className="min-w-0">
          <p className={`eyebrow ${embedded ? '' : 'mb-2'}`} data-testid="plan-view">{t(room.kind === 'furniture' ? 'plan.front' : 'plan.above')}</p>
          {!embedded && <h1 className="display-title truncate">{room.name}<span className="text-primary">.</span></h1>}
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {!embedded && editing && chooses && (
            <button type="button" data-testid="plan-room-open" aria-label={t('plan.room')} onClick={() => { setRoomOpen(true); setError('') }}
              className="flex size-11 items-center justify-center rounded-full border border-white/[.12] text-muted-foreground"><Settings2 size={18} /></button>
          )}
          {!embedded && (
            <Button variant={editing ? 'default' : 'outline'} data-testid="plan-edit" aria-pressed={editing}
              onClick={() => { setEditState(!editing); setPlacing(null); setAdding(null); setDrag(null); setFill(null); setGroup([]); setError('') }}>
              {editing ? t('plan.done') : <><Pencil size={14} />{t('plan.edit')}</>}
            </Button>
          )}
        </div>
      </div>

      {editing && !shelf && !embedded ? (
        <div className="lg:grid lg:grid-cols-[minmax(0,1fr)_280px] lg:items-start lg:gap-6">
          <div>
            {board}
            {!sheet && !roomOpen && <FormError>{error}</FormError>}
          </div>
          <div className="mt-4 space-y-4 lg:mt-0">{building}</div>
        </div>
      ) : (
        <>
          {fillCard}
          {board}
          {!sheet && !roomOpen && <FormError>{error}</FormError>}
          {unsortedBlock}
          {!editing && !shelf && placed.length === 0 && <Empty icon="putAway" text={t('plan.empty')} className="mt-5" />}
          {!editing && !shelf && placed.length > 0 && !sheet && <p className="mt-4 text-[12px] text-muted-foreground">{t('plan.tapHint')}</p>}
        </>
      )}

      {carry && (
        <div className="pointer-events-none fixed z-[100] flex -translate-x-1/2 -translate-y-1/2 items-center gap-1.5 rounded-full bg-primary px-3 py-2 text-[12px] font-semibold text-primary-foreground shadow-xl"
          style={{ left: carry.x, top: carry.y }} data-testid="plan-carry">
          {carry.place ? <><PlaceIcon place={carry.place} size={16} />{t(`place.${carry.place}` as MessageKey)}</>
            : <><EntityIcon name={carry.box!.icon} size={14} />{(carry.count ?? 1) > 1 ? t('plan.manyBoxes', { count: carry.count! }) : carry.box!.name || boxCode(codes, carry.box!.id)?.code}</>}
        </div>
      )}
      {frame && (
        <div className="pointer-events-none fixed z-[90] rounded border border-primary bg-primary/10" data-testid="plan-frame"
          style={{ left: Math.min(frame.x0, frame.x1), top: Math.min(frame.y0, frame.y1), width: Math.abs(frame.x1 - frame.x0), height: Math.abs(frame.y1 - frame.y0) }} />
      )}

      {roomOpen && (
        <Sheet title={room.name} testId="plan-room" onClose={() => setRoomOpen(false)}>
          <input key={room.name} className={inputClass} defaultValue={room.name} maxLength={80} aria-label={t('plan.roomRename')} data-testid="room-rename"
            onBlur={(event) => void rename(room, event.target.value)}
            onKeyDown={(event) => { if (event.key === 'Enter') event.currentTarget.blur() }} />
          <div className="mt-3 grid grid-cols-2 gap-3" data-testid="room-size">
            {([['w', 'plan.cellsWide'], ['h', 'plan.cellsDeep']] as const).map(([side, label]) => (
              <div key={side}>
                <p className="mb-1 text-[11px] text-muted-foreground">{t(label)}</p>
                <div className="flex items-center gap-2">
                  <button type="button" aria-label={`${t(label)} −`} disabled={size[side] <= 1} onClick={() => void resizeRoom(side, -1)}
                    className="flex size-11 items-center justify-center rounded-full border border-white/[.12] disabled:opacity-40"><Minus size={16} /></button>
                  <span className="w-8 text-center text-lg font-semibold tabular-nums" data-testid={`room-${side}`}>{size[side]}</span>
                  <button type="button" aria-label={`${t(label)} +`} disabled={size[side] >= MAX_ROOM} onClick={() => void resizeRoom(side, 1)}
                    className="flex size-11 items-center justify-center rounded-full border border-white/[.12] disabled:opacity-40"><Plus size={16} /></button>
                </div>
              </div>
            ))}
          </div>
          <button type="button" data-testid="room-delete" onClick={() => { setRoomOpen(false); setAskRoom(true) }}
            className="mt-3 flex h-11 items-center gap-1.5 rounded-full border border-destructive/50 px-4 text-[11px] font-semibold text-destructive"><Trash2 size={14} />{t('plan.deleteRoom')}</button>
          <FormError>{error}</FormError>
        </Sheet>
      )}

      {sheetBlock && (
        <Sheet title={sheetBlock.name} testId={sheetBlock.kind === 'furniture' ? 'shelf-sheet' : 'block-sheet'} onClose={() => setSheet(null)}>
          {editing && (
            <>
              <input key={sheetBlock.id + sheetBlock.name} className={inputClass} defaultValue={sheetBlock.name} maxLength={40} aria-label={t('plan.rename')} data-testid="plan-rename"
                onBlur={(event) => void rename(sheetBlock, event.target.value)}
                onKeyDown={(event) => { if (event.key === 'Enter') event.currentTarget.blur() }} />
              <FormError>{error}</FormError>
            </>
          )}
          {sheetBlock.kind === 'furniture'
            ? <div className="mt-4"><Plan embedded id={sheetBlock.id} startEditing={editing} onSelect={() => undefined} /></div>
            : (
              <div className="mt-4" data-testid="plan-selected">
                {sheetBlock.kind === 'stack' && sheetBoxes.length > 1 && <p className="mb-2 text-[11px] text-muted-foreground">{t('stack.order')}</p>}
                {sheetBoxes.length === 0 && <p className="text-[12px] text-muted-foreground">{t('plan.noBoxes')}</p>}
                {sheetBoxes.map((box) => (
                  <Link key={box.id} to="/boxes/$id" params={{ id: box.id }} data-testid="plan-box"
                    className="flex min-h-12 items-center gap-3 border-t border-white/[.06] py-1 text-[13px] first:border-t-0">
                    <Package size={15} className="shrink-0 text-primary" />
                    <span className="min-w-0 flex-1 truncate font-semibold">{box.name || boxCode(codes, box.id)?.code}</span>
                    {box.location_id !== sheetBlock.id && <span className="shrink-0 text-[11px] text-muted-foreground">{locations.find((row) => row.id === box.location_id)?.name}</span>}
                    <ChevronRight size={14} className="shrink-0 text-muted-foreground" />
                  </Link>
                ))}
              </div>
            )}
          {editing && (
            <div className="sticky bottom-0 z-10 -mx-5 mt-4 flex flex-wrap items-center gap-2 border-t border-white/[.07] bg-card px-5 py-3">
              {otherRooms.length > 0 && (
                <label className="flex items-center gap-2 text-[12px] text-muted-foreground">
                  {t('plan.moveTo')}
                  <select className={`${inputClass} min-w-0 flex-1`} value="" data-testid="plan-move"
                    onChange={(event) => { if (event.target.value) { setSheet(null); void moveTo(sheetBlock, event.target.value) } }}>
                    <option value="">—</option>
                    {otherRooms.map((row) => <option key={row.id} value={row.id}>{row.name}</option>)}
                  </select>
                </label>
              )}
              <button type="button" data-testid="plan-remove" onClick={() => { setSheet(null); void store(sheetBlock, null) }}
                className="flex h-11 items-center gap-1.5 rounded-full border border-white/[.12] px-4 text-[11px] font-semibold text-muted-foreground"><X size={14} />{t('plan.remove')}</button>
              <button type="button" data-testid="plan-delete" onClick={() => { setSheet(null); setAsk([sheetBlock.id]) }}
                className="flex h-11 items-center gap-1.5 rounded-full border border-destructive/50 px-4 text-[11px] font-semibold text-destructive"><Trash2 size={14} />{t('locations.delete')}</button>
            </div>
          )}
        </Sheet>
      )}

      {ask && ask.length > 0 && (
        <Confirm title={ask.length > 1 ? t('plan.deleteMany', { count: ask.length }) : t('locations.deleteTitle', { name: children.find((row) => row.id === ask[0])?.name ?? '' })}
          note={deleteNote(t, doomed.reduce((sum, item) => sum + item.places, 0), doomed.reduce((sum, item) => sum + item.boxes.length, 0), room.name) || undefined}
          action={t('locations.delete')} onConfirm={() => void destroy(ask)} onCancel={() => setAsk(null)} />
      )}
      {askRoom && (
        <Confirm title={t('locations.deleteTitle', { name: room.name })} note={deleteNote(t, removal(id, stored, boxes).places, removal(id, stored, boxes).boxes.length, locations.find((row) => row.id === room.parent_id)?.name) || undefined}
          action={t('locations.delete')} onConfirm={() => void destroyRoom()} onCancel={() => setAskRoom(false)} />
      )}
    </section>
  )
}
