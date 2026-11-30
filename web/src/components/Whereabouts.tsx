import { useT } from '@/lib/i18n'
import { PLAN_SIZE, blockOf } from '@/lib/plan'
import type { LocationRow } from '@/replica/types'

const percent = (cells: number) => `${(cells * 100) / PLAN_SIZE}%`

function Minimap({ rows, marked, shelf, testId, caption }: { rows: LocationRow[]; marked: string; shelf: boolean; testId: string; caption: string }) {
  return (
    <figure className="w-24 min-w-0" data-testid={testId}>
      <div className={`relative aspect-square overflow-hidden bg-[#0d0e10] ${shelf ? 'rounded-lg border-[3px] border-[#30343b]' : 'rounded-lg border border-white/[.12]'}`}>
        {rows.map((row) => {
          const block = blockOf(row)!
          return (
            <span key={row.id} data-testid="where-block" aria-current={row.id === marked || undefined}
              className={`absolute ${shelf ? 'border border-[#0d0e10]' : 'rounded-[3px] border border-[#0d0e10]'} ${row.id === marked ? 'bg-primary' : 'bg-[#2a2e35]'}`}
              style={{ left: percent(block.x), top: percent(block.y), width: percent(block.w), height: percent(block.h) }} />
          )
        })}
      </div>
      <figcaption className="mt-1.5 text-[11px] leading-snug text-muted-foreground">{caption}</figcaption>
    </figure>
  )
}

// F19-18: two minimaps on the box page: the room from above with the shelf marked, the shelf from the front with the compartment marked.
export function Whereabouts({ locationId, locations }: { locationId: string | null; locations: LocationRow[] }) {
  const t = useT()
  const live = (id: string | null) => locations.find((row) => row.id === id && !row.deleted_at)
  const blocksIn = (id: string) => locations.filter((row) => !row.deleted_at && row.parent_id === id && blockOf(row))
  const here = live(locationId)
  if (!here) return null
  const parent = live(here.parent_id)
  const shelf = parent?.kind === 'furniture' && blockOf(here) ? parent : undefined
  const marked = shelf ?? here
  const room = blockOf(marked) ? live(marked.parent_id) : undefined
  if (!room && !shelf) return null
  return (
    <div className="mt-4 flex gap-4" data-testid="whereabouts">
      {room && <Minimap testId="where-room" rows={blocksIn(room.id)} marked={marked.id} shelf={false} caption={`${room.name} · ${marked.name}`} />}
      {shelf && <Minimap testId="where-shelf" rows={blocksIn(shelf.id)} marked={here.id} shelf caption={`${t('plan.front')} · ${here.name}`} />}
    </div>
  )
}
