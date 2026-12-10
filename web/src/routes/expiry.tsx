import { Link, createFileRoute } from '@tanstack/react-router'
import { ArrowLeft } from 'lucide-react'
import { formatExpiry, groupExpiry, type ExpiryEntry } from '@/lib/expiry'
import { useLocale, useT } from '@/lib/i18n'
import { locationPath } from '@/lib/paths'
import { useReplicaList } from '@/replica/hooks'
import type { BoxRow, ItemRow, LocationRow } from '@/replica/types'
import { Card } from '@/components/ui/card'
import { Empty } from '@/components/Empty'

export const Route = createFileRoute('/expiry')({
  component: ExpiryScreen,
})

function ExpiryScreen() {
  const t = useT()
  const locale = useLocale()
  const items = useReplicaList<ItemRow>('item')
  const boxes = useReplicaList<BoxRow>('box', false)
  const locations = useReplicaList<LocationRow>('location', false)
  const groups = groupExpiry(items)

  const row = (entry: ExpiryEntry) => {
    const box = boxes.find((item) => item.id === entry.item.box_id)
    const path = locationPath(box?.location_id ?? null, locations)
    const label = entry.days === 0
      ? t('expiry.today')
      : entry.days < 0
        ? t('expiry.daysAgo', { days: -entry.days })
        : t('expiry.daysLeft', { days: entry.days })
    return (
      <Link key={entry.item.id} to="/boxes/$id" params={{ id: entry.item.box_id }}
        className="flex items-center gap-3 px-4 py-4" data-testid="expiry-row">
        <span className={`size-2 shrink-0 rounded-full ${entry.level === 'expired' ? 'bg-destructive' : 'bg-warning'}`} />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[12px] font-semibold">{entry.item.name}</span>
          <span className="mt-1 block truncate text-[10px] text-muted-foreground">
            {box?.name ?? ''}{path.length > 0 ? ` · ${path.join(' / ')}` : ''}
          </span>
        </span>
        <span className={`shrink-0 text-[10px] font-medium ${entry.level === 'expired' ? 'text-destructive' : 'text-warning'}`}>
          {formatExpiry(entry.item.expiry!, locale)} · {label}
        </span>
      </Link>
    )
  }

  const group = (title: string, entries: ExpiryEntry[]) => (
    <section className="mb-6" data-testid={`expiry-group-${title}`}>
      <h2 className="mb-3 text-[11px] font-bold uppercase tracking-[.16em] text-muted-foreground">
        {title} <span className="text-muted-foreground/60">{entries.length}</span>
      </h2>
      {entries.length > 0 ? (
        <Card className="divide-y divide-white/[.06] overflow-hidden">{entries.map(row)}</Card>
      ) : null}
    </section>
  )

  return (
    <section className="px-5 pb-28 pt-6">
      <Link to="/more" className="mb-5 flex min-h-11 items-center gap-2 text-xs text-muted-foreground">
        <ArrowLeft size={15} /> {t('route.more.heading')}
      </Link>
      <p className="eyebrow mb-2">{t('route.expiry.eyebrow')}</p>
      <h1 className="display-title">{t('route.expiry.title')}<span className="text-primary">.</span></h1>
      {groups.count > 0 && <p className="mt-2 text-sm text-muted-foreground">
        {t('expiry.count', { count: groups.count })}
      </p>}

      {groups.count === 0 && <Empty icon="saved" text={t('expiry.empty')} className="mt-6" />}
      {groups.count > 0 && <div className="mt-6">
        {group(t('expiry.expired'), groups.expired)}
        {group(t('expiry.soon'), groups.soon)}
      </div>}
      <p className="mt-6 rounded-2xl bg-card p-4 text-[11px] leading-relaxed text-muted-foreground">{t('expiry.hint')}</p>
    </section>
  )
}
