import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Check, Minus, Pencil, Plus, ScanBarcode, Search, Undo2 } from 'lucide-react'
import { Link } from '@tanstack/react-router'
import { useLocale, useT } from '@/lib/i18n'
import type { MessageKey } from '@/lib/i18n'
import { formatExpiry } from '@/lib/expiry'
import { runWrite } from '@/lib/writes'
import { normaliseSearch } from '@/lib/search'
import { boxCode, locationPath } from '@/lib/paths'
import { parseCompartments } from '@/lib/compartments'
import { lookupBarcode, validBarcode, type ProductLookup } from '@/lib/lookup'
import { ScanReviewInfo, useScannedProduct } from '@/components/ScanReviewInfo'
import { useOnline } from '@/lib/online'
import { saveEntityPhoto, type StoredPhoto } from '@/lib/photos'
import { namePending } from '@/lib/autoname'
import {
  FREEZER_KINDS, ITEM_TYPES, SEASONS, addMonths, knownProduct, photoFirst, suggestBestBy, suggestions, today,
  usesBarcode, type ItemType,
} from '@/lib/itemtypes'
import { deleteEntity, writeEntity } from '@/replica/db'
import { useReplicaList } from '@/replica/hooks'
import { validateItem } from '@/replica/validation'
import type { BoxRow, CodeRow, ItemRow, LocationRow } from '@/replica/types'
import { PhotoField } from '@/components/PhotoField'
import { Scanner } from '@/components/Scanner'
import { Button } from '@/components/ui/button'
import { Field, FormError, inputClass } from '@/components/forms'
import { Sheet } from '@/components/Sheet'

interface Draft {
  name: string
  quantity: string
  unit: string
  expiry: string
  barcode: string
  notes: string
  photo: StoredPhoto | null
  size: string
  person: string
  season: string
  frozen_on: string
  kind: string
  opened: boolean
  tag: string
  compartment: string
}

interface Saved { id: string; created: boolean; delta: number }

function emptyDraft(type: ItemType | null): Draft {
  return {
    name: '', quantity: '1', unit: 'pcs', expiry: '', barcode: '', notes: '', photo: null, size: '',
    person: type === 'clothes' ? localStorage.getItem('kk.lastPerson') ?? '' : '',
    season: '', frozen_on: type === 'freezer' ? today() : '', kind: '', opened: false, tag: '', compartment: '',
  }
}

const filled = (draft: Draft) => Boolean(draft.name.trim() || draft.barcode.trim() || draft.photo)

const chip = (active: boolean) =>
  `min-h-11 rounded-full border px-3 text-[12px] font-semibold ${active ? 'border-primary bg-primary text-primary-foreground' : 'border-white/[.12] text-muted-foreground'}`

export function AddItems({ box, type: boxType, compartment: startCompartment = '', onClose }: { box: BoxRow; type: ItemType | null; compartment?: string; onClose: (added: string[]) => void }) {
  const compartmentNames = parseCompartments(box.compartments)
  const t = useT()
  const locale = useLocale()
  const allItems = useReplicaList<ItemRow>('item', false)
  const items = allItems.filter((item) => !item.deleted_at)
  const boxItems = items.filter((item) => item.box_id === box.id)
  // F20-02: the box's type is only the default; each item picks its own.
  const [type, setType] = useState<ItemType | null>(boxType)
  const [draft, setDraft] = useState<Draft>(() => ({ ...emptyDraft(type), compartment: startCompartment }))
  const [saved, setSaved] = useState<Saved[]>([])
  const touched = useRef<string[]>([])
  const [manual, setManual] = useState(() => localStorage.getItem('kk.addMode') === 'manual')
  const [more, setMore] = useState(false)
  const [flash, setFlash] = useState(false)
  // The scanned item waiting for review, and whether it has been added.
  const [review, setReview] = useState<Draft | null>(null)
  const [reviewProduct, setReviewProduct] = useState<ProductLookup | null>(null)
  const [added, setAdded] = useState(false)
  // Set after a manual save: the confirmation with the checkmark, then add another or done.
  const [confirm, setConfirm] = useState<string | null>(null)
  const online = useOnline()
  const [error, setError] = useState('')
  const card = useRef<HTMLDivElement>(null)
  const nameInput = useRef<HTMLInputElement>(null)
  const boxes = useReplicaList<BoxRow>('box')
  const codes = useReplicaList<CodeRow>('code')
  const locations = useReplicaList<LocationRow>('location')
  const [looking, setLooking] = useState(false)
  const needle = normaliseSearch(draft.name)
  const hits = !looking || needle.length < 2 ? [] : items.filter((item) => normaliseSearch(item.name).includes(needle)).flatMap((item) => {
    const home = boxes.find((row) => row.id === item.box_id)
    if (!home) return []
    return [{ id: item.id, boxId: home.id, name: item.name, quantity: item.quantity, box: home.name || boxCode(codes, home.id)?.code || '', path: locationPath(home.location_id, locations).join(' / ') }]
  }).slice(0, 5)
  const live = useRef({ draft, boxItems, allItems, items })
  live.current = { draft, boxItems, allItems, items }
  const busy = useRef(Promise.resolve(true))
  const scannedProduct = useScannedProduct(review?.barcode ?? '', added ? 0 : 1, (product) => {
    if (!product.product_name.trim()) return
    setReviewProduct(product)
    setReview((current) => current && !current.name.trim()
      ? { ...current, name: [...product.product_name.trim()].slice(0, 80).join('') } : current)
  })

  // Runs on mount too: keep the compartment the sheet was opened for.
  useEffect(() => { setType(boxType); setDraft({ ...emptyDraft(boxType), compartment: startCompartment }) }, [boxType])

  const patch = (change: Partial<Draft>) => setDraft((current) => ({ ...current, ...change }))

  if (!type) {
    return (
      <Sheet title={t('items.add')} onClose={() => onClose([])} testId="item-sheet">
        <p className="text-[13px] text-muted-foreground">{t('itemType.ask')}</p>
        <div className="mt-4 grid gap-2">
          {ITEM_TYPES.map((value) => (
            <button key={value} type="button" data-testid={`type-${value}`}
              className="rounded-2xl border border-white/[.12] p-4 text-left"
              onClick={() => void runWrite(() => writeEntity('box', { item_type: value }, box.id))}>
              <span className="block text-[14px] font-semibold">{t(`itemType.${value}` as MessageKey)}</span>
              <span className="mt-1 block text-[11px] text-muted-foreground">{t(`itemType.${value}Hint` as MessageKey)}</span>
            </button>
          ))}
        </div>
      </Sheet>
    )
  }

  const scanning = usesBarcode(type) && !manual
  const dated = usesBarcode(type)

  // F20-06: same barcode and same date in this box is the same item.
  async function commit(current: Draft): Promise<boolean> {
    const { boxItems: rows, items: liveItems } = live.current
    const barcode = current.barcode.trim()
    const name = current.name.trim() || (validBarcode(barcode) ? barcode : '')
    const quantity = Number(current.quantity.replace(',', '.')) || 0
    const expiry = current.expiry || null
    const twin = barcode ? rows.find((item) => item.barcode === barcode && item.expiry === expiry) : undefined
    if (twin && !current.photo) {
      const message = await runWrite(() => writeEntity('item', {
        quantity: twin.quantity + quantity,
        ...(namePending(twin) && name !== barcode ? { name } : {}),
      }, twin.id))
      if (message) { setError(message); return false }
      touched.current.push(twin.id)
      setSaved((list) => [{ id: twin.id, created: false, delta: quantity }, ...list])
      return true
    }
    const payload = {
      box_id: box.id, name, quantity, unit: current.unit, expiry, barcode: barcode || null,
      product_name: reviewProduct?.barcode === barcode ? reviewProduct.product_name : null,
      notes: current.notes, photo_id: current.photo?.id ?? null, sort: rows.length,
      size: current.size.trim(), person: current.person.trim(), season: current.season, kind: current.kind,
      frozen_on: type === 'freezer' ? current.frozen_on || null : null, opened: current.opened, tag: current.tag.trim(),
      item_type: type ?? '', compartment: current.compartment,
    }
    const problem = validateItem(payload, liveItems, '')
    if (problem) { setError(t(problem)); return false }
    let id = ''
    const message = await runWrite(async () => {
      id = await writeEntity('item', payload)
      if (current.photo) await saveEntityPhoto('item', id, current.photo)
    })
    if (message) { setError(message); return false }
    if (payload.person) localStorage.setItem('kk.lastPerson', payload.person)
    touched.current.push(id)
    setSaved((list) => [{ id, created: true, delta: quantity }, ...list])
    return true
  }

  function reset() {
    setDraft(emptyDraft(type))
    setMore(false)
    setError('')
  }

  // One write after the other, so a fast second scan sees the first item.
  function queue(job: () => Promise<boolean>): Promise<boolean> {
    busy.current = busy.current.then(job, job)
    return busy.current
  }

  function fillName(code: string) {
    const known = knownProduct(live.current.allItems, code)
    if (known) { patch({ name: known }); return }
    if (!navigator.onLine || !validBarcode(code)) return
    lookupBarcode(code).then((product) => {
      setDraft((current) => current.barcode === code && !current.name.trim()
        ? { ...current, name: [...product.product_name.trim()].slice(0, 80).join('') } : current)
    }).catch(() => undefined)
  }

  // A decoded code opens a review modal; the scanner pauses until the user
  // has added it or dismissed it. Nothing is counted silently any more.
  function detected(code: string) {
    if (review) return
    navigator.vibrate?.(40)
    setFlash(true)
    setTimeout(() => setFlash(false), 350)
    const known = knownProduct(live.current.allItems, code)
    setReviewProduct(null)
    setAdded(false)
    setError('')
    setReview({ ...emptyDraft(type), barcode: code, name: known ?? '' })
  }

  const reviewPatch = (change: Partial<Draft>) => setReview((current) => current ? { ...current, ...change } : current)

  async function addReviewed() {
    if (!review) return
    const ok = await queue(() => commit(review))
    if (ok) setAdded(true)
  }

  function addAnother() {
    setReview(null)
    setAdded(false)
    setError('')
  }

  function dismissReview() {
    setReview(null)
    setAdded(false)
    setError('')
  }

  async function save(event: FormEvent) {
    event.preventDefault()
    const name = live.current.draft.name
    const ok = await queue(() => commit(live.current.draft))
    if (!ok) return
    reset()
    setConfirm(name || t('items.namePending'))
  }

  async function done() {
    const current = live.current.draft
    if (filled(current) && !(await queue(() => commit(current)))) return
    onClose([...new Set(touched.current)])
  }

  async function undo(entry: Saved) {
    const item = live.current.items.find((row) => row.id === entry.id)
    const message = await runWrite(async () => {
      if (entry.created) await deleteEntity('item', entry.id)
      else if (item) await writeEntity('item', { quantity: Math.max(0, item.quantity - entry.delta) }, item.id)
    })
    if (message) { setError(message); return }
    setSaved((list) => list.filter((value) => value !== entry))
  }

  const step = (delta: number) => patch({ quantity: String(Math.max(0, (Number(draft.quantity.replace(',', '.')) || 0) + delta)) })
  const number = (value: number) => value.toLocaleString(locale === 'de' ? 'de-DE' : 'en-GB')
  const list = (field: 'person' | 'tag') => (
    <datalist id={`kk-${field}s`}>{suggestions(allItems, field).map((value) => <option key={value} value={value} />)}</datalist>
  )

  return (
    <Sheet title={t(`itemType.${type}` as MessageKey)} onClose={() => void done()} testId="item-sheet">
      {confirm === null && saved.length > 0 && (
        <div className="mb-4 max-h-32 divide-y divide-white/[.06] overflow-y-auto rounded-2xl border border-white/[.08] px-3" data-testid="saved-list">
          {saved.map((entry, index) => {
            const item = items.find((row) => row.id === entry.id)
            if (!item) return null
            return (
              <div key={`${entry.id}-${saved.length - index}`} className="flex items-center gap-3 py-2 text-[12px]">
                <span className="min-w-0 flex-1 truncate font-semibold">{namePending(item) ? t('items.namePending') : item.name}</span>
                <span className="code text-primary">{entry.created ? '' : '+'}{number(entry.delta)}</span>
                <button type="button" data-testid="undo" aria-label={t('items.undo')} onClick={() => void undo(entry)}
                  className="flex size-11 shrink-0 items-center justify-center rounded-full border border-white/[.12] text-muted-foreground"><Undo2 size={16} /></button>
              </div>
            )
          })}
        </div>
      )}

      {confirm === null && <div className="mb-4 grid grid-cols-5 gap-1.5" role="group" aria-label={t('sections.itemType')}>
        {ITEM_TYPES.map((value) => (
          <button key={value} type="button" data-testid={`item-type-${value}`} aria-pressed={type === value}
            className={`flex min-h-14 min-w-0 flex-col items-center justify-center gap-1 rounded-2xl border px-0.5 py-2 text-[10px] font-semibold leading-tight ${type === value ? 'border-primary bg-primary text-primary-foreground' : 'border-white/[.12] text-muted-foreground'}`}
            onClick={() => {
              if (value === type) return
              // Keep what is typed; only the fields of the old type start over.
              setDraft((current) => ({
                ...emptyDraft(value), name: current.name, quantity: current.quantity, unit: current.unit, notes: current.notes,
                photo: current.photo, barcode: usesBarcode(value) ? current.barcode : '', expiry: usesBarcode(value) ? current.expiry : '',
              }))
              setType(value)
              setError('')
            }}>
            <span aria-hidden="true" className="size-5 shrink-0 bg-current"
              style={{ maskImage: `url(/icons/type_${value}.svg)`, WebkitMaskImage: `url(/icons/type_${value}.svg)`, maskSize: 'contain', WebkitMaskSize: 'contain', maskRepeat: 'no-repeat', WebkitMaskRepeat: 'no-repeat' }} />
            <span className="max-w-full truncate">{t(`itemType.${value}` as MessageKey)}</span>
          </button>
        ))}
      </div>}

      {confirm === null && usesBarcode(type) && (
        <div className="mb-4 grid grid-cols-2 gap-1 rounded-full bg-secondary p-1" role="group" aria-label={t('items.addMode')}>
          {([['scan', false, ScanBarcode], ['manual', true, Pencil]] as const).map(([mode, value, Icon]) => (
            <button key={mode} type="button" data-testid={`add-mode-${mode}`} aria-pressed={manual === value}
              className={`flex min-h-11 items-center justify-center gap-2 rounded-full text-[12px] font-semibold ${manual === value ? 'bg-primary text-primary-foreground' : 'text-muted-foreground'}`}
              onClick={() => {
                setManual(value)
                localStorage.setItem('kk.addMode', mode)
                setReview(null)
                if (value) { patch({ barcode: '' }); setTimeout(() => nameInput.current?.focus()) }
              }}>
              <Icon size={15} />{t(value ? (type === 'pantry' ? 'items.addModeManual' : 'items.addModeNoBarcode') : 'items.addModeScan')}
            </button>
          ))}
        </div>
      )}

      {confirm === null && compartmentNames.length > 0 && (
        <div className="mb-4">
          <Field label={t('items.compartment')}>
            <select className={inputClass} value={draft.compartment} data-testid="add-compartment"
              onChange={(e) => patch({ compartment: e.target.value })}>
              <option value="">{t('items.compartmentNone')}</option>
              {compartmentNames.map((name) => <option key={name} value={name}>{name}</option>)}
            </select>
          </Field>
        </div>
      )}

      {confirm === null && scanning && (
        <div className={`mb-4 rounded-[22px] transition-shadow ${flash ? 'shadow-[0_0_0_3px_var(--primary)]' : ''}`} data-testid="item-scanner">
          <Scanner mode="barcode" autoStart compact paused={review !== null || manual} onDetected={(code) => { if (code) detected(code) }} />
        </div>
      )}

      {review && (
        <Sheet title={t('scan.review')} onClose={dismissReview} testId="scan-review">
          {!added ? (
            <>
              <p className="code mb-3 text-[11px] text-muted-foreground" data-testid="review-barcode">{review.barcode}</p>
              <ScanReviewInfo barcode={review.barcode} product={scannedProduct} />
              <Field label={t('items.name')}>
                <input className={inputClass} value={review.name} maxLength={80} data-testid="review-name"
                  placeholder={!review.name ? t('items.namePending') : undefined}
                  onChange={(e) => reviewPatch({ name: e.target.value })} />
              </Field>
              <div className="mt-4 flex items-end gap-2">
                <button type="button" aria-label={t('items.stepDown')} data-testid="review-minus"
                  onClick={() => reviewPatch({ quantity: String(Math.max(0, (Number(review.quantity.replace(',', '.')) || 0) - 1)) })}
                  className="flex size-12 shrink-0 items-center justify-center rounded-full border border-white/[.12]"><Minus size={17} /></button>
                <div className="min-w-0 flex-1">
                  <Field label={t('items.quantity')}>
                    <input className={`${inputClass} text-center`} inputMode="decimal" data-testid="review-quantity"
                      value={review.quantity} onChange={(e) => reviewPatch({ quantity: e.target.value })} />
                  </Field>
                </div>
                <button type="button" aria-label={t('items.stepUp')} data-testid="review-plus"
                  onClick={() => reviewPatch({ quantity: String((Number(review.quantity.replace(',', '.')) || 0) + 1) })}
                  className="flex size-12 shrink-0 items-center justify-center rounded-full border border-white/[.12]"><Plus size={17} /></button>
              </div>
              {dated && (
                <div className="mt-4">
                  <Field label={t('items.expiry')}>
                    <input className={inputClass} type="date" data-testid="review-expiry" value={review.expiry}
                      onChange={(e) => reviewPatch({ expiry: e.target.value })} />
                  </Field>
                </div>
              )}
              <FormError>{error}</FormError>
              <Button type="button" className="mt-5 w-full" data-testid="review-add" onClick={() => void addReviewed()}>{t('scan.add')}</Button>
            </>
          ) : (
            <div className="flex flex-col items-center py-4 text-center" data-testid="review-added">
              <span className="flex size-16 items-center justify-center rounded-full bg-primary text-primary-foreground" data-testid="added-check">
                <Check size={34} strokeWidth={3} />
              </span>
              <p className="mt-3 text-[16px] font-semibold">{t('scan.added')}</p>
              <p className="mt-1 text-[12px] text-muted-foreground">{review.name || review.barcode}</p>
              <p className="mt-1 text-[12px] text-muted-foreground" data-testid="added-sync">{online ? t('items.savedOnline') : t('items.savedQueued')}</p>
              <p className="mt-6 text-[13px]">{t('scan.anotherQ')}</p>
              <div className="mt-3 grid w-full gap-2">
                <Button type="button" data-testid="another-yes" onClick={addAnother}>{t('scan.anotherYes')}</Button>
                <Button type="button" variant="outline" data-testid="another-no" onClick={() => void done()}>{t('scan.anotherNo')}</Button>
              </div>
            </div>
          )}
        </Sheet>
      )}

      {confirm !== null ? (
        <div className="flex flex-col items-center py-6 text-center" data-testid="save-confirm" role="status">
          <span className="flex size-16 items-center justify-center rounded-full bg-primary text-primary-foreground" data-testid="saved-check">
            <Check size={34} strokeWidth={3} />
          </span>
          <p className="mt-3 text-[16px] font-semibold">{t('scan.added')}</p>
          <p className="mt-1 max-w-full truncate text-[13px] text-muted-foreground">{confirm}</p>
          <p className="mt-1 text-[12px] text-muted-foreground" data-testid="saved-sync">{online ? t('items.savedOnline') : t('items.savedQueued')}</p>
          <p className="mt-6 text-[13px]">{t('scan.anotherQ')}</p>
          <div className="mt-3 grid w-full gap-2">
            <Button type="button" data-testid="save-another" onClick={() => setConfirm(null)}>{t('scan.anotherYes')}</Button>
            <Button type="button" variant="outline" data-testid="save-done" onClick={() => void done()}>{t('scan.anotherNo')}</Button>
          </div>
        </div>
      ) : (
      <form onSubmit={(event) => void save(event)}>
        <div ref={card} data-testid="draft-card" className="rounded-2xl border border-white/[.1] p-4">
          {photoFirst(type) && (
            <div className="mb-4">
              <PhotoField photoId={draft.photo?.id} unsavedSha={draft.photo?.sha256} localOnly={Boolean(draft.photo)}
                onChange={(photo) => { patch({ photo }); if (photo) nameInput.current?.focus() }} />
            </div>
          )}
          {type === 'freezer' && manual && (
            <div className="mb-4 grid grid-cols-3 gap-2" role="group" aria-label={t('items.kind')}>
              {FREEZER_KINDS.map(([kind]) => (
                <button key={kind} type="button" data-testid={`kind-${kind}`} aria-pressed={draft.kind === kind} className={chip(draft.kind === kind)}
                  onClick={() => patch({ kind, expiry: suggestBestBy(kind, draft.frozen_on || today()) ?? draft.expiry })}>
                  {t(`kind.${kind}` as MessageKey)}
                </button>
              ))}
            </div>
          )}
          <div className="flex items-end gap-2">
            <div className="min-w-0 flex-1">
              <Field label={t('items.name')}>
                <input ref={nameInput} className={inputClass} value={draft.name} maxLength={80}
                  placeholder={draft.barcode && !draft.name ? t('items.namePending') : undefined}
                  onChange={(e) => { patch({ name: e.target.value }); setLooking(false) }} />
              </Field>
            </div>
            <button type="button" data-testid="name-search" aria-label={t('items.findStored')} aria-pressed={looking}
              disabled={normaliseSearch(draft.name).length < 2} onClick={() => setLooking((value) => !value)}
              className="flex h-14 w-16 shrink-0 flex-col items-center justify-center gap-0.5 rounded-2xl border border-white/[.12] disabled:opacity-40 aria-pressed:border-primary aria-pressed:text-primary">
              <Search size={16} /><span className="text-[10px] font-semibold leading-none">{t('items.findShort')}</span>
            </button>
          </div>
          {looking && (
            <div className="mt-2 rounded-2xl bg-secondary px-4 py-3 text-[12px]" data-testid="name-hits" role="status">
              {hits.length === 0 ? <p className="text-muted-foreground">{t('items.findNone')}</p> : (
                <>
                  {hits.map((hit) => (
                    <p key={hit.id} className="py-1">
                      {t('items.findHit', { name: hit.name, quantity: number(hit.quantity) })}{' '}
                      {hit.boxId === box.id
                        ? <span className="font-semibold text-primary" data-testid="hit-here">{t('items.findHere', { box: hit.box })}</span>
                        : <Link to="/boxes/$id" params={{ id: hit.boxId }} onClick={() => onClose([])} className="inline-flex min-h-11 min-w-11 items-center font-semibold text-primary underline underline-offset-2" data-testid="hit-link">{hit.box}</Link>}
                      {hit.boxId !== box.id && hit.path && <span className="text-muted-foreground"> · {hit.path}</span>}
                    </p>
                  ))}
                  {hits.some((hit) => hit.boxId !== box.id) && <p className="mt-1 text-muted-foreground">{t('items.findHint')}</p>}
                </>
              )}
            </div>
          )}
          {draft.barcode && <p className="code mt-2 text-[10px] text-muted-foreground" data-testid="draft-barcode">{draft.barcode}</p>}

          <div className="mt-4 flex items-end gap-2">
            <button type="button" data-testid="draft-minus" aria-label={t('items.stepDown')} onClick={() => step(-1)}
              className="flex size-12 shrink-0 items-center justify-center rounded-full border border-white/[.12]"><Minus size={17} /></button>
            <div className="min-w-0 flex-1">
              <Field label={type === 'freezer' ? t('items.portions') : t('items.quantity')}>
                <input className={`${inputClass} text-center`} inputMode="decimal" data-testid="draft-quantity"
                  value={draft.quantity} onChange={(e) => patch({ quantity: e.target.value })} />
              </Field>
            </div>
            <button type="button" data-testid="draft-plus" aria-label={t('items.stepUp')} onClick={() => step(1)}
              className="flex size-12 shrink-0 items-center justify-center rounded-full border border-white/[.12]"><Plus size={17} /></button>
          </div>

          {type === 'clothes' && (
            <>
              <div className="mt-4">
                <Field label={t('items.size')}>
                  <input className={inputClass} value={draft.size} maxLength={40} onChange={(e) => patch({ size: e.target.value })} />
                </Field>
              </div>
              <div className="mt-4">
                <Field label={t('items.person')}>
                  <input className={inputClass} value={draft.person} maxLength={40} list="kk-persons" onChange={(e) => patch({ person: e.target.value })} />
                </Field>
                {list('person')}
              </div>
              <div className="mt-4 flex flex-wrap gap-2" role="group" aria-label={t('items.season')}>
                {SEASONS.map((season) => (
                  <button key={season} type="button" data-testid={`season-${season}`} aria-pressed={draft.season === season} className={chip(draft.season === season)}
                    onClick={() => patch({ season: draft.season === season ? '' : season })}>{t(`season.${season}` as MessageKey)}</button>
                ))}
              </div>
            </>
          )}

          {type === 'things' && (
            <div className="mt-4">
              <Field label={t('items.tag')}>
                <input className={inputClass} value={draft.tag} maxLength={40} list="kk-tags" placeholder={t('items.tagPlaceholder')}
                  onChange={(e) => patch({ tag: e.target.value })} />
              </Field>
              {list('tag')}
            </div>
          )}

          {type === 'supplies' && (
            <label className="mt-4 flex min-h-11 items-center gap-3 text-[13px]">
              <input type="checkbox" data-testid="opened" checked={draft.opened} className="size-5 accent-[var(--primary)]"
                onChange={(e) => patch({ opened: e.target.checked })} />
              {t('items.opened')}
            </label>
          )}

          {type === 'freezer' && (
            <div className="mt-4">
              <Field label={t('items.frozenOn')}>
                <input className={inputClass} type="date" data-testid="frozen-on" value={draft.frozen_on}
                  onChange={(e) => patch({
                    frozen_on: e.target.value,
                    ...(draft.kind && !draft.barcode ? { expiry: suggestBestBy(draft.kind, e.target.value) ?? draft.expiry } : {}),
                  })} />
              </Field>
            </div>
          )}

          {dated && (
            <div className="mt-4">
              <Field label={t('items.expiry')}>
                <input className={inputClass} type="date" data-testid="draft-expiry" value={draft.expiry} onChange={(e) => patch({ expiry: e.target.value })} />
              </Field>
              <div className="mt-2 flex flex-wrap gap-2">
                <button type="button" data-testid="date-none" className={chip(!draft.expiry)} onClick={() => patch({ expiry: '' })}>{t('items.dateNone')}</button>
                {([['6m', 6], ['1y', 12]] as const).map(([key, months]) => {
                  const value = addMonths(today(), months)
                  return (
                    <button key={key} type="button" data-testid={`date-${key}`} className={chip(draft.expiry === value)}
                      onClick={() => patch({ expiry: value })}>{t(`items.date${key}` as MessageKey)}</button>
                  )
                })}
                {draft.expiry && <span className="code self-center text-[10px] text-muted-foreground">{formatExpiry(draft.expiry, locale)}</span>}
              </div>
            </div>
          )}

          <button type="button" data-testid="draft-more" aria-expanded={more} className="mt-4 min-h-11 min-w-11 text-[12px] font-semibold text-primary" onClick={() => setMore(!more)}>
            {t(more ? 'items.less' : 'items.more')}
          </button>
          {more && (
            <div className="mt-3">
              <Field label={t('items.unit')}>
                <select className={inputClass} value={draft.unit} onChange={(e) => patch({ unit: e.target.value })}>
                  {['pcs', 'pack', 'g', 'kg', 'ml', 'l'].map((value) => (
                    <option key={value} value={value}>{value === 'pcs' ? t('unit.pcs') : value === 'pack' ? t('unit.pack') : value}</option>
                  ))}
                </select>
              </Field>
              {usesBarcode(type) && (
                <div className="mt-4">
                  <Field label={t('items.barcode')}>
                    <input className={inputClass} inputMode="numeric" data-testid="barcode-input" value={draft.barcode}
                      onChange={(e) => patch({ barcode: e.target.value })}
                      onBlur={() => { if (!draft.name.trim()) fillName(draft.barcode.trim()) }} />
                  </Field>
                </div>
              )}
              <div className="mt-4">
                <Field label={t('items.notes')}>
                  <textarea className={`${inputClass} h-20 py-3`} value={draft.notes} maxLength={2000} onChange={(e) => patch({ notes: e.target.value })} />
                </Field>
              </div>
              {!photoFirst(type) && (
                <div className="mt-4">
                  <PhotoField photoId={draft.photo?.id} unsavedSha={draft.photo?.sha256} localOnly={Boolean(draft.photo)}
                    onChange={(photo) => patch({ photo })} />
                </div>
              )}
            </div>
          )}
        </div>
        <FormError>{error}</FormError>
        <div className="mt-4">
          <Button type="submit" className="w-full" data-testid="add-save">{t('items.save')}</Button>
        </div>
      </form>
      )}
    </Sheet>
  )
}
