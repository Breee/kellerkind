import type { ReactElement } from 'react'
import { Link, createFileRoute } from '@tanstack/react-router'
import { ChevronRight } from 'lucide-react'
import { useT, type MessageKey } from '@/lib/i18n'
import { hasPlan } from '@/lib/plan'
import { useReplicaList } from '@/replica/hooks'
import type { LocationRow } from '@/replica/types'
import { Card } from '@/components/ui/card'
import { Empty } from '@/components/Empty'

export const Route = createFileRoute('/plan/')({
  component: PlansScreen,
})

function PlansScreen() {
  const t = useT()
  const locations = useReplicaList<LocationRow>('location')
  const childrenOf = (parent: string | null) =>
    locations.filter((row) => row.parent_id === parent && hasPlan(row)).sort((a, b) => a.sort - b.sort)

  const renderNode = (row: LocationRow, depth: number): ReactElement => (
    <div key={row.id} className="border-t border-white/[.06] first:border-0">
      <Link to="/plan/$id" params={{ id: row.id }} data-testid="plan-link"
        className="flex min-h-14 items-center gap-2 pr-4" style={{ paddingLeft: 16 + depth * 18 }}>
        <span className="min-w-0 flex-1 truncate text-[13px] font-semibold">{row.name}</span>
        <span className="code text-[9px] text-muted-foreground">{t(`locations.kind.${row.kind}` as MessageKey)}</span>
        <ChevronRight size={14} className="text-muted-foreground" />
      </Link>
      {childrenOf(row.id).map((child) => renderNode(child, depth + 1))}
    </div>
  )

  return (
    <section className="mx-auto max-w-[760px] px-5 pb-28 pt-6">
      <p className="eyebrow mb-2">{t('route.locations.eyebrow')}</p>
      <h1 className="display-title">{t('route.plan.title')}<span className="text-primary">.</span></h1>
      <p className="mt-2 text-sm text-muted-foreground">{t('plan.subtitle')}</p>
      <Card className="mt-5 overflow-hidden">
        {childrenOf(null).length === 0 && (
          <div className="p-4">
            <Empty icon="putAway" text={t('plan.none')} />
            <Link to="/more/locations" className="mt-3 inline-block text-[12px] font-semibold text-primary underline underline-offset-2">{t('route.locations.title')}</Link>
          </div>
        )}
        {childrenOf(null).map((row) => renderNode(row, 0))}
      </Card>
    </section>
  )
}
