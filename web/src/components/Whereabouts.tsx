import { Link, useNavigate } from '@tanstack/react-router'
import { useT } from '@/lib/i18n'
import { PLAN_SIZE, blockOf } from '@/lib/plan'
import type { BoxRow, CodeRow, LocationRow } from '@/replica/types'
import { ShelfFront } from '@/components/Shelf'

const percent = (cells: number) => `${(cells * 100) / PLAN_SIZE}%`

// F19-18: where a box is, in one view: the room from above with its shelf marked, the shelf from the front with its compartment marked.
export function Whereabouts({ locationId, locations, boxes, codes }: { locationId: string | null; locations: LocationRow[]; boxes: BoxRow[]; codes: CodeRow[] }) {
  const t = useT()
  const navigate = useNavigate()
  const live = (id: string | null) => locations.find((row) => row.id === id && !row.deleted_at)
  const here = live(locationId)
  if (!here) return null
  const parent = live(here.parent_id)
  const shelf = here.kind === 'furniture' ? here : parent?.kind === 'furniture' && blockOf(here) ? parent : undefined
  const marked = shelf ?? here
  const room = blockOf(marked) ? live(marked.parent_id) : undefined
  const front = shelf && locations.some((row) => !row.deleted_at && row.parent_id === shelf.id && blockOf(row)) ? shelf : undefined
  if (!room && !front) return null
  return (
    <div className="mt-6 grid grid-cols-2 gap-3" data-testid="whereabouts">
      {room && (
        <div className="min-w-0" data-testid="where-room">
          <p className="eyebrow mb-2 truncate">{t('plan.above')} · {room.name}</p>
          <Link to="/plan/$id" params={{ id: room.id }} search={{ at: marked.id }} aria-label={`${t('plan.show')}: ${room.name}`}
            className="relative block aspect-square w-full overflow-hidden rounded-xl border border-white/[.12] bg-[#0d0e10]">
            {locations.filter((row) => !row.deleted_at && row.parent_id === room.id && blockOf(row)).map((row) => {
              const block = blockOf(row)!
              const active = row.id === marked.id
              return (
                <span key={row.id} data-testid="where-block" aria-current={active || undefined}
                  className={`absolute overflow-hidden rounded-md border p-1 text-[9px] font-semibold leading-tight ${active ? 'border-primary bg-primary text-primary-foreground' : 'border-white/[.12] bg-[#1b1e23] text-muted-foreground'}`}
                  style={{ left: percent(block.x), top: percent(block.y), width: percent(block.w), height: percent(block.h) }}>
                  {row.name}
                </span>
              )
            })}
          </Link>
        </div>
      )}
      {front && (
        <div className="min-w-0" data-testid="where-shelf">
          <p className="eyebrow mb-2 truncate">{t('plan.front')} · {front.name}</p>
          <ShelfFront shelf={front} locations={locations} boxes={boxes} codes={codes} selected={here.id === front.id ? null : here.id}
            onSelect={(cell) => void navigate({ to: '/plan/$id', params: { id: front.id }, search: { at: cell } })} />
        </div>
      )}
    </div>
  )
}
