import type { PointerEvent as ReactPointerEvent } from 'react'
import { Link } from '@tanstack/react-router'
import { Minus, Plus } from 'lucide-react'
import { useT } from '@/lib/i18n'
import { EntityIcon } from '@/lib/icons'
import { boxCode } from '@/lib/paths'
import { PLAN_SIZE, blockOf, shelfCells, type Block } from '@/lib/plan'
import type { BoxRow, CodeRow, LocationRow } from '@/replica/types'

const percent = (cells: number) => `${(cells * 100) / PLAN_SIZE}%`

export const shelfFrame = 'relative overflow-hidden rounded-xl border-[5px] border-[#30343b] bg-[#0d0e10]'

// F19-15: a shelf from the front is a grid. A column is as wide as its share
// of the shelf, a row is as high as its fullest compartment.
export function frontGrid(blocks: Block[]) {
  const edges = [...new Set(blocks.flatMap((block) => [block.y, block.y + block.h]))].sort((a, b) => a - b)
  return {
    frame: { display: 'grid', gridTemplateColumns: `repeat(${PLAN_SIZE}, minmax(0, 1fr))`, gridTemplateRows: `repeat(${Math.max(edges.length - 1, 1)}, minmax(64px, auto))` },
    cell: (block: Block) => ({
      gridColumn: `${block.x + 1} / span ${block.w}`,
      gridRow: `${edges.indexOf(block.y) + 1} / ${edges.indexOf(block.y + block.h) + 1}`,
    }),
  }
}

const chip = 'pointer-events-auto flex min-h-11 min-w-0 items-center gap-1 rounded-md px-1 py-1 text-[10px] font-semibold leading-tight'

// What a compartment shows: its name and its boxes (F19-15). A plan shows all
// of them, the picker three and then "+n". With `onGrab` they can be picked up
// (F19-21); with `link` each one opens its box.
export function CompartmentContent({ name, boxes, codes, active, all = false, link = false, narrow = false, onGrab, grabbed, picked }: {
  name: string; boxes: BoxRow[]; codes: CodeRow[]; active: boolean; all?: boolean; link?: boolean; narrow?: boolean
  onGrab?: (event: ReactPointerEvent<HTMLElement>, box: BoxRow) => void; grabbed?: string; picked?: string[]
}) {
  const shown = all ? boxes : boxes.slice(0, 3)
  const inside = (box: BoxRow) => (
    <>
      {!narrow && <EntityIcon name={box.icon} size={11} className={`shrink-0 ${active ? '' : 'text-primary'}`} />}
      <span className="line-clamp-2 min-w-0 break-words hyphens-auto" data-testid="shelf-box-name">{box.name || boxCode(codes, box.id)?.code}</span>
    </>
  )
  const look = (box: BoxRow) => `${chip} ${active ? 'bg-black/15' : 'bg-white/[.07] text-foreground'} ${
    grabbed === box.id ? 'opacity-30' : ''} ${picked?.includes(box.id) ? 'ring-2 ring-primary' : ''}`
  return (
    <>
      <span className={`pointer-events-none block truncate text-[9px] font-semibold uppercase tracking-[.08em] ${active ? '' : 'text-muted-foreground'}`}>{name}</span>
      <span className="pointer-events-none mt-1 flex flex-col gap-1">
        {shown.map((box) => link
          ? <Link key={box.id} to="/boxes/$id" params={{ id: box.id }} data-testid="shelf-box" className={look(box)}>{inside(box)}</Link>
          : <span key={box.id} data-testid="shelf-box" data-box={box.id} aria-selected={picked?.includes(box.id) || undefined}
              onPointerDown={onGrab && ((event) => onGrab(event, box))} className={`${look(box)} ${onGrab ? 'cursor-grab touch-none' : ''}`}>{inside(box)}</span>)}
        {boxes.length > shown.length && <span className={`text-[10px] font-semibold ${active ? '' : 'text-primary'}`}>+{boxes.length - shown.length}</span>}
      </span>
    </>
  )
}

export function compartmentClass(active: boolean, filled: boolean): string {
  return `flex min-w-0 select-none flex-col overflow-hidden border-2 border-[#30343b] p-1 text-left ${
    active ? 'bg-primary text-primary-foreground' : filled ? 'bg-[#1b1e23]' : 'bg-[#131519] opacity-70'}`
}

// F19-14: the shelf from the front, to pick a compartment.
export function ShelfFront({
  shelf, locations, boxes, codes, selected, onSelect,
}: { shelf: LocationRow; locations: LocationRow[]; boxes: BoxRow[]; codes: CodeRow[]; selected: string | null; onSelect: (id: string) => void }) {
  const cells = locations.filter((row) => !row.deleted_at && row.parent_id === shelf.id && blockOf(row))
  const grid = frontGrid(cells.map((row) => blockOf(row)!))
  return (
    <div className={`${shelfFrame} w-full`} style={grid.frame} data-testid="shelf-front">
      {cells.map((row) => {
        const block = blockOf(row)!
        const inside = boxes.filter((box) => box.location_id === row.id)
        return (
          <button key={row.id} type="button" data-testid="shelf-cell" aria-pressed={selected === row.id} onClick={() => onSelect(row.id)}
            className={compartmentClass(selected === row.id, inside.length > 0)}
            style={grid.cell(block)}>
            <CompartmentContent name={row.name} boxes={inside} codes={codes} active={selected === row.id} narrow={block.w < 4} />
          </button>
        )
      })}
    </div>
  )
}

// F19-12: how many compartments side by side and on top of each other, with a preview.
export function ShelfSize({ cols, rows, onChange, min = 0, note }: { cols: number; rows: number; onChange: (cols: number, rows: number) => void; min?: 0 | 1; note?: string }) {
  const t = useT()
  const set = (nextCols: number, nextRows: number) => {
    const clamp = (value: number) => Math.min(PLAN_SIZE, Math.max(min, value))
    let [c, r] = [clamp(nextCols), clamp(nextRows)]
    if (c === 0 || r === 0) [c, r] = cols === 0 && rows === 0 ? [Math.max(c, 1), Math.max(r, 1)] : [0, 0]
    onChange(c, r)
  }
  const stepper = (label: string, value: number, change: (value: number) => void, id: string) => (
    <div className="flex items-center justify-between gap-3">
      <span className="text-[12px]">{label}</span>
      <div className="flex items-center gap-2">
        <button type="button" aria-label={`${label} −`} onClick={() => change(value - 1)} className="flex size-11 items-center justify-center rounded-full border border-white/[.12]"><Minus size={16} /></button>
        <span className="w-6 text-center text-[15px] font-bold" data-testid={id}>{value}</span>
        <button type="button" aria-label={`${label} +`} onClick={() => change(value + 1)} className="flex size-11 items-center justify-center rounded-full border border-white/[.12]"><Plus size={16} /></button>
      </div>
    </div>
  )
  return (
    <div className="flex items-center gap-4" data-testid="shelf-size">
      <div className="min-w-0 flex-1 space-y-2">
        {stepper(t('shelf.cols'), cols, (value) => set(value, rows), 'shelf-cols')}
        {stepper(t('shelf.rows'), rows, (value) => set(cols, value), 'shelf-rows')}
        <p className="text-[11px] text-muted-foreground">{note ?? (cols > 0 ? t('shelf.count', { count: cols * rows }) : t('shelf.none'))}</p>
      </div>
      <div className={`${shelfFrame} aspect-square w-24 shrink-0 rounded-lg border-[3px]`} data-testid="shelf-preview" aria-hidden>
        {shelfCells(cols, rows).map((cell, index) => (
          <span key={index} className="absolute border border-[#30343b] bg-[#1b1e23]"
            style={{ left: percent(cell.x), top: percent(cell.y), width: percent(cell.w), height: percent(cell.h) }} />
        ))}
      </div>
    </div>
  )
}
