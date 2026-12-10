import { useState, type FormEvent } from 'react'
import { Link, createFileRoute, useNavigate } from '@tanstack/react-router'
import { ChevronRight, Pencil, Plus, Trash2 } from 'lucide-react'
import { useT } from '@/lib/i18n'
import { runWrite } from '@/lib/writes'
import { hasPlan, removal, removalEntries } from '@/lib/plan'
import { useReplicaList, useSyncStatus } from '@/replica/hooks'
import { writeBatch, writeEntity } from '@/replica/db'
import { validateLocation } from '@/replica/validation'
import type { BoxRow, LocationRow } from '@/replica/types'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Confirm } from '@/components/Confirm'
import { FormError, inputClass } from '@/components/forms'
import { deleteNote } from '@/components/Plan'
import { KindIcon } from '@/components/PlaceKind'

export const Route = createFileRoute('/plan/')({
  component: PlacesScreen,
})

// F19-05, F19-25: the one screen for places. Buildings with their rooms; everything is added by name only.
function PlacesScreen() {
  const t = useT()
  const navigate = useNavigate()
  const locations = useReplicaList<LocationRow>('location')
  const boxes = useReplicaList<BoxRow>('box')
  const [names, setNames] = useState<Record<string, string>>({})
  const [editing, setEditing] = useState<string | null>(null)
  const [ask, setAsk] = useState<LocationRow | null>(null)
  const [error, setError] = useState('')
  // The first steps wait for the first sync of this visit: a new device has an empty replica until then.
  const sync = useSyncStatus()
  const ready = sync.lastSync !== null || !sync.online

  const byName = (a: LocationRow, b: LocationRow) => a.sort - b.sort || a.name.localeCompare(b.name)
  const roots = locations.filter((row) => !row.parent_id).sort(byName)
  const sites = roots.filter((row) => row.kind === 'site')
  const stray = roots.filter((row) => hasPlan(row))
  const roomsOf = (site: string) => locations.filter((row) => row.parent_id === site && hasPlan(row)).sort(byName)
  const name = (key: string) => names[key] ?? ''
  const setName = (key: string, value: string) => setNames((all) => ({ ...all, [key]: value }))

  async function create(fields: { name: string; parent_id: string | null; kind: 'site' | 'room' }, known = locations) {
    const invalid = validateLocation({ id: '', ...fields }, known, boxes)
    if (invalid) { setError(t(invalid)); return null }
    let id = ''
    const message = await runWrite(async () => {
      id = await writeEntity('location', { ...fields, sort: locations.filter((row) => row.parent_id === fields.parent_id).length })
    })
    setError(message ?? '')
    return message ? null : id
  }

  async function addRoom(event: FormEvent, key: string, site: string | null) {
    event.preventDefault()
    if (!name(key).trim()) return
    // The first room brings its building along.
    const made = site ?? sites[0]?.id ? null : await create({ name: t('plan.home'), parent_id: null, kind: 'site' })
    const home = site ?? sites[0]?.id ?? made
    if (!home) return
    // The replica list has not caught up with a building made a moment ago.
    const known = made ? [...locations, { id: made, name: t('plan.home'), parent_id: null, kind: 'site', deleted_at: null } as LocationRow] : locations
    const room = await create({ name: name(key).trim(), parent_id: home, kind: 'room' }, known)
    if (!room) return
    setName(key, '')
    void navigate({ to: '/plan/$id', params: { id: room }, search: { edit: true } })
  }

  async function addSite(event: FormEvent) {
    event.preventDefault()
    if (!name('site').trim()) return
    if (await create({ name: name('site').trim(), parent_id: null, kind: 'site' })) setName('site', '')
  }

  async function rename(site: LocationRow, value: string) {
    setEditing(null)
    if (!value.trim() || value.trim() === site.name) return
    const invalid = validateLocation({ id: site.id, name: value, parent_id: site.parent_id, kind: site.kind }, locations, boxes)
    if (invalid) { setError(t(invalid)); return }
    setError(await runWrite(() => writeEntity('location', { name: value.trim() }, site.id)) ?? '')
  }

  async function destroy(site: LocationRow) {
    setAsk(null)
    setError(await runWrite(() => writeBatch(removalEntries(site.id, locations, boxes, new Date().toISOString()))) ?? '')
  }

  const row = (room: LocationRow) => (
    <Link key={room.id} to="/plan/$id" params={{ id: room.id }} data-testid="plan-link"
      className="flex min-h-14 items-center gap-2 border-t border-white/[.06] px-4 first:border-0">
      <KindIcon row={room} size={16} className="text-primary" />
      <span className="min-w-0 flex-1 truncate text-[13px] font-semibold">{room.name}</span>
      <ChevronRight size={14} className="text-muted-foreground" />
    </Link>
  )

  const roomForm = (key: string, site: string | null) => (
    <form onSubmit={(event) => void addRoom(event, key, site)} className="flex flex-col gap-2 border-t border-white/[.06] p-3 sm:flex-row" data-testid="room-add">
      <input className={inputClass} value={name(key)} maxLength={80} aria-label={t('plan.roomName')} placeholder={t('plan.roomName')}
        onChange={(event) => setName(key, event.target.value)} />
      <Button type="submit" className="shrink-0"><Plus size={16} />{t('plan.addRoom')}</Button>
    </form>
  )

  const doomed = ask ? removal(ask.id, locations, boxes) : null

  return (
    <section className="mx-auto max-w-[760px] px-5 pb-28 pt-6">
      <p className="eyebrow mb-2">{t('route.locations.eyebrow')}</p>
      <h1 className="display-title">{t('route.locations.title')}<span className="text-primary">.</span></h1>
      <p className="mt-2 text-sm text-muted-foreground">{t('plan.subtitle')}</p>
      <FormError>{error}</FormError>

      {ready && roots.length === 0 && (
        <Card className="mt-5 overflow-hidden" data-testid="plan-steps">
          <ol className="space-y-3 p-4">
            {(['plan.step1', 'plan.step2', 'plan.step3'] as const).map((key, index) => (
              <li key={key} className={`flex items-center gap-3 text-[13px] ${index === 0 ? 'font-semibold' : 'text-muted-foreground'}`}>
                <span className={`flex size-7 shrink-0 items-center justify-center rounded-full text-[12px] font-bold ${index === 0 ? 'bg-primary text-primary-foreground' : 'bg-white/[.07]'}`}>{index + 1}</span>
                {t(key)}
              </li>
            ))}
          </ol>
          {roomForm('first', null)}
        </Card>
      )}

      {sites.map((site) => (
        <div key={site.id} className="mt-6" data-testid="plan-site">
          <div className="flex min-h-11 items-center gap-2">
            {editing === site.id ? (
              <input autoFocus className={inputClass} defaultValue={site.name} maxLength={80} aria-label={t('plan.rename')} data-testid="site-rename"
                onBlur={(event) => void rename(site, event.target.value)}
                onKeyDown={(event) => { if (event.key === 'Enter') event.currentTarget.blur(); if (event.key === 'Escape') setEditing(null) }} />
            ) : (
              <>
                <KindIcon row={site} className="text-muted-foreground" />
                <h2 className="eyebrow min-w-0 flex-1 truncate">{site.name}</h2>
                <button type="button" aria-label={t('plan.editSite', { name: site.name })} onClick={() => setEditing(site.id)}
                  className="flex size-11 items-center justify-center rounded-full text-muted-foreground"><Pencil size={16} /></button>
                <button type="button" aria-label={t('plan.deleteSite', { name: site.name })} onClick={() => setAsk(site)}
                  className="flex size-11 items-center justify-center rounded-full text-muted-foreground"><Trash2 size={16} /></button>
              </>
            )}
          </div>
          <Card className="mt-1 overflow-hidden">
            {roomsOf(site.id).map(row)}
            {roomForm(site.id, site.id)}
          </Card>
        </div>
      ))}

      {stray.length > 0 && <Card className="mt-6 overflow-hidden">{stray.map(row)}</Card>}

      {roots.length > 0 && (
        <form onSubmit={(event) => void addSite(event)} className="mt-8 flex gap-2" data-testid="site-add">
          <input className={inputClass} value={name('site')} maxLength={80} aria-label={t('plan.siteName')} placeholder={t('plan.siteName')}
            onChange={(event) => setName('site', event.target.value)} />
          <Button type="submit" variant="outline" className="shrink-0"><Plus size={16} />{t('plan.addSite')}</Button>
        </form>
      )}

      {ask && doomed && (
        <Confirm title={t('locations.deleteTitle', { name: ask.name })} note={deleteNote(t, doomed.places, doomed.boxes.length) || undefined}
          action={t('locations.delete')} onConfirm={() => void destroy(ask)} onCancel={() => setAsk(null)} />
      )}
    </section>
  )
}
