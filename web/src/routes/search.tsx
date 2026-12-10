import { useMemo, useState } from 'react'
import { Link, createFileRoute } from '@tanstack/react-router'
import { ChevronRight, Package, Search, X } from 'lucide-react'
import { EntityIcon } from '@/lib/icons'
import { useT } from '@/lib/i18n'
import { boxCode, locationPath } from '@/lib/paths'
import { recentBoxIds, searchReplica, type SearchResult } from '@/lib/search'
import { useReplicaList } from '@/replica/hooks'
import type { BoxRow, CodeRow, ItemRow, LocationRow } from '@/replica/types'
import { Card } from '@/components/ui/card'
import { Empty } from '@/components/Empty'
import { BoxForm } from '@/components/BoxForm'
import { Sheet } from '@/components/Sheet'
import { KindIcon } from '@/components/PlaceKind'

export const Route = createFileRoute('/search')({
  component: SearchScreen,
  validateSearch: (search: Record<string, unknown>): { q?: string } => (typeof search.q === 'string' && search.q ? { q: search.q } : {}),
})

function SearchScreen() {
  const t = useT()
  const items = useReplicaList<ItemRow>('item')
  const boxes = useReplicaList<BoxRow>('box', false)
  const codes = useReplicaList<CodeRow>('code', false)
  const locations = useReplicaList<LocationRow>('location', false)
  const [query, setQuery] = useState(Route.useSearch().q ?? '')
  const [creating, setCreating] = useState(false)

  const results = useMemo(
    () => searchReplica(query, items, boxes, codes, locations),
    [query, items, boxes, codes, locations],
  )
  const emptyQuery = query.trim().length === 0
  const recents = emptyQuery
    ? recentBoxIds().map((id) => boxes.find((box) => box.id === id && !box.deleted_at)).filter((box): box is BoxRow => Boolean(box))
    : []
  const total = results.items.length + results.boxes.length

  const where = (result: SearchResult) =>
    result.kind === 'item' ? [result.boxName, result.location].filter(Boolean).join(' → ') : result.location
  const place = (result: SearchResult) => {
    const box = boxes.find((entry) => entry.id === (result.kind === 'item' ? result.boxId : result.id))
    return locations.find((entry) => entry.id === box?.location_id && !entry.deleted_at)
  }
  const row = (result: SearchResult) => (
    <Link key={`${result.kind}-${result.id}`} to="/boxes/$id" params={{ id: result.kind === 'item' ? result.boxId : result.id }}
      className="flex w-full items-center gap-3 px-4 py-4 text-left" data-testid="search-result">
      <span className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-white/[.05] text-primary">
        {result.kind === 'item' ? <Package size={16} /> : <EntityIcon name={boxes.find((box) => box.id === result.id)?.icon} size={16} />}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[13px] font-semibold">
          <span className="min-w-0 truncate">{result.name}</span>{result.kind === 'box' && result.code && result.code !== result.name ? <span className="code ml-2 shrink-0 text-[10px] text-muted-foreground">{result.code}</span> : null}
          {result.approximate && <span className="pill ml-2 shrink-0 bg-white/[.07] text-[10px] text-muted-foreground" data-testid="search-approximate">{t('search.approximate')}</span>}
        </span>
        {where(result) && (
          <span className="mt-1 flex items-center gap-1.5 text-[11px] text-muted-foreground">
            {place(result) && <KindIcon row={place(result)!} size={12} />}
            <span className="min-w-0 truncate" data-testid="search-where">{where(result)}</span>
          </span>
        )}
      </span>
      <ChevronRight size={15} className="shrink-0 text-muted-foreground" />
    </Link>
  )

  return (
    <section className="px-5 pb-28 pt-6">
      <p className="eyebrow mb-2">{t('route.search.eyebrow')}</p>
      <h1 className="display-title">{t('route.search.title')}<span className="text-primary">.</span></h1>

      <label className="mt-5 flex h-14 items-center gap-3 rounded-2xl border border-white/[.1] bg-card px-4">
        <Search size={18} className="text-primary" />
        <input autoFocus className="h-full w-full bg-transparent text-sm outline-none" value={query}
          onChange={(event) => setQuery(event.target.value)} placeholder={t('search.placeholder')}
          aria-label={t('search.placeholder')} data-testid="search-input" data-tour="search-input" />
        {query && <button aria-label={t('sections.cancel')} onClick={() => setQuery('')} className="flex size-11 shrink-0 items-center justify-center rounded-full text-muted-foreground"><X size={18} /></button>}
      </label>

      <p className="mb-3 mt-7 text-[10px] font-bold uppercase tracking-[.18em] text-muted-foreground">
        {emptyQuery ? t('search.recents') : t('search.results', { count: total })}
      </p>

      {emptyQuery && recents.length === 0 && (
        <Empty icon="search" text={t('search.prompt')} />
      )}

      {!emptyQuery && total === 0 && (
        <>
          <Empty icon="search" text={t('search.empty')} />
          {/* F15-06: create a box named after the query, so a missing item can be filed at once */}
          <button type="button" className="cta mt-2" data-testid="search-create" onClick={() => setCreating(true)}>
            {t('search.createNew', { name: query.trim() })}
          </button>
        </>
      )}
      {creating && (
        <Sheet title={t('boxes.new')} onClose={() => setCreating(false)}>
          <BoxForm initialName={query.trim()} onDone={() => setCreating(false)} />
        </Sheet>
      )}

      {results.items.length > 0 && (
        <section className="mb-5" data-testid="search-items">
          <h2 className="mb-2 text-[11px] font-bold uppercase tracking-[.16em] text-muted-foreground">{t('search.items')}</h2>
          <Card className="divide-y divide-white/[.06] overflow-hidden">{results.items.map(row)}</Card>
        </section>
      )}
      {results.boxes.length > 0 && (
        <section data-testid="search-boxes">
          <h2 className="mb-2 text-[11px] font-bold uppercase tracking-[.16em] text-muted-foreground">{t('search.boxes')}</h2>
          <Card className="divide-y divide-white/[.06] overflow-hidden">{results.boxes.map(row)}</Card>
        </section>
      )}
      {emptyQuery && recents.length > 0 && (
        <Card className="divide-y divide-white/[.06] overflow-hidden" data-testid="search-recents">
          {recents.map((box) => {
            const code = boxCode(codes, box.id)?.code ?? null
            return row({ kind: 'box', approximate: false, id: box.id, name: box.name || code || '', code, location: locationPath(box.location_id, locations).join(' / ') })
          })}
        </Card>
      )}
    </section>
  )
}
