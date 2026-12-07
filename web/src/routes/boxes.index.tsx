import { useMemo, useState } from 'react'
import { Link, createFileRoute } from '@tanstack/react-router'
import { ChevronRight, Grid2X2, Plus, Search, X } from 'lucide-react'
import { useT } from '@/lib/i18n'
import { useReplicaList } from '@/replica/hooks'
import { expiryLevel } from '@/lib/expiry'
import type { BoxRow, CodeRow, ItemRow, SectionRow } from '@/replica/types'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { BoxForm } from '@/components/BoxForm'
import { Sheet } from '@/components/Sheet'
import { EntityIcon } from '@/lib/icons'
import { boxCode } from '@/lib/paths'
import { usePhotoUrl } from '@/lib/photos'
import { Empty } from '@/components/Empty'

export const Route = createFileRoute('/boxes/')({
  component: BoxesScreen,
})

function BoxesScreen() {
  const t = useT()
  const boxes = useReplicaList<BoxRow>('box')
  const items = useReplicaList<ItemRow>('item')
  const sections = useReplicaList<SectionRow>('section', false)
  const codes = useReplicaList<CodeRow>('code', false)
  const [section, setSection] = useState('all')
  const [query, setQuery] = useState('')
  const [creating, setCreating] = useState(false)

  const shown = useMemo(() => boxes.filter((box) => {
    if (section === 'unknown') return !box.location_id
    if (section !== 'all' && box.section_id !== section) return false
    return true
  }).filter((box) => {
    if (!query) return true
    const code = boxCode(codes, box.id)?.code ?? ''
    return `${box.name} ${code}`.toLowerCase().includes(query.toLowerCase())
  }), [boxes, codes, section, query])

  return (
    <section className="page-wide px-5 pb-28 pt-6">
      <p className="eyebrow mb-2">{t('route.boxes.eyebrow')}</p>
      <h1 className="display-title">{t('boxes.title')}<span className="text-primary">.</span></h1>

      <label className="mt-5 flex h-12 md:max-w-md items-center gap-3 rounded-2xl border border-white/[.1] bg-card px-4">
        <Search size={17} className="text-primary" />
        <input className="h-full w-full bg-transparent text-[13px] outline-none" value={query}
          onChange={(event) => setQuery(event.target.value)} placeholder={t('boxes.search')} aria-label={t('boxes.search')} />
        {query && <button aria-label={t('sections.cancel')} onClick={() => setQuery('')} className="flex size-11 shrink-0 items-center justify-center rounded-full text-muted-foreground"><X size={15} /></button>}
      </label>

      <div className="mt-4 flex flex-wrap gap-2" data-testid="section-chips">
        {['all', 'unknown', ...sections.filter((row) => !row.archived_at).map((row) => row.id)].map((key) => (
          <button key={key} onClick={() => setSection(key)}
            className={`flex min-h-11 items-center justify-center whitespace-nowrap rounded-full px-3.5 py-2 text-[11px] font-semibold ${section === key ? 'bg-primary text-primary-foreground' : 'border border-white/[.09] bg-card text-muted-foreground'}`}>
            {key === 'all' ? t('boxes.all') : key === 'unknown' ? t('boxes.unknownLocation') : sections.find((row) => row.id === key)?.name}
          </button>
        ))}
      </div>

      <Button className="cta mt-4 md:max-w-xs" data-tour="box-new" onClick={() => setCreating(true)}><Plus size={17} />{t('boxes.new')}</Button>
      {creating && <Sheet title={t('boxes.new')} onClose={() => setCreating(false)}><BoxForm onDone={() => setCreating(false)} /></Sheet>}

      <div className="mt-5 grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5" data-testid="box-grid">
        {shown.length === 0 && <Empty icon="openBox" text={t('boxes.empty')} className="col-span-full" />}
        {shown.map((box) => {
          const code = boxCode(codes, box.id)
          const boxItems = items.filter((item) => item.box_id === box.id && !item.deleted_at)
          const count = boxItems.length
          const level = boxItems.some((item) => expiryLevel(item.expiry) === 'expired')
            ? 'expired'
            : boxItems.some((item) => expiryLevel(item.expiry) === 'warning') ? 'warning' : 'none'
          const sect = sections.find((row) => row.id === box.section_id)
          return (
            <Link key={box.id} to="/boxes/$id" params={{ id: box.id }} className="group overflow-hidden rounded-[20px] border border-white/[.07] bg-card transition hover:border-white/[.15]">
              <BoxCover photoId={box.photo_id} icon={box.icon} />
              <div className="p-3.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h3 className="line-clamp-2 break-words hyphens-auto text-[14px] font-semibold" data-testid="box-name">{box.name || code?.code}</h3>
                    <p className="mt-1.5 text-[11px] text-muted-foreground">
                      {t('boxes.itemsCount', { count })}
                      {level !== 'none' && (
                        <span data-testid={`box-expiry-dot-${box.id}`} aria-label={level === 'expired' ? t('expiry.expired') : t('expiry.soon')}
                          className={`ml-2 inline-block size-2 rounded-full ${level === 'expired' ? 'bg-destructive' : 'bg-warning'}`} />
                      )}
                    </p>
                  </div>
                  <ChevronRight size={15} className="mt-0.5 text-muted-foreground" />
                </div>
                {sect && <Badge className="mt-2" variant={sect.archived_at ? 'mute' : 'primary'}>{sect.name}</Badge>}
              </div>
            </Link>
          )
        })}
      </div>
    </section>
  )
}

function BoxCover({ photoId, icon }: { photoId?: string | null; icon?: string }) {
  const url = usePhotoUrl(photoId)
  if (url) return <img src={url} alt="" data-testid="box-cover" className="h-[132px] w-full object-cover" />
  return (
    <div className="flex h-[132px] items-center justify-center bg-[#1d2025] text-primary">
      <EntityIcon name={icon} fallback={Grid2X2} size={48} strokeWidth={1.2} />
    </div>
  )
}
