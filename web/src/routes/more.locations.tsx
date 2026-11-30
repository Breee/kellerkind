import { useState, type FormEvent } from 'react'
import { createFileRoute } from '@tanstack/react-router'
import { ChevronDown, ChevronUp, Plus, Trash2 } from 'lucide-react'
import { useT } from '@/lib/i18n'
import { runWrite } from '@/lib/writes'
import { useReplicaList } from '@/replica/hooks'
import { writeBatch, writeEntity } from '@/replica/db'
import { locationDepth, validateLocation } from '@/replica/validation'
import type { BoxRow, LocationKind, LocationRow } from '@/replica/types'
import type { MessageKey } from '@/lib/i18n'
import { Card } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Field, FormActions, FormError, inputClass } from '@/components/forms'
import { Empty } from '@/components/Empty'
import { ShelfSize } from '@/components/Shelf'
import { removal, removalEntries, shelfEntries } from '@/lib/plan'
import { deleteNote } from '@/components/Plan'
import { FURNITURE, PlaceChooser, placeFields, placeOf, type Place } from '@/components/PlaceKind'

export const Route = createFileRoute('/more/locations')({
  component: LocationsScreen,
})

const kinds: LocationKind[] = ['site', 'room', 'furniture', 'stack', 'position']

function LocationsScreen() {
  const t = useT()
  const locations = useReplicaList<LocationRow>('location', false)
  const boxes = useReplicaList<BoxRow>('box')
  const [parentId, setParentId] = useState<string | null | undefined>(undefined)
  const [editing, setEditing] = useState<string | null>(null)
  const [name, setName] = useState('')
  const [kind, setKind] = useState<LocationKind>('room')
  const [place, setPlace] = useState<Place>('shelf')
  const [size, setSize] = useState({ cols: 0, rows: 0 })
  const [confirm, setConfirm] = useState<string | null>(null)
  const [error, setError] = useState('')

  const childrenOf = (parent: string | null) =>
    locations.filter((row) => !row.deleted_at && row.parent_id === parent).sort((a, b) => a.sort - b.sort)

  function startEdit(row?: LocationRow, childOf?: string | null) {
    setEditing(row?.id ?? null)
    setParentId(row ? row.parent_id : (childOf ?? null))
    setName(row?.name ?? '')
    setKind(row?.kind ?? 'room')
    setPlace((row && placeOf(row)) || 'shelf')
    setSize({ cols: 0, rows: 0 })
    setError('')
  }

  // F19-12: a new shelf can get its compartments at once, unless it is already on the lowest level.
  const parent = locations.find((row) => row.id === parentId && !row.deleted_at)
  const sized = !editing && kind === 'furniture' && (!parent || locationDepth(parent, locations) < 3)

  async function save(event: FormEvent) {
    event.preventDefault()
    const problem = validateLocation(
      { id: editing ?? '', name, parent_id: parentId ?? null, kind }, locations, boxes,
    )
    if (problem) { setError(t(problem)); return }
    const before = locations.find((row) => row.id === editing)
    const offPlan = before && before.parent_id !== (parentId ?? null) ? { plan_x: 0, plan_y: 0, plan_w: 0, plan_h: 0 } : {}
    const message = await runWrite(async () => {
      const id = await writeEntity('location', {
        name: name.trim(), parent_id: parentId ?? null, kind, icon: kind === 'furniture' ? placeFields(place).icon : '', ...offPlan,
        sort: before ? before.sort : childrenOf(parentId ?? null).length,
      }, editing ?? undefined)
      if (sized && size.cols > 0) await writeBatch(shelfEntries(id, size.cols, size.rows, [], (number) => t('shelf.name', { number })))
    })
    if (message) { setError(message); return }
    setParentId(undefined)
    setEditing(null)
  }

  async function move(row: LocationRow, direction: -1 | 1) {
    const siblings = childrenOf(row.parent_id)
    const index = siblings.findIndex((item) => item.id === row.id)
    const other = siblings[index + direction]
    if (!other) return
    await runWrite(() => writeBatch([
      { entity: 'location', id: row.id, payload: { ...row, sort: other.sort } },
      { entity: 'location', id: other.id, payload: { ...other, sort: row.sort } },
    ]))
  }

  const renderNode = (row: LocationRow, depth: number) => {
    const doomed = removal(row.id, locations, boxes)
    const note = deleteNote(t, doomed.places, doomed.boxes.length, locations.find((other) => other.id === row.parent_id)?.name)
    return (
      <div key={row.id} className="border-t border-white/[.06] first:border-0">
        <div className="flex min-h-14 items-center gap-2 px-4" data-testid="location-row" style={{ paddingLeft: 16 + depth * 18 }}>
          <span className="min-w-0 flex-1 truncate text-[13px] font-semibold">{row.name}</span>
          <span className="code text-[9px] text-muted-foreground">{t(`locations.kind.${row.kind}` as MessageKey)}</span>
          {row.kind !== 'stack' && <button aria-label={t('locations.addChild')} onClick={() => startEdit(undefined, row.id)} className="text-primary"><Plus size={16} /></button>}
          <button aria-label={t('locations.edit')} onClick={() => startEdit(row)} className="text-muted-foreground">✎</button>
          <button aria-label={t('sections.up')} onClick={() => void move(row, -1)} className="text-muted-foreground"><ChevronUp size={15} /></button>
          <button aria-label={t('sections.down')} onClick={() => void move(row, 1)} className="text-muted-foreground"><ChevronDown size={15} /></button>
          {confirm === row.id ? (
            <>
              <button aria-label={t('locations.delete')} className="text-destructive"
                onClick={() => { void runWrite(() => writeBatch(removalEntries(row.id, locations, boxes, new Date().toISOString()))).then((message) => setError(message ?? '')); setConfirm(null) }}><Trash2 size={16} /></button>
              <button aria-label={t('sections.cancel')} onClick={() => setConfirm(null)} className="text-muted-foreground">✕</button>
            </>
          ) : (
            <button aria-label={t('locations.delete')} onClick={() => { setError(''); setConfirm(row.id) }}
              className="text-muted-foreground"><Trash2 size={16} /></button>
          )}
        </div>
        {confirm === row.id && note && <p className="px-4 pb-3 text-[12px] text-destructive" role="alert" data-testid="location-delete-note" style={{ paddingLeft: 16 + depth * 18 }}>{note}</p>}
        {childrenOf(row.id).map((child) => renderNode(child, depth + 1))}
      </div>
    )
  }

  return (
    <section className="px-5 pb-28 pt-6">
      <p className="eyebrow mb-2">{t('route.locations.eyebrow')}</p>
      <h1 className="display-title">{t('locations.title')}<span className="text-primary">.</span></h1>
      <p className="mt-2 text-sm text-muted-foreground">{t('locations.subtitle')}</p>
      <p className="mt-1 text-[10px] text-muted-foreground">{t('locations.depthHint')}</p>

      <Button className="cta mt-6" onClick={() => startEdit(undefined, null)}>{t('locations.add')}</Button>

      {parentId !== undefined && (
        <Card className="mt-4 p-5">
          <form onSubmit={(event) => void save(event)}>
            <Field label={t('locations.name')}>
              <input className={inputClass} value={name} onChange={(e) => setName(e.target.value)} maxLength={40} />
            </Field>
            <div className="mt-4">
              <span className="eyebrow mb-2 block">{t('locations.kind')}</span>
              <div className="flex flex-wrap gap-2">
                {kinds.map((value) => (
                  <button key={value} type="button" aria-pressed={kind === value}
                    onClick={() => setKind(value)}
                    className={`rounded-full px-3 py-2 text-[11px] font-semibold ${kind === value ? 'bg-primary text-primary-foreground' : 'border border-white/10 text-muted-foreground'}`}>
                    {t(`locations.kind.${value}` as MessageKey)}
                  </button>
                ))}
              </div>
            </div>
            {kind === 'furniture' && <div className="mt-3"><PlaceChooser value={place === 'stack' ? 'shelf' : place} onChange={setPlace} options={FURNITURE} /></div>}
            {sized && (
              <div className="mt-4">
                <span className="eyebrow mb-2 block">{t('shelf.title')}</span>
                <ShelfSize cols={size.cols} rows={size.rows} onChange={(cols, rows) => setSize({ cols, rows })} />
              </div>
            )}
            <div className="mt-4">
              <span className="eyebrow mb-2 block">{t('locations.parent')}</span>
              <select className={inputClass} value={parentId ?? ''} onChange={(e) => setParentId(e.target.value || null)}>
                <option value="">{t('locations.root')}</option>
                {locations.filter((row) => !row.deleted_at && row.kind !== 'stack').map((row) => (
                  <option key={row.id} value={row.id}>{row.name}</option>
                ))}
              </select>
            </div>
            <FormError>{error}</FormError>
            <FormActions save={t('locations.save')} cancel={t('locations.cancel')} onCancel={() => setParentId(undefined)} />
          </form>
        </Card>
      )}

      <Card className="mt-5 overflow-hidden">
        {childrenOf(null).length === 0 && <Empty icon="putAway" text={t('locations.empty')} className="p-4" />}
        {childrenOf(null).map((row) => renderNode(row, 0))}
      </Card>
      <FormError>{error}</FormError>
    </section>
  )
}
