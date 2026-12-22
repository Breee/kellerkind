import { useMemo, useState } from 'react'
import { createFileRoute, Link } from '@tanstack/react-router'
import { useT } from '@/lib/i18n'
import { useOnline } from '@/lib/online'
import { knownProduct } from '@/lib/itemtypes'
import { syncBarcode, useNameLookup } from '@/lib/autoname'
import { barcodePresence } from '@/lib/scan-review'
import { writeEntity } from '@/replica/db'
import { useReplicaList } from '@/replica/hooks'
import type { BoxRow, CodeRow, ItemRow, LocationRow } from '@/replica/types'
import { Badge } from '@/components/ui/badge'
import { Card } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Button } from '@/components/ui/button'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { RefreshCw } from 'lucide-react'

export const Route = createFileRoute('/barcodes')({
  component: BarcodesScreen,
})

type Filter = 'all' | 'needs'

function ExternalStatus({ barcode, found }: { barcode: string; found: boolean }) {
  const t = useT()
  const lookup = useNameLookup(barcode)
  if (found) return <Badge variant="primary" data-testid="barcode-external">{t('barcode.externalFound')}</Badge>
  if (!lookup || lookup.state === 'pending') return <Badge variant="mute" data-testid="barcode-external">{t('barcode.externalPending')}</Badge>
  if (lookup.state === 'not_found') return <Badge variant="offline" data-testid="barcode-external">{t('barcode.externalNotFound')}</Badge>
  return <Badge variant="outline" data-testid="barcode-external">{t('barcode.externalUnavailable')}</Badge>
}

function BarcodesScreen() {
  const t = useT()
  const items = useReplicaList<ItemRow>('item', false)
  const boxes = useReplicaList<BoxRow>('box', false)
  const locations = useReplicaList<LocationRow>('location', false)
  const codes = useReplicaList<CodeRow>('code', false)
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<Filter>('all')
  const online = useOnline()
  const [syncing, setSyncing] = useState<Set<string>>(new Set())
  async function sync(barcode: string) {
    setSyncing((prev) => new Set(prev).add(barcode))
    try { await syncBarcode(items, barcode) } finally {
      setSyncing((prev) => { const next = new Set(prev); next.delete(barcode); return next })
    }
  }

  const groups = useMemo(() => {
    const byCode = new Map<string, ItemRow[]>()
    for (const item of items) {
      if (item.deleted_at || !item.barcode) continue
      byCode.set(item.barcode, [...(byCode.get(item.barcode) ?? []), item])
    }
    return [...byCode.entries()].map(([barcode, rows]) => {
      const name = knownProduct(items, barcode)
      const external = rows.filter((row) => row.product_name).sort((a, b) => b.updated_at.localeCompare(a.updated_at))[0]?.product_name ?? null
      return { barcode, rows, name, external, needsName: name === null }
    }).sort((a, b) => Number(b.needsName) - Number(a.needsName) || a.barcode.localeCompare(b.barcode))
  }, [items])

  const shown = groups.filter((group) => {
    if (filter === 'needs' && !group.needsName) return false
    const q = query.trim().toLowerCase()
    return !q || group.barcode.toLowerCase().includes(q) || (group.name ?? '').toLowerCase().includes(q)
  })

  // Saving a name writes it to every live item with this barcode, through ordinary offline mutations.
  async function saveName(rows: ItemRow[], current: string | null, value: string) {
    const name = value.trim()
    if (!name || name === current) return
    for (const item of rows) {
      // F14-11: only placeholders (name = barcode) and the shared remembered name follow the override.
      if (item.deleted_at || item.name === name) continue
      if (item.name !== item.barcode && item.name !== current) continue
      await writeEntity('item', { name }, item.id)
    }
  }

  return (
    <section className="page-wide px-5 pb-28 pt-6">
      <div className="mb-6">
        <p className="eyebrow mb-2">{t('barcode.listEyebrow')}</p>
        <h1 className="display-title">{t('barcode.listTitle')}<span className="text-primary">.</span></h1>
      </div>

      <div className="mb-4 flex flex-col gap-3">
        <Input aria-label={t('barcode.listSearch')} placeholder={t('barcode.listSearch')} value={query} onChange={(event) => setQuery(event.target.value)} data-testid="barcode-search" />
        <div className="flex gap-2" role="group" aria-label={t('barcode.listFilter')}>
          <Button variant={filter === 'all' ? 'default' : 'outline'} onClick={() => setFilter('all')} data-testid="filter-all">{t('barcode.filterAll')}</Button>
          <Button variant={filter === 'needs' ? 'default' : 'outline'} onClick={() => setFilter('needs')} data-testid="filter-needs">{t('barcode.filterNeeds')}</Button>
        </div>
      </div>

      {shown.length === 0 && <p className="text-[12px] text-muted-foreground" data-testid="barcode-empty">{t('barcode.listEmpty')}</p>}

      {shown.length > 0 && (
        <Card className="overflow-hidden p-0">
          <Table data-testid="barcode-table">
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead>{t('barcode.colCode')}</TableHead>
                <TableHead>{t('barcode.colExternal')}</TableHead>
                <TableHead>{t('barcode.colExternalStatus')}</TableHead>
                <TableHead>{t('barcode.colOverride')}</TableHead>
                <TableHead>{t('barcode.colStored')}</TableHead>
                <TableHead>{t('barcode.colBoxes')}</TableHead>
                <TableHead className="w-12"><span className="sr-only">{t('barcode.sync')}</span></TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {shown.map((group) => {
                const occurrences = barcodePresence(items, boxes, locations, codes, group.barcode)
                return (
                  <TableRow key={group.barcode} className="align-top" data-testid="barcode-row">
                    <TableCell className="px-4 py-3 font-mono text-[11px]" data-testid="barcode-code">{group.barcode}</TableCell>
                    <TableCell className="whitespace-nowrap px-4 py-3" data-testid="barcode-external-name">{group.external ?? '—'}</TableCell>
                    <TableCell className="px-4 py-3">
                      <ExternalStatus barcode={group.barcode} found={Boolean(group.external)} />
                    </TableCell>
                    <TableCell className="px-4 py-3">
                      <Input
                        aria-label={t('barcode.colOverride')}
                        defaultValue={group.name ?? ''}
                        placeholder={t('barcode.needsName')}
                        maxLength={80}
                        key={`${group.barcode}-${group.name ?? ''}`}
                        className={`min-w-[12rem] ${group.needsName ? 'border-warning/40' : ''}`}
                        data-testid="barcode-name"
                        onBlur={(event) => void saveName(group.rows, group.name, event.currentTarget.value)}
                        onKeyDown={(event) => { if (event.key === 'Enter') event.currentTarget.blur() }}
                      />
                    </TableCell>
                    <TableCell className="whitespace-nowrap px-4 py-3" data-testid="barcode-occurrences">{t('barcode.occurrences', { count: group.rows.length })}</TableCell>
                    <TableCell className="px-4 py-3">
                      <div className="flex flex-col gap-1" data-testid="barcode-boxes">
                        {occurrences.map(({ item, box, path }) => (
                          <span key={item.id}>
                            <Link to="/boxes/$id" params={{ id: item.box_id }} className="font-semibold text-primary underline underline-offset-2">{box}</Link>
                            <span> · {t('barcode.storedQuantity', { count: item.quantity })}</span>
                            {path && <span className="text-muted-foreground"> · {path}</span>}
                          </span>
                        ))}
                      </div>
                    </TableCell>
                    <TableCell className="px-2 py-3 text-right">
                      <button type="button" aria-label={t('barcode.sync')} title={t('barcode.sync')} disabled={!online || syncing.has(group.barcode)} aria-busy={syncing.has(group.barcode)} onClick={() => void sync(group.barcode)} data-testid="barcode-sync" className="grid size-11 place-items-center rounded-full text-muted-foreground transition hover:bg-white/[.06] hover:text-primary disabled:opacity-40">
                        <RefreshCw className={syncing.has(group.barcode) ? 'size-4 animate-spin' : 'size-4'} aria-hidden />
                      </button>
                    </TableCell>
                  </TableRow>
                )
              })}
            </TableBody>
          </Table>
        </Card>
      )}
    </section>
  )
}
