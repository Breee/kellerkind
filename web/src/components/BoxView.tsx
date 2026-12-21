import { IconPicker } from './IconPicker'
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { Link, useNavigate } from '@tanstack/react-router'
import { ArrowLeft, ChevronDown, GripVertical, ChevronUp, Keyboard, MapPin, Minus, Pencil, Plus, Printer, RefreshCw, ScanBarcode, ScanLine, Search, Trash2 } from 'lucide-react'
import { useLocale, useT, type MessageKey } from '@/lib/i18n'
import { expiryLevel, formatExpiry } from '@/lib/expiry'
import { useOnline } from '@/lib/online'
import { parseCompartments } from '@/lib/compartments'
import { locationPath } from '@/lib/paths'
import { planSpot, withShelfLayout } from '@/lib/plan'
import { Whereabouts } from '@/components/Whereabouts'
import { KindIcon } from '@/components/PlaceKind'
import { recordRecentBox } from '@/lib/search'
import { runWrite } from '@/lib/writes'
import { takeUnusedCode, writeBatch, writeEntity, deleteEntity, restoreBox } from '@/replica/db'
import { useReplicaList, useReplicaRow } from '@/replica/hooks'
import { generateCode, isValidCode, normalizeCode, validateItem } from '@/replica/validation'
import type { BoxRow, CodeRow, ItemRow, LocationRow, PhotoRow, SectionRow } from '@/replica/types'
import { saveEntityPhoto, usePhotoUrl, type StoredPhoto } from '@/lib/photos'
import { namePending, useNameLookup } from '@/lib/autoname'
import { EntityIcon } from '@/lib/icons'
import { boxCode } from '@/lib/paths'
import { LookupError, lookupBarcode, validBarcode } from '@/lib/lookup'
import { PhotoField } from '@/components/PhotoField'
import { Scanner } from '@/components/Scanner'
import { parsePayload } from '@/lib/scan'
import { Card, CardText, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Field, FormActions, FormError, inputClass } from '@/components/forms'
import { QrImage } from '@/components/QrImage'
import { BoxForm } from '@/components/BoxForm'
import { tileIconPath, quantityStep, parseQuantity, readViewMode, writeViewMode, type BoxViewMode } from '@/lib/boxview'
import { Sheet } from '@/components/Sheet'
import { Confirm } from '@/components/Confirm'
import { AddItems } from '@/components/AddItems'
import { TakeItems } from '@/components/TakeItems'
import { FREEZER_KINDS, ITEM_TYPES, SEASONS, boxItemType, itemItemType, type ItemType } from '@/lib/itemtypes'
import { Empty } from '@/components/Empty'

function PhotoHero({ photoId }: { photoId: string }) {
  const url = usePhotoUrl(photoId)
  if (!url) return null
  return <img src={url} alt="" data-testid="photo-image" className="mt-5 h-44 w-full lg:mt-0 lg:h-64 rounded-[20px] border border-white/10 object-cover" />
}

function PhotoThumb({ sha }: { sha: string }) {
  const url = usePhotoUrl(sha)
  if (!url) return null
  return <img src={url} alt="" data-testid="item-photo" className="size-11 shrink-0 rounded-xl border border-white/10 object-cover" />
}

// F10-04: says why the code is not known and what to do next.
function UnknownCode({ code, unrelated = false }: { code: string; unrelated?: boolean }) {
  const t = useT()
  const online = useOnline()
  const navigate = useNavigate()
  const [typing, setTyping] = useState(false)
  const [manual, setManual] = useState('')
  const [error, setError] = useState('')

  function open(event: FormEvent) {
    event.preventDefault()
    const typed = normalizeCode(manual)
    const uriLike = /^[a-z][a-z\d+.-]*:/i.test(manual.trim())
    const codeLike = /^[A-Z0-9ÄÖÜẞ-]+$/i.test(manual.trim())
    const next = uriLike ? parsePayload(manual) : parsePayload(manual) ?? (codeLike && isValidCode(typed) ? typed : null)
    if (!next) {
      const value = manual.trim()
      if (!/^[A-Z0-9-]+$/i.test(value)) {
        void navigate({ to: '/b/$code', params: { code: '-' }, search: { payload: value } })
      } else setError(t('validation.code'))
      return
    }
    void navigate({ to: '/b/$code', params: { code: next }, search: { payload: undefined } })
  }

  return (
    <section className="px-5 pb-28 pt-6">
      <Card className="p-5" data-testid="unknown-code" role="alert">
        <CardTitle>{unrelated || online ? t('codes.unknown') : t('codes.offlineUnknown')}</CardTitle>
        <CardText className="code mt-2">{code}</CardText>
        <CardText className="mt-3" data-testid="unknown-why">{t(unrelated || online ? 'codes.unknownWhy' : 'codes.offlineWhy')}</CardText>
      </Card>
      <Link to="/scan" className="cta mt-5" data-testid="unknown-scan"><ScanLine size={17} /> {t('scan.again')}</Link>
      {typing ? (
        <form onSubmit={open} className="mt-3" data-testid="unknown-manual">
          <div className="flex gap-2">
            <input autoFocus className={inputClass} value={manual} onChange={(event) => { setManual(event.target.value); setError('') }}
              placeholder={t('scan.manual')} aria-label={t('scan.manual')} />
            <Button type="submit">{t('scan.manualSubmit')}</Button>
          </div>
          <FormError>{error}</FormError>
        </form>
      ) : (
        <Button variant="outline" className="mt-3 w-full" data-testid="unknown-type" onClick={() => setTyping(true)}>
          <Keyboard size={15} /> {t('scan.manual')}
        </Button>
      )}
      <Link to="/search" data-testid="unknown-search"
        className="mt-3 flex min-h-11 w-full items-center justify-center gap-2 rounded-full border border-white/[.12] bg-secondary px-5 text-sm font-semibold">
        <Search size={15} /> {t('codes.search')}
      </Link>
    </section>
  )
}

// F23: tiles use only the app palette (index.css): dark surface, lime icon, off-white label.
function tileSurface(): string {
  return 'bg-secondary border border-white/[.08]'
}

function PendingName({ item }: { item: ItemRow }) {
  const t = useT()
  const lookup = useNameLookup(item.barcode)
  if (!lookup || lookup.state === 'pending') return <>{t('items.namePending')}</>
  return (
    <span className="block" data-testid="barcode-name-status">
      <span className="code">{item.barcode}</span>
      <span className="mt-1 block text-[11px] font-normal text-muted-foreground">{t(lookup.state === 'not_found' ? 'barcode.notFound' : 'barcode.unavailable')} {t('items.nameEdit')}</span>
    </span>
  )
}

// Item icon as a CSS mask: an <img> does not inherit currentColor, so the icon would stay black.
function ItemIcon({ item, boxType, className, testId }: { item: ItemRow; boxType: ItemType | null; className: string; testId?: string }) {
  const url = `url(${tileIconPath(item, boxType)})`
  return (
    <span aria-hidden="true" data-testid={testId} className={className}
      style={{ maskImage: url, WebkitMaskImage: url, maskSize: 'contain', WebkitMaskSize: 'contain', maskRepeat: 'no-repeat', WebkitMaskRepeat: 'no-repeat', maskPosition: 'center', WebkitMaskPosition: 'center' }} />
  )
}

// Editable quantity: +/- use the unit step; typing saves on blur or Enter.
function QuantityField({ item, locale, onCommit }: { item: ItemRow; locale: string; onCommit: (value: string) => void }) {
  const t = useT()
  const unit = item.unit === 'pcs' ? t('unit.pcs') : item.unit === 'pack' ? t('unit.pack') : item.unit
  return (
    <label className="code flex w-12 flex-col items-center text-[11px] leading-tight text-primary">
      <input type="text" inputMode="decimal" aria-label={t('items.quantity')} data-testid="item-quantity" defaultValue={item.quantity.toLocaleString(locale === 'de' ? 'de-DE' : 'en-GB')}
        onBlur={(e) => onCommit(e.currentTarget.value)}
        onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur() }}
        className="-my-2 h-11 w-12 rounded-md bg-transparent text-center text-[13px] font-semibold text-primary focus:bg-secondary focus:outline-none" />
      <span className="text-[9px] text-muted-foreground">{unit}</span>
    </label>
  )
}

export function BoxView({ id, code, unknownPayload }: { id?: string; code?: string; unknownPayload?: string }) {
  const t = useT()
  const codes = useReplicaList<CodeRow>('code', false)
  const matchedCode = code ? codes.find((row) => row.code === code) : undefined
  const boxId = id ?? matchedCode?.box_id

  if (unknownPayload) return <UnknownCode key={unknownPayload} code={unknownPayload} unrelated />
  if (code && !matchedCode && !isValidCode(code)) return <UnknownCode key={code} code={code} unrelated />
  if (!boxId) {
    return (
      <section className="px-5 pb-28 pt-6" data-testid="create-box-sheet">
        <Link to="/scan" className="mb-5 inline-flex min-h-11 items-center gap-2 text-[12px] text-muted-foreground"><ArrowLeft size={15} /> {t('scan.again')}</Link>
        <h1 className="display-title">{t('scan.createBox')}<span className="text-primary">.</span></h1>
        <p className="mt-2 text-[13px] text-muted-foreground">{t(matchedCode ? 'scan.unused' : 'scan.unknownCreate')}</p>
        <p className="code mt-3 inline-block rounded-full border border-white/[.12] px-3 py-1.5 text-primary">{matchedCode?.code ?? code}</p>
        <Card className="mt-5 p-5"><BoxForm key={code} codeId={matchedCode?.id} initialCode={matchedCode ? undefined : code} /></Card>
      </section>
    )
  }
  return <BoxDetail id={boxId} code={matchedCode} />
}

function BoxDetail({ id, code }: { id: string; code?: CodeRow }) {
  const t = useT()
  const locale = useLocale()
  const online = useOnline()
  const box = useReplicaRow<BoxRow>('box', id)
  const items = useReplicaList<ItemRow>('item')
  const codes = useReplicaList<CodeRow>('code', false)
  const boxes = useReplicaList<BoxRow>('box', false)
  const sections = useReplicaList<SectionRow>('section', false)
  const storedLocations = useReplicaList<LocationRow>('location', false)
  const locations = useMemo(() => withShelfLayout(storedLocations), [storedLocations])
  const photos = useReplicaList<PhotoRow>('photo')
  useEffect(() => { recordRecentBox(id) }, [id])
  // F23-01: list or tiles, per device.
  const [viewMode, setViewModeState] = useState<BoxViewMode>(() => readViewMode(typeof window === 'undefined' ? null : window.localStorage))
  function setViewMode(mode: BoxViewMode) {
    setViewModeState(mode)
    writeViewMode(typeof window === 'undefined' ? null : window.localStorage, mode)
  }

  const [editing, setEditing] = useState(false)
  const [itemId, setItemId] = useState<string | null>(null)
  const [editType, setEditType] = useState<ItemType | null>(null)
  const [formOpen, setFormOpen] = useState(false)
  const [name, setName] = useState('')
  const [quantity, setQuantity] = useState('1')
  const [unit, setUnit] = useState('pcs')
  const [expiry, setExpiry] = useState('')
  const [notes, setNotes] = useState('')
  const [barcode, setBarcode] = useState('')
  const [itemPhoto, setItemPhoto] = useState<StoredPhoto | null>(null)
  const [itemPhotoSha, setItemPhotoSha] = useState<string | null>(null)
  const [itemPhotoRemoved, setItemPhotoRemoved] = useState<string | undefined>()
  const [barcodeScan, setBarcodeScan] = useState(false)
  const [size, setSize] = useState('')
  const [person, setPerson] = useState('')
  const [season, setSeason] = useState('')
  const [tag, setTag] = useState('')
  const [compartment, setCompartment] = useState('')
  const [itemIcon, setItemIcon] = useState('')
  const [kind, setKind] = useState('')
  const [frozenOn, setFrozenOn] = useState('')
  const [opened, setOpened] = useState(false)
  const [adding, setAdding] = useState(false)
  const [taking, setTaking] = useState(false)
  // The compartment a new article starts in (from a compartment's own add button).
  const [addCompartment, setAddCompartment] = useState('')
  // F22-07: drag an item onto another compartment of the box.
  const [dragItem, setDragItem] = useState<string | null>(null)
  const [dropTarget, setDropTarget] = useState<string | null>(null)
  // F22-08: multiselect for moving several items to one compartment.
  const [selected, setSelected] = useState<string[]>([])
  const [selecting, setSelecting] = useState(false)
  const [deleteIds, setDeleteIds] = useState<string[]>([])
  const [added, setAdded] = useState<string[]>([])
  const [barcodeHint, setBarcodeHint] = useState('')
  const [pendingProduct, setPendingProduct] = useState<{ product_name: string } | null>(null)
  const [error, setError] = useState('')
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [confirmCode, setConfirmCode] = useState(false)
  const lookupRequest = useRef(0)
  const [lookupProduct, setLookupProduct] = useState<string | null>(null)

  if (!box) {
    return (
      <section className="px-5 pb-28 pt-10">
        <Link to="/boxes" className="flex min-h-11 items-center gap-2 text-xs text-muted-foreground"><ArrowLeft size={15} /> {t('boxes.all')}</Link>
        <Card className="mt-5 p-5"><CardTitle>{t('boxes.unknown')}</CardTitle></Card>
      </section>
    )
  }

  const section = sections.find((row) => row.id === box.section_id)
  const path = locationPath(box.location_id, locations)
  const here = locations.find((row) => row.id === box.location_id && !row.deleted_at)
  const spot = planSpot(box.location_id, locations)
  const boxItems = items.filter((item) => item.box_id === id).sort((a, b) => a.sort - b.sort)
  const labelCode = boxCode(codes, id)
  const currentCode = code ?? labelCode

  const boxType = boxItemType(box, sections)
  const type = formOpen ? editType : boxType

  function startItem(item: ItemRow) {
    lookupRequest.current++
    setLookupProduct(null)
    setFormOpen(true)
    setEditType(itemItemType(item, boxType))
    setItemId(item.id ?? null)
    setName(item.name ?? '')
    setQuantity(String(item.quantity ?? 1))
    setUnit(item.unit ?? 'pcs')
    setExpiry(item.expiry ?? '')
    setNotes(item.notes ?? '')
    setBarcode(item.barcode ?? '')
    setItemPhoto(null)
    setItemPhotoSha(item.photo_id ?? null)
    setItemPhotoRemoved(undefined)
    setBarcodeScan(false)
    setSize(item.size)
    setPerson(item.person)
    setSeason(item.season)
    setTag(item.tag)
    setCompartment(item.compartment ?? '')
    setItemIcon(item.icon ?? '')
    setKind(item.kind)
    setFrozenOn(item.frozen_on ?? '')
    setOpened(item.opened)
    setBarcodeHint('')
    setPendingProduct(null)
    setError('')
  }

  async function runLookup(code: string) {
    const request = ++lookupRequest.current
    const openedItem = itemId
    setBarcode(code)
    setLookupProduct(null)
    setPendingProduct(null)
    if (!online) { setBarcodeHint(t('barcode.offline')); return }
    if (!validBarcode(code)) { setBarcodeHint(''); return }
    try {
      const product = await lookupBarcode(code)
      if (request !== lookupRequest.current || openedItem !== itemId) return
      const found = [...product.product_name.trim()].slice(0, 80).join('')
      if (!name.trim() || (openedItem && namePending({ name, barcode: code }))) {
        setName(found)
        setLookupProduct(found || null)
        setBarcodeHint(t('barcode.found', { name: found }))
      } else if (name.trim() !== found) {
        setPendingProduct({ product_name: found })
        setBarcodeHint('')
      } else {
        setLookupProduct(found || null)
        setBarcodeHint(t('barcode.found', { name: found }))
      }
    } catch (cause) {
      if (request !== lookupRequest.current || openedItem !== itemId) return
      setBarcodeHint(cause instanceof LookupError
        ? t(cause.code === 'not_found' ? 'barcode.notFound' : cause.code === 'invalid' ? 'barcode.invalid' : cause.code === 'rate_limited' ? 'barcode.rateLimited' : 'barcode.unavailable')
        : t('barcode.unavailable'))
    }
  }

  // F22-07: moves an item to another compartment ('' = none) of the same box.
  async function moveToCompartment(item: ItemRow, target: string) {
    if ((item.compartment ?? '') === target) return
    const message = await runWrite(() => writeEntity('item', { compartment: target }, item.id))
    if (message) setError(message)
  }

  async function saveItem(event: FormEvent) {
    event.preventDefault()
    lookupRequest.current++
    const current = itemId ? items.find((item) => item.id === itemId) : undefined
    const productName = lookupProduct ?? (current?.barcode === (barcode.trim() || null) ? current.product_name : null)
    const payload = {
      box_id: id, name: name.trim(), quantity: Number(quantity) || 0, unit,
      expiry: expiry || null, barcode: barcode.trim() || null,
      product_name: productName, notes,
      photo_id: itemPhoto?.id ?? (itemPhotoRemoved ? null : itemPhotoSha),
      size: size.trim(), person: person.trim(), season, tag: tag.trim(), kind, compartment, frozen_on: frozenOn || null, opened, item_type: editType ?? '', icon: itemIcon,
      sort: itemId ? (items.find((item) => item.id === itemId)?.sort ?? boxItems.length) : boxItems.length,
    }
    const problem = validateItem(payload, items, itemId ?? '')
    if (problem) { setError(t(problem)); return }
    const message = await runWrite(async () => {
      const savedId = await writeEntity('item', payload, itemId ?? undefined)
      if (itemPhoto) await saveEntityPhoto('item', savedId, itemPhoto)
      else if (itemPhotoRemoved && itemId) await saveEntityPhoto('item', itemId, null, itemPhotoRemoved)
    })
    if (message) { setError(message); return }
    setFormOpen(false)
    setItemId(null)
    setName('')
    setQuantity('1')
    setUnit('pcs')
    setExpiry('')
    setNotes('')
    setBarcode('')
    setBarcodeHint('')
    setPendingProduct(null)
    setLookupProduct(null)
    setBarcodeScan(false)
  }

  async function step(item: ItemRow, direction: -1 | 1) {
    await runWrite(() => writeEntity('item', { quantity: Math.max(0, item.quantity + direction * quantityStep(item.unit)) }, item.id))
  }

  // Typed quantity: saved on blur or Enter when it is a valid number and changed.
  async function commitQuantity(item: ItemRow, value: string) {
    const next = parseQuantity(value)
    if (next === null) return
    if (next === item.quantity) return
    await runWrite(() => writeEntity('item', { quantity: next }, item.id))
  }

  async function moveItem(item: ItemRow, target: string) {
    if (!target) return
    await runWrite(() => writeEntity('item', { box_id: target }, item.id))
    setFormOpen(false)
  }

  async function reorder(item: ItemRow, direction: -1 | 1) {
    const index = boxItems.findIndex((row) => row.id === item.id)
    const other = boxItems[index + direction]
    if (!other) return
    await runWrite(() => writeBatch([
      { entity: 'item', id: item.id, payload: { ...item, sort: other.sort } },
      { entity: 'item', id: other.id, payload: { ...other, sort: item.sort } },
    ]))
  }

  async function replaceCode() {
    const currentCode = labelCode
    if (!currentCode) return
    const stock = await takeUnusedCode()
    const code = stock?.code ?? generateCode()
    await runWrite(() => writeBatch([
      { entity: 'code', id: currentCode.id, payload: { ...currentCode, retired_at: new Date().toISOString() } },
      stock
        ? { entity: 'code', id: stock.id, payload: { code, box_id: id, retired_at: null } }
        : { entity: 'code', payload: { code, box_id: id, created_at: new Date().toISOString() } },
    ]))
    setConfirmCode(false)
  }

  const compartmentNames = parseCompartments(box?.compartments)
  const extras = (item: ItemRow) => [
    item.compartment, item.size, item.person, item.season && t(`season.${item.season}` as MessageKey), item.tag,
    item.kind && t(`kind.${item.kind}` as MessageKey), item.opened && t('items.opened'),
  ].filter(Boolean).join(' · ')
  const editItem = itemId ? boxItems.find((item) => item.id === itemId) : undefined
  // F22-07: touch drag. HTML5 drag events never fire on a touch screen, so the
  // grip drives the move with pointer events and elementFromPoint hit testing.
  const groupAt = (x: number, y: number): string | null => {
    const group = (document.elementFromPoint(x, y) as HTMLElement | null)?.closest('[data-compartment]') as HTMLElement | null
    return group ? group.dataset.compartment ?? '' : null
  }
  const startTouchDrag = (event: React.PointerEvent<HTMLElement>, item: ItemRow) => {
    if (event.pointerType === 'mouse') return
    event.preventDefault()
    const grip = event.currentTarget
    grip.setPointerCapture(event.pointerId)
    setDragItem(item.id)
    const move = (moved: PointerEvent) => setDropTarget(groupAt(moved.clientX, moved.clientY))
    const end = (ended: PointerEvent) => {
      grip.removeEventListener('pointermove', move)
      grip.removeEventListener('pointerup', end)
      grip.removeEventListener('pointercancel', end)
      const name = groupAt(ended.clientX, ended.clientY)
      setDragItem(null)
      setDropTarget(null)
      if (name !== null) void moveToCompartment(item, name)
    }
    grip.addEventListener('pointermove', move)
    grip.addEventListener('pointerup', end)
    grip.addEventListener('pointercancel', end)
  }

  const toggle = (itemId: string) => setSelected((list) => list.includes(itemId) ? list.filter((x) => x !== itemId) : [...list, itemId])
  const renderItem = (item: ItemRow) => {
    const level = expiryLevel(item.expiry)
    const picked = selected.includes(item.id)
    return (
      <div key={item.id} draggable={compartmentNames.length > 0 && !selecting} onDragStart={() => setDragItem(item.id)} onDragEnd={() => { setDragItem(null); setDropTarget(null) }}
        className={`flex items-center gap-2 py-2 pl-3 pr-1.5 ${picked ? 'bg-primary/[.08]' : added.includes(item.id) ? 'bg-primary/[.07]' : ''} ${dragItem === item.id ? 'opacity-40' : ''}`} data-testid="item-row" data-new={added.includes(item.id) || undefined}>
              {selecting && (
                <input type="checkbox" data-testid="item-select" aria-label={t('items.select')} checked={picked} onChange={() => toggle(item.id)}
                  className="size-11 shrink-0 cursor-pointer appearance-none rounded-[14px] border-[12px] border-transparent bg-white/15 bg-clip-padding checked:bg-primary" />
              )}
              <button aria-label={t('items.edit')} onClick={() => selecting ? toggle(item.id) : startItem(item)} className="flex min-h-11 min-w-0 flex-1 items-center gap-3 text-left">
                {item.photo_id ? <PhotoThumb sha={item.photo_id} /> : <ItemIcon item={item} boxType={boxType} className="size-8 shrink-0 bg-primary" />}
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-2">
                    {level !== 'none' && (
                      <span data-testid={`expiry-dot-${item.id}`} aria-label={level === 'expired' ? t('expiry.expired') : t('expiry.soon')}
                        className={`size-2 shrink-0 rounded-full ${level === 'expired' ? 'bg-destructive' : 'bg-warning'}`} />
                    )}
                    <span className="line-clamp-2 min-w-0 break-words hyphens-auto text-[13px] font-semibold" data-testid="item-name">{namePending(item) ? <PendingName item={item} /> : item.name}</span>
                  </span>
                  {(extras(item) || item.expiry) && (
                    <span className="mt-0.5 block truncate text-[11px] text-muted-foreground">
                      {extras(item) && <span data-testid="item-extras">{extras(item)}</span>}
                      {extras(item) && item.expiry ? ' · ' : ''}
                      {item.expiry && <span className={`code ${level === 'expired' ? 'text-destructive' : level === 'warning' ? 'text-warning' : ''}`}>{formatExpiry(item.expiry, locale)}</span>}
                    </span>
                  )}
                </span>
              </button>
              {selecting && compartmentNames.length > 0 ? (
                <span role="button" tabIndex={-1} data-testid="item-grip" aria-label={t('items.drag')} onPointerDown={(e) => startTouchDrag(e, item)}
                  className="flex size-11 shrink-0 cursor-grab touch-none items-center justify-center text-muted-foreground"><GripVertical size={18} /></span>
              ) : !selecting && (
                <div className="flex shrink-0 items-center rounded-full bg-white/[.04]">
                  <button aria-label={t('items.stepDown')} onClick={() => void step(item, -1)} className="flex size-11 items-center justify-center rounded-full text-muted-foreground"><Minus size={15} /></button>
                  <QuantityField key={`${item.id}-${item.quantity}`} item={item} locale={locale} onCommit={(value) => void commitQuantity(item, value)} />
                  <button aria-label={t('items.stepUp')} onClick={() => void step(item, 1)} className="flex size-11 items-center justify-center rounded-full text-muted-foreground"><Plus size={15} /></button>
                </div>
              )}
            </div>
    )
  }

  // F23-02: a tile is one item: icon, name, quantity. Tap opens the item.
  const renderTiles = (rows: ItemRow[]) => (
    <ul className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4" data-testid="item-tiles">
      {rows.map((item) => (
        <li key={item.id}>
          <button type="button" onClick={() => startItem(item)} data-testid="item-tile"
            className={`flex h-full min-h-[148px] w-full flex-col items-center gap-2 rounded-2xl p-4 text-center text-foreground ${tileSurface()}`}>
            {/* A CSS mask, not <img>: an <img> does not inherit currentColor, so the icon would stay black. */}
            <ItemIcon item={item} boxType={boxType} className="size-12 bg-primary" testId="item-tile-icon" />
            <span className="line-clamp-2 flex min-h-[2.6em] items-center break-words text-[13px] font-semibold leading-tight">{namePending(item) ? <PendingName item={item} /> : item.name}</span>
            <span className="code text-[11px] text-muted-foreground">{t('items.qty', { quantity: item.quantity.toLocaleString(locale === 'de' ? 'de-DE' : 'en-GB'), unit: item.unit === 'pcs' ? t('unit.pcs') : item.unit === 'pack' ? t('unit.pack') : item.unit })}</span>
          </button>
        </li>
      ))}
    </ul>
  )

  return (
    <section className="page-wide flex flex-col px-5 pb-32 pt-6 lg:grid lg:grid-cols-[minmax(0,1fr)_340px] lg:items-start lg:gap-x-10">
      <div className="order-1 lg:col-start-1 lg:row-start-1">
      <div className="flex items-center justify-between">
        <Link to="/boxes" className="flex min-h-11 items-center gap-2 text-xs text-muted-foreground"><ArrowLeft size={15} /> {t('boxes.all')}</Link>
        {box.deleted_at && <Badge variant="offline">{t('boxes.deleted')}</Badge>}
      </div>
      <div className="mt-5 flex flex-wrap items-center gap-2">
        {section && <Badge variant={section.archived_at ? 'mute' : 'primary'}>{section.name}{section.archived_at ? ` · ${t('boxes.archived')}` : ''}</Badge>}
        {box.icon && <span data-testid="box-icon" className="flex size-8 items-center justify-center rounded-full bg-primary/10 text-primary"><EntityIcon name={box.icon} size={15} /></span>}
        {currentCode && <span className="code rounded-full border border-white/[.12] px-3 py-1.5 text-muted-foreground">{currentCode.code}</span>}
        {currentCode?.retired_at && <Badge variant="offline">{t('codes.old')}</Badge>}
      </div>
      <div className="mt-4 flex items-start justify-between gap-3">
        <h1 className="display-title min-w-0 break-words">{box.name || currentCode?.code || t('boxes.code')}<span className="text-primary">.</span></h1>
        {!box.deleted_at && (
          <button aria-label={t('boxes.edit')} onClick={() => setEditing(true)}
            className="mt-1 flex size-11 shrink-0 items-center justify-center rounded-full border border-white/[.12] text-muted-foreground">
            <Pencil size={17} />
          </button>
        )}
      </div>
      {path.length > 0 && (<>
        <p className="mt-3 flex items-center gap-1.5 text-[12px] text-muted-foreground">{here ? <KindIcon row={here} size={13} className="text-primary" /> : <MapPin size={13} className="shrink-0 text-primary" />}{path.join(' / ')}
          {spot && <Link to="/plan/$id" params={{ id: spot.plan }} search={{ at: spot.block }} data-testid="box-plan" className="ml-1 inline-flex min-h-11 min-w-11 shrink-0 items-center font-semibold text-primary underline underline-offset-2">{t('plan.show')}</Link>}</p>
          <Whereabouts locationId={box.location_id} locations={locations} boxes={boxes} boxId={box.id} />
      </>)}
      {box.notes && <p className="mt-3 text-[12px] leading-relaxed text-muted-foreground">{box.notes}</p>}
      {box.deleted_at && Date.now() - Date.parse(box.deleted_at) < 90 * 86_400_000 && (
        <Button className="cta mt-4" onClick={() => void runWrite(() => restoreBox(id))}>{t('boxes.restore')}</Button>
      )}
      </div>

      <div className="order-3 lg:col-start-1 lg:row-start-2">
      <div className="mt-7">
        <h2 className="font-display text-lg font-bold tracking-[-.04em]">{t('items.title')} <span className="text-muted-foreground">{boxItems.length}</span></h2>
        <div className="mt-3 grid grid-cols-2 gap-2">
          <Button data-tour="item-add" onClick={() => { setError(''); setAddCompartment(''); setAdding(true) }}><Plus size={16} />{t('items.add')}</Button>
          <Button variant="outline" data-testid="take-items" onClick={() => { setError(''); setTaking(true) }}><Minus size={16} />{t('shopping.title')}</Button>
        </div>
      </div>
      <div className="mt-3 flex items-center justify-between gap-2">
        <div role="group" aria-label={t('items.viewLabel')} className="flex rounded-full border border-white/[.12] p-0.5">
          {(['list', 'tiles'] as const).map((mode) => (
            <button key={mode} type="button" aria-pressed={viewMode === mode} data-testid={`view-${mode}`}
              onClick={() => setViewMode(mode)}
              className={`min-h-11 rounded-full px-4 text-[12px] font-semibold ${viewMode === mode ? 'bg-primary text-primary-foreground' : 'text-muted-foreground'}`}>
              {mode === 'list' ? t('items.viewList') : t('items.viewTiles')}
            </button>
          ))}
        </div>
        {boxItems.length > 0 && (
          <button type="button" data-testid="select-mode" aria-pressed={selecting} onClick={() => { setSelecting(!selecting); setSelected([]) }}
            className={`min-h-11 rounded-full border px-4 text-[12px] font-semibold ${selecting ? 'border-primary text-primary' : 'border-white/[.12] text-muted-foreground'}`}>
            {selecting ? t('items.selectDone') : t('items.selectMode')}
          </button>
        )}
      </div>
      {boxItems.length === 0 && <Card className="mt-3 overflow-hidden"><Empty icon="addItem" text={t('items.empty')} className="p-4" /></Card>}
      {compartmentNames.length === 0 ? (
        viewMode === 'tiles' ? renderTiles(boxItems) : (
        <Card className="mt-3 divide-y divide-white/[.06] overflow-hidden">
          {boxItems.map(renderItem)}
        </Card>
        )
      ) : (
        <div className="mt-3 flex flex-col gap-2" data-testid="compartment-groups">
          {[...compartmentNames, ''].map((name) => {
            const rows = boxItems.filter((item) => (item.compartment ?? '') === name)
            if (name === '' && rows.length === 0) return null
            const title = name || t('items.compartmentNone')
            return (
              <details key={name || 'none'} open data-testid="compartment-group" data-compartment={name}
                onDragOver={(e) => { if (dragItem) { e.preventDefault(); setDropTarget(name) } }}
                onDragLeave={() => setDropTarget((current) => current === name ? null : current)}
                onDrop={(e) => {
                  e.preventDefault()
                  const moved = boxItems.find((item) => item.id === dragItem)
                  setDropTarget(null); setDragItem(null)
                  if (moved) void moveToCompartment(moved, name)
                }}
                className={`group overflow-hidden rounded-2xl border bg-card ${dropTarget === name ? 'border-primary' : 'border-white/[.08]'}`}>
                <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 text-[13px] font-semibold">
                  <span className="flex items-center gap-2"><ChevronDown size={15} className="transition-transform group-open:rotate-180" />{title}</span>
                  <span className="code text-[11px] text-muted-foreground">{rows.length}</span>
                </summary>
                <div className="divide-y divide-white/[.06] border-t border-white/[.06]">
                  {rows.length === 0 ? (
                    <div className="flex items-center justify-between gap-3 p-4">
                      <p className="text-[12px] text-muted-foreground">{t('items.empty')}</p>
                      {name && (
                        <button type="button" data-testid="compartment-add-item" aria-label={`${t('items.add')}: ${name}`} onClick={() => { setError(''); setAddCompartment(name); setAdding(true) }}
                          className="flex min-h-11 items-center gap-1 rounded-full border border-white/[.12] px-3 text-[12px] font-semibold text-primary">
                          <Plus size={14} />{t('items.add')}
                        </button>
                      )}
                    </div>
                  ) : viewMode === 'tiles' ? renderTiles(rows) : rows.map(renderItem)}
                </div>
              </details>
            )
          })}
        </div>
      )}
      {selecting && (
        <div role="region" aria-label={t('items.selection')} data-testid="selection-bar"
          className="sticky bottom-24 z-10 mt-4 grid grid-cols-2 items-center gap-2 rounded-2xl border border-primary/40 bg-secondary p-3 shadow-lg lg:bottom-4 [&>*]:col-span-2 [&>select]:w-full">
          <span className="col-span-2 text-[13px] font-semibold" data-testid="selection-count">{t('items.selected', { count: selected.length })}</span>
          {selected.length > 0 && compartmentNames.length > 0 && (
            <select aria-label={t('items.moveSelected')} data-testid="selection-move" value="" className="min-h-11 max-w-full rounded-full border border-white/[.12] bg-secondary px-3 text-[12px]"
              onChange={async (e) => {
                const target = e.target.value
                if (!target) return
                for (const itemId of selected) {
                  const item = boxItems.find((row) => row.id === itemId)
                  if (item) await moveToCompartment(item, target === '__none' ? '' : target)
                }
                setSelected([])
              }}>
              <option value="">{t('items.moveSelected')}</option>
              <option value="__none">{t('items.compartmentNone')}</option>
              {compartmentNames.map((name) => <option key={name} value={name}>{name}</option>)}
            </select>
          )}
          {selected.length > 0 && (
            <select aria-label={t('items.move')} data-testid="selection-box" value="" className="min-h-11 max-w-full rounded-full border border-white/[.12] bg-secondary px-3 text-[12px]"
              onChange={async (e) => {
                const target = e.target.value
                if (!target) return
                await runWrite(() => writeBatch(selected.map((itemId) => ({ entity: 'item' as const, id: itemId, payload: { box_id: target } }))))
                setSelected([])
              }}>
              <option value="">{t('items.move')}</option>
              {boxes.filter((row) => !row.deleted_at && row.id !== id).map((row) => (
                <option key={row.id} value={row.id}>{row.name || boxCode(codes, row.id)?.code || row.id}</option>
              ))}
            </select>
          )}
          {selected.length > 0 && (
            <button type="button" data-testid="selection-delete" aria-label={t('items.delete')} onClick={() => setDeleteIds(selected)}
              className="flex min-h-11 items-center justify-center gap-2 rounded-full border border-destructive/40 px-4 text-[12px] font-semibold text-destructive"><Trash2 size={15} />{t('items.delete')}</button>
          )}
        </div>
      )}
      <FormError>{!formOpen ? error : ''}</FormError>
      </div>

      <aside className="contents lg:col-start-2 lg:row-span-2 lg:row-start-1 lg:block">
      {box.photo_id && <div className="order-2"><PhotoHero photoId={box.photo_id} /></div>}
      <div className="order-4">
      {currentCode && (
        <>
          <h2 className="mt-8 font-display text-lg font-bold tracking-[-.04em]">{t('boxes.label')}</h2>
          <Card className="mt-3 flex items-center gap-4 p-4">
            <div className="shrink-0"><QrImage code={(labelCode ?? currentCode).code} url={`${location.origin}/b/${(labelCode ?? currentCode).code}`} size={96} /></div>
            <div className="flex min-w-0 flex-1 flex-col gap-2">
              <Link to="/boxes/$id/print" params={{ id }} data-tour="box-print" className="flex min-h-11 items-center justify-center gap-2 rounded-full border border-white/[.12] px-4 text-[12px] font-semibold">
                <Printer size={15} />{t('action.print')}
              </Link>
              <Button variant="outline" onClick={() => setConfirmCode(true)}><RefreshCw size={14} />{t('codes.replace')}</Button>
            </div>
          </Card>
        </>
      )}
      {confirmCode && (
        <Card className="mt-3 p-4 text-[12px]">
          <p>{t('codes.replaceConfirm')}</p>
          <div className="mt-3 flex gap-2">
            <Button className="flex-1" onClick={() => void replaceCode()}>{t('codes.replace')}</Button>
            <Button variant="outline" onClick={() => setConfirmCode(false)}>{t('items.cancel')}</Button>
          </div>
        </Card>
      )}

      {confirmDelete && !box.deleted_at && (
        <Confirm title={t('boxes.deleteTitle')} note={t('boxes.deleteConfirm')} action={t('boxes.delete')} onCancel={() => setConfirmDelete(false)}
          onConfirm={() => { void runWrite(() => deleteEntity('box', id)); setConfirmDelete(false) }} />
      )}
      {!box.deleted_at && (
        <button className="mt-6 flex min-h-11 items-center gap-2 text-[12px] text-destructive" onClick={() => setConfirmDelete(true)}><Trash2 size={14} />{t('boxes.delete')}</button>
      )}
      </div>
      </aside>

      {editing && (
        <Sheet title={t('boxes.edit')} onClose={() => setEditing(false)} testId="box-sheet">
          <BoxForm box={box} onDone={() => setEditing(false)} />
        </Sheet>
      )}

      {adding && (
        <AddItems box={box} type={boxType} compartment={addCompartment} onClose={(ids) => { setAdded(ids); setAdding(false) }} />
      )}

      {taking && <TakeItems box={box} onClose={() => setTaking(false)} />}

      {deleteIds.length > 0 && (
        <Sheet title={t('items.deleteConfirm')} onClose={() => setDeleteIds([])} testId="item-delete">
          <p className="text-[13px] font-semibold">{deleteIds.map((x) => { const row = boxItems.find((item) => item.id === x); return row ? (namePending(row) ? row.barcode : row.name) : '' }).join(', ')}</p>
          <div className="mt-4 flex gap-2">
            <Button className="flex-1 bg-destructive text-white hover:bg-destructive/90" data-testid="item-delete-confirm"
              onClick={() => { const ids = deleteIds; void runWrite(() => writeBatch(ids.map((x) => ({ entity: 'item' as const, id: x, op: 'delete' as const, payload: {} })))); setDeleteIds([]); setSelected([]); setSelecting(false) }}>{t('items.delete')}</Button>
            <Button variant="outline" onClick={() => setDeleteIds([])}>{t('items.cancel')}</Button>
          </div>
        </Sheet>
      )}

      {formOpen && (
        <Sheet title={t('items.edit')} onClose={() => setFormOpen(false)} testId="item-sheet">
          <form onSubmit={(event) => void saveItem(event)}>
            <div className="mb-4 flex flex-wrap gap-2" role="group" aria-label={t('sections.itemType')}>
              {ITEM_TYPES.map((value) => (
                <button key={value} type="button" data-testid={`item-type-${value}`} aria-pressed={editType === value} onClick={() => setEditType(value)}
                  className={`min-h-11 rounded-full border px-3 text-[12px] font-semibold ${editType === value ? 'border-primary bg-primary text-primary-foreground' : 'border-white/[.12] text-muted-foreground'}`}>
                  {t(`itemType.${value}` as MessageKey)}
                </button>
              ))}
            </div>
            <Field label={t('items.name')}><input className={inputClass} value={name} onChange={(e) => { lookupRequest.current++; setName(e.target.value); setPendingProduct(null) }} maxLength={80} /></Field>
            <IconPicker value={itemIcon} preview={tileIconPath({ name, item_type: editType ?? '', icon: itemIcon }, boxType)} onChange={setItemIcon} />
            <div className="mt-4 flex gap-2">
              <div className="flex-1"><Field label={t('items.quantity')}><input className={inputClass} type="number" inputMode="decimal" step="any" min="0" value={quantity} onChange={(e) => setQuantity(e.target.value)} /></Field></div>
              <div className="flex-1">
                <Field label={t('items.unit')}>
                  <select className={inputClass} value={unit} onChange={(e) => setUnit(e.target.value)}>
                    {[...new Set(['pcs', 'pack', 'g', 'kg', 'ml', 'l', unit])].map((value) => (
                      <option key={value} value={value}>{value === 'pcs' ? t('unit.pcs') : value === 'pack' ? t('unit.pack') : value}</option>
                    ))}
                  </select>
                </Field>
              </div>
            </div>
            <div className="mt-4"><Field label={t('items.expiry')}><input className={inputClass} type="date" value={expiry} onChange={(e) => setExpiry(e.target.value)} /></Field></div>
            {type === 'freezer' && (
              <div className="mt-4 flex gap-2">
                <div className="flex-1"><Field label={t('items.frozenOn')}><input className={inputClass} type="date" value={frozenOn} onChange={(e) => setFrozenOn(e.target.value)} /></Field></div>
                <div className="flex-1">
                  <Field label={t('items.kind')}>
                    <select className={inputClass} value={kind} onChange={(e) => setKind(e.target.value)}>
                      <option value="">–</option>
                      {FREEZER_KINDS.map(([value]) => <option key={value} value={value}>{t(`kind.${value}`)}</option>)}
                    </select>
                  </Field>
                </div>
              </div>
            )}
            {type === 'clothes' && (
              <>
                <div className="mt-4 flex gap-2">
                  <div className="flex-1"><Field label={t('items.size')}><input className={inputClass} value={size} onChange={(e) => setSize(e.target.value)} maxLength={40} /></Field></div>
                  <div className="flex-1"><Field label={t('items.person')}><input className={inputClass} value={person} onChange={(e) => setPerson(e.target.value)} maxLength={40} /></Field></div>
                </div>
                <div className="mt-4">
                  <Field label={t('items.season')}>
                    <select className={inputClass} value={season} onChange={(e) => setSeason(e.target.value)}>
                      <option value="">–</option>
                      {SEASONS.map((value) => <option key={value} value={value}>{t(`season.${value}`)}</option>)}
                    </select>
                  </Field>
                </div>
              </>
            )}
            {compartmentNames.length > 0 && (
              <div className="mt-4"><Field label={t('items.compartment')}>
                <select className={inputClass} value={compartment} data-testid="item-compartment" onChange={(e) => setCompartment(e.target.value)}>
                  <option value="">{t('items.compartmentNone')}</option>
                  {compartmentNames.map((name) => <option key={name} value={name}>{name}</option>)}
                </select>
              </Field></div>
            )}
            {type === 'things' && (
              <div className="mt-4"><Field label={t('items.tag')}><input className={inputClass} value={tag} onChange={(e) => setTag(e.target.value)} maxLength={40} /></Field></div>
            )}
            {type === 'supplies' && (
              <label className="mt-4 flex items-center gap-2 text-[13px]">
                <input type="checkbox" data-testid="opened" checked={opened} className="size-4 accent-[var(--primary)]" onChange={(e) => setOpened(e.target.checked)} />
                {t('items.opened')}
              </label>
            )}
            <div className="mt-4">
              <Field label={t('items.barcode')}>
                <input className={inputClass} inputMode="numeric" data-testid="barcode-input"
                  value={barcode} onChange={(e) => { lookupRequest.current++; setBarcode(e.target.value); setLookupProduct(null); setPendingProduct(null) }}
                  onBlur={() => { if (validBarcode(barcode)) void runLookup(barcode) }} />
              </Field>
            </div>
            <div className="mt-3 grid gap-2">
              <Button type="button" variant="outline" className="flex-1" data-testid="barcode-scan-toggle"
                onClick={() => setBarcodeScan(true)}><ScanBarcode size={15} />{t('barcode.scan')}</Button>
              <Button type="button" variant="outline" className="flex-1" data-testid="barcode-lookup"
                onClick={() => void runLookup(barcode)}>{t('barcode.lookup')}</Button>
            </div>
            <p data-testid="barcode-hint" className="mt-2 min-h-8 text-[11px] text-muted-foreground">{barcodeHint}</p>
            {pendingProduct && (
              <div className="mt-3 rounded-2xl border border-white/[.1] p-4 text-[12px]" data-testid="barcode-confirm">
                <p>{t('barcode.overwrite')} <span className="font-semibold">{pendingProduct.product_name}</span></p>
                <div className="mt-3 flex gap-2">
                  <Button type="button" className="flex-1" onClick={() => {
                    setName(pendingProduct.product_name)
                    setLookupProduct(pendingProduct.product_name || null)
                    setPendingProduct(null)
                    setBarcodeHint(t('barcode.found', { name: pendingProduct.product_name }))
                  }}>{t('barcode.overwriteYes')}</Button>
                  <Button type="button" variant="outline" onClick={() => setPendingProduct(null)}>{t('barcode.overwriteNo')}</Button>
                </div>
              </div>
            )}
            <div className="mt-4"><Field label={t('items.notes')}><textarea className={`${inputClass} h-20 py-3`} value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={2000} /></Field></div>
            <div className="mt-4">
              <PhotoField
                photoId={itemPhoto?.id ?? itemPhotoSha}
                unsavedSha={itemPhoto?.sha256}
                localOnly={itemPhoto ? true : photos.find((row) => row.id === itemPhotoSha)?.local_only}
                onChange={(photo, removedId) => {
                  setItemPhoto(photo)
                  setItemPhotoRemoved(removedId)
                  if (photo) setItemPhotoSha(photo.id)
                  else if (removedId) setItemPhotoSha(null)
                }}
              />
            </div>
            <FormError>{error}</FormError>
            <FormActions save={t('items.save')} cancel={t('items.cancel')} onCancel={() => setFormOpen(false)} />
          </form>
          {editItem && (
            <div className="mt-5 border-t border-white/[.08] pt-4">
              <select className={`${inputClass} text-muted-foreground`}
                aria-label={t('items.move')} value="" onChange={(event) => void moveItem(editItem, event.target.value)}>
                <option value="">{t('items.move')}</option>
                {boxes.filter((row) => !row.deleted_at && row.id !== id).map((row) => (
                  <option key={row.id} value={row.id}>{row.name || boxCode(codes, row.id)?.code || row.id}</option>
                ))}
              </select>
              <div className="mt-3 flex items-center gap-2">
                <Button type="button" variant="outline" aria-label={t('items.up')} onClick={() => void reorder(editItem, -1)}><ChevronUp size={15} /></Button>
                <Button type="button" variant="outline" aria-label={t('items.down')} onClick={() => void reorder(editItem, 1)}><ChevronDown size={15} /></Button>
                <button type="button" className="ml-auto flex min-h-11 items-center gap-2 text-[12px] text-destructive"
                  onClick={() => { void runWrite(() => deleteEntity('item', editItem.id)); setFormOpen(false) }}>
                  <Trash2 size={14} />{t('items.delete')}
                </button>
              </div>
            </div>
          )}
          {barcodeScan && (
            <Sheet title={t('barcode.scan')} onClose={() => setBarcodeScan(false)} testId="barcode-scanner">
              <Scanner mode="barcode" autoStart onDetected={(code) => { if (code) { setBarcodeScan(false); void runLookup(code) } }} />
            </Sheet>
          )}
        </Sheet>
      )}
    </section>
  )
}
