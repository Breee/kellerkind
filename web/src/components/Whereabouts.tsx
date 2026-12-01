import { useT } from '@/lib/i18n'
import { blockOf, gridOf, hasPlan, pile, type Grid } from '@/lib/plan'
import type { BoxRow, LocationRow } from '@/replica/types'

const percent = (cells: number, of: number) => `${(cells * 100) / of}%`

function Minimap({ rows, marked, shelf, testId, caption, grid }: { rows: LocationRow[]; marked: string; shelf: boolean; testId: string; caption: string; grid: Grid }) {
  return (
    <figure className="w-24 min-w-0" data-testid={testId}>
      <div data-grid={`${grid.w},${grid.h}`} style={{ aspectRatio: `${grid.w} / ${grid.h}` }} className={`relative overflow-hidden bg-[#0d0e10] ${shelf ? 'rounded-lg border-[3px] border-[#30343b]' : 'rounded-lg border border-white/[.12]'}`}>
        {rows.map((row) => {
          const block = blockOf(row)!
          return (
            <span key={row.id} data-testid="where-block" aria-current={row.id === marked || undefined}
              className={`absolute ${shelf ? 'border border-[#0d0e10]' : 'rounded-[3px] border border-[#0d0e10]'} ${row.id === marked ? 'bg-primary' : 'bg-[#2a2e35]'}`}
              style={{ left: percent(block.x, grid.w), top: percent(block.y, grid.h), width: percent(block.w, grid.w), height: percent(block.h, grid.h) }} />
          )
        })}
      </div>
      <figcaption className="mt-1.5 text-[11px] leading-snug text-muted-foreground">{caption}</figcaption>
    </figure>
  )
}

// F19-19: the pile from the side, top first; a box that is new to the stack goes on top.
function Pile({ stack, boxes, boxId }: { stack: LocationRow; boxes: BoxRow[]; boxId?: string }) {
  const t = useT()
  const stored = pile(stack.id, boxes).map((box) => box.id)
  const ids = boxId && stored.includes(boxId) ? stored : [boxId ?? '', ...stored]
  const nth = ids.indexOf(boxId ?? '') + 1
  return (
    <figure className="w-24 min-w-0" data-testid="where-stack">
      <div className="flex aspect-square flex-col justify-end gap-[3px] overflow-hidden rounded-lg border border-white/[.12] bg-[#0d0e10] p-2">
        {ids.map((id, index) => (
          <span key={id || 'new'} data-testid="where-slab" aria-current={index === nth - 1 || undefined}
            className={`max-h-4 min-h-0 flex-1 rounded-[3px] ${index === nth - 1 ? 'bg-primary' : 'bg-[#2a2e35]'}`} />
        ))}
      </div>
      <figcaption className="mt-1.5 text-[11px] leading-snug text-muted-foreground">
        {nth === 1 ? t('stack.top', { name: stack.name }) : t('stack.nth', { name: stack.name, n: nth })}
      </figcaption>
    </figure>
  )
}

// F19-18: two minimaps on the box page: the room from above with the shelf marked, the shelf from the front with the compartment marked.
export function Whereabouts({ locationId, locations, boxes = [], boxId }: { locationId: string | null; locations: LocationRow[]; boxes?: BoxRow[]; boxId?: string }) {
  const t = useT()
  const live = (id: string | null) => locations.find((row) => row.id === id && !row.deleted_at)
  const blocksIn = (id: string) => locations.filter((row) => !row.deleted_at && row.parent_id === id && blockOf(row))
  const here = live(locationId)
  if (!here) return null
  const parent = live(here.parent_id)
  const shelf = parent?.kind === 'furniture' && blockOf(here) ? parent : undefined
  const marked = shelf ?? here
  const above = blockOf(marked) ? live(marked.parent_id) : undefined
  const room = above && hasPlan(above) ? above : undefined
  const stack = here.kind === 'stack' ? here : undefined
  if (!room && !shelf && !stack) return null
  return (
    <div className="mt-4 flex gap-4" data-testid="whereabouts">
      {room && <Minimap testId="where-room" rows={blocksIn(room.id)} marked={marked.id} shelf={false} grid={gridOf(room)} caption={`${room.name} · ${marked.name}`} />}
      {stack && <Pile stack={stack} boxes={boxes} boxId={boxId} />}
      {shelf && <Minimap testId="where-shelf" rows={blocksIn(shelf.id)} marked={here.id} shelf grid={gridOf(shelf)} caption={`${t('plan.front')} · ${here.name}`} />}
    </div>
  )
}
