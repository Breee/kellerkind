import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Link } from '@tanstack/react-router'
import { ArrowLeft, ChevronDown, ChevronUp, MapPin, Minus, Pencil, Plus, Printer, RefreshCw, ScanBarcode, ScanLine, Trash2 } from 'lucide-react'
import { useLocale, useT } from '@/lib/i18n'
import { expiryLevel, formatExpiry } from '@/lib/expiry'
import { useOnline } from '@/lib/online'
import { locationPath } from '@/lib/paths'
import { recordRecentBox } from '@/lib/search'
import { runWrite } from '@/lib/writes'
import { takeUnusedCode, writeBatch, writeEntity, deleteEntity, restoreBox } from '@/replica/db'
import { useReplicaList, useReplicaRow } from '@/replica/hooks'
import { generateCode, validateItem } from '@/replica/validation'
import type { BoxRow, CodeRow, ItemRow, LocationRow, PhotoRow, SectionRow } from '@/replica/types'
import { saveEntityPhoto, usePhotoUrl, type StoredPhoto } from '@/lib/photos'
import { namePending } from '@/lib/autoname'
import { EntityIcon } from '@/lib/icons'
import { boxCode } from '@/lib/paths'
import { LookupError, lookupBarcode, validBarcode } from '@/lib/lookup'
import { PhotoField } from '@/components/PhotoField'
import { Scanner } from '@/components/Scanner'
import { Card, CardText, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Field, FormActions, FormError, inputClass } from '@/components/forms'
import { QrImage } from '@/components/QrImage'
import { BoxForm } from '@/components/BoxForm'
import { Sheet } from '@/components/Sheet'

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

export function BoxView({ id, code }: { id?: string; code?: string }) {
  const t = useT()
  const online = useOnline()
  const codes = useReplicaList<CodeRow>('code', false)
  const matchedCode = code ? codes.find((row) => row.code === code) : undefined
  const boxId = id ?? matchedCode?.box_id

  if (code && !matchedCode) {
    return (
      <section className="px-5 pb-28 pt-6">
        <Link to="/scan" className="mb-5 inline-flex items-center gap-2 text-[12px] text-muted-foreground"><ArrowLeft size={15} /> {t('scan.again')}</Link>
        <Card className="p-5" data-testid="unknown-code" role="alert">
          <CardTitle>{online ? t('codes.unknown') : t('codes.offlineUnknown')}</CardTitle>
          <CardText className="code mt-2">{code}</CardText>
        </Card>
      </section>
    )
  }
  if (!boxId) {
    return (
      <section className="px-5 pb-28 pt-6" data-testid="create-box-sheet">
        <Link to="/scan" className="mb-5 inline-flex items-center gap-2 text-[12px] text-muted-foreground"><ArrowLeft size={15} /> {t('scan.again')}</Link>
        <h1 className="display-title">{t('scan.createBox')}<span className="text-primary">.</span></h1>
        <p className="mt-2 text-[13px] text-muted-foreground">{t('scan.unused')}</p>
        <p className="code mt-3 inline-block rounded-full border border-white/[.12] px-3 py-1.5 text-primary">{matchedCode?.code}</p>
        <Card className="mt-5 p-5"><BoxForm codeId={matchedCode?.id} /></Card>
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
  const locations = useReplicaList<LocationRow>('location', false)
  const photos = useReplicaList<PhotoRow>('photo')
  useEffect(() => { recordRecentBox(id) }, [id])
  const [editing, setEditing] = useState(false)
  const [itemId, setItemId] = useState<string | null>(null)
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
  const [scanFirst, setScanFirst] = useState(false)
  const [manual, setManual] = useState(false)
  const nameInput = useRef<HTMLInputElement>(null)
  const [autoName, setAutoName] = useState(() => localStorage.getItem('kk.autoName') !== '0')
  const [scanMode, setScanMode] = useState(false)
  const [scanLog, setScanLog] = useState<string[]>([])
  const [deleteItem, setDeleteItem] = useState<ItemRow | null>(null)
  const [barcodeHint, setBarcodeHint] = useState('')
  const [pendingProduct, setPendingProduct] = useState<{ product_name: string } | null>(null)
  const [error, setError] = useState('')
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [confirmCode, setConfirmCode] = useState(false)

  if (!box) {
    return (
      <section className="px-5 pb-28 pt-10">
        <Link to="/boxes" className="flex items-center gap-2 text-xs text-muted-foreground"><ArrowLeft size={15} /> {t('boxes.all')}</Link>
        <Card className="mt-5 p-5"><CardTitle>{t('boxes.unknown')}</CardTitle></Card>
      </section>
    )
  }

  const section = sections.find((row) => row.id === box.section_id)
  const path = locationPath(box.location_id, locations)
  const boxItems = items.filter((item) => item.box_id === id).sort((a, b) => a.sort - b.sort)
  const labelCode = boxCode(codes, id)
  const currentCode = code ?? labelCode

  function startItem(item?: ItemRow) {
    setFormOpen(true)
    setItemId(item?.id ?? null)
    setName(item?.name ?? '')
    setQuantity(String(item?.quantity ?? 1))
    setUnit(item?.unit ?? 'pcs')
    setExpiry(item?.expiry ?? '')
    setNotes(item?.notes ?? '')
    setBarcode(item?.barcode ?? '')
    setItemPhoto(null)
    setItemPhotoSha(item?.photo_id ?? null)
    setItemPhotoRemoved(undefined)
    setBarcodeScan(false)
    const manualAdd = !item && localStorage.getItem('kk.addMode') === 'manual'
    setManual(manualAdd)
    setScanFirst(!item && !manualAdd)
    setBarcodeHint('')
    setPendingProduct(null)
    setError('')
  }

  async function runLookup(code: string) {
    setBarcode(code)
    setPendingProduct(null)
    if (!online) { setBarcodeHint(t('barcode.offline')); return }
    if (!validBarcode(code)) { setBarcodeHint(''); return }
    try {
      const product = await lookupBarcode(code)
      if (!name.trim()) {
        setName(product.product_name)
        setBarcodeHint(t('barcode.found', { name: product.product_name }))
      } else if (name.trim() !== product.product_name) {
        setPendingProduct(product)
        setBarcodeHint('')
      } else {
        setBarcodeHint(t('barcode.found', { name: product.product_name }))
      }
    } catch (cause) {
      setBarcodeHint(cause instanceof LookupError
        ? t(cause.code === 'not_found' ? 'barcode.notFound' : cause.code === 'invalid' ? 'barcode.invalid' : 'barcode.unavailable')
        : t('barcode.unavailable'))
    }
  }

  async function saveItem(event: FormEvent) {
    event.preventDefault()
    const auto = autoName && !name.trim() && validBarcode(barcode)
    const payload = {
      box_id: id, name: auto ? barcode.trim() : name.trim(), quantity: Number(quantity) || 0, unit,
      expiry: expiry || null, barcode: barcode.trim() || null, product_name: null, notes,
      photo_id: itemPhoto?.id ?? (itemPhotoRemoved ? null : itemPhotoSha),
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
    setBarcodeScan(false)
  }

  // F14-10: one scan, one item; the same barcode again raises the quantity.
  async function scanItem(code: string) {
    const existing = boxItems.find((item) => item.barcode === code)
    const message = await runWrite(() => existing
      ? writeEntity('item', { quantity: existing.quantity + 1 }, existing.id)
      : writeEntity('item', {
        box_id: id, name: code, quantity: 1, unit: 'pcs', expiry: null, barcode: code,
        product_name: null, notes: '', photo_id: null, sort: boxItems.length,
      }))
    if (message) { setError(message); return }
    setScanLog((log) => [code, ...log.filter((entry) => entry !== code)])
  }

  async function step(item: ItemRow, delta: number) {
    await runWrite(() => writeEntity('item', { quantity: Math.max(0, item.quantity + delta) }, item.id))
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

  const editItem = itemId ? boxItems.find((item) => item.id === itemId) : undefined

  return (
    <section className="page-wide flex flex-col px-5 pb-32 pt-6 lg:grid lg:grid-cols-[minmax(0,1fr)_340px] lg:items-start lg:gap-x-10">
      <div className="order-1 lg:col-start-1 lg:row-start-1">
      <div className="flex items-center justify-between">
        <Link to="/boxes" className="flex items-center gap-2 text-xs text-muted-foreground"><ArrowLeft size={15} /> {t('boxes.all')}</Link>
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
            className="mt-1 flex size-10 shrink-0 items-center justify-center rounded-full border border-white/[.12] text-muted-foreground">
            <Pencil size={16} />
          </button>
        )}
      </div>
      {path.length > 0 && (
        <p className="mt-3 flex items-center gap-1.5 text-[12px] text-muted-foreground"><MapPin size={13} className="text-primary" />{path.join(' / ')}</p>
      )}
      {box.notes && <p className="mt-3 text-[12px] leading-relaxed text-muted-foreground">{box.notes}</p>}
      {box.deleted_at && (
        <Button className="cta mt-4" onClick={() => void runWrite(() => restoreBox(id))}>{t('boxes.restore')}</Button>
      )}
      </div>

      <div className="order-3 lg:col-start-1 lg:row-start-2">
      <div className="mt-7 flex items-center justify-between gap-3">
        <h2 className="font-display text-lg font-bold tracking-[-.04em]">{t('items.title')} <span className="text-muted-foreground">{boxItems.length}</span></h2>
        <div className="flex gap-2">
          <Button variant="outline" data-testid="scan-mode-open" aria-label={t('items.scanMode')}
            onClick={() => { setScanLog([]); setError(''); setScanMode(true) }}><ScanLine size={16} /><span className="hidden sm:inline">{t('items.scanMode')}</span></Button>
          <Button onClick={() => startItem()}><Plus size={16} />{t('items.add')}</Button>
        </div>
      </div>
      <Card className="mt-3 divide-y divide-white/[.06] overflow-hidden">
        {boxItems.length === 0 && <p className="p-4 text-[12px] text-muted-foreground">{t('items.empty')}</p>}
        {boxItems.map((item) => {
          const level = expiryLevel(item.expiry)
          return (
            <div key={item.id} className="flex items-center gap-3 p-3.5" data-testid="item-row">
              <button aria-label={t('items.edit')} onClick={() => startItem(item)} className="flex min-w-0 flex-1 items-center gap-3 text-left">
                {item.photo_id && <PhotoThumb sha={item.photo_id} />}
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-2">
                    {level !== 'none' && (
                      <span data-testid={`expiry-dot-${item.id}`} aria-label={level === 'expired' ? t('expiry.expired') : t('expiry.soon')}
                        className={`size-2 shrink-0 rounded-full ${level === 'expired' ? 'bg-destructive' : 'bg-warning'}`} />
                    )}
                    <span className="truncate text-[13px] font-semibold">{namePending(item) ? t('items.namePending') : item.name}</span>
                  </span>
                  {item.expiry && (
                    <span className={`code mt-1 block text-[10px] ${level === 'expired' ? 'text-destructive' : level === 'warning' ? 'text-warning' : 'text-muted-foreground'}`}>
                      {formatExpiry(item.expiry, locale)}
                    </span>
                  )}
                </span>
              </button>
              <button aria-label={t('items.stepDown')} onClick={() => void step(item, -1)} className="flex size-9 items-center justify-center rounded-full border border-white/[.1] text-muted-foreground"><Minus size={15} /></button>
              <span className="code min-w-12 text-center text-[11px] text-primary">{t('items.qty', { quantity: item.quantity.toLocaleString(locale === 'de' ? 'de-DE' : 'en-GB'), unit: item.unit === 'pcs' ? t('unit.pcs') : item.unit === 'pack' ? t('unit.pack') : item.unit })}</span>
              <button aria-label={t('items.stepUp')} onClick={() => void step(item, 1)} className="flex size-9 items-center justify-center rounded-full border border-white/[.1] text-muted-foreground"><Plus size={15} /></button>
              <button aria-label={t('items.delete')} data-testid="item-delete-open" onClick={() => setDeleteItem(item)} className="flex size-9 items-center justify-center rounded-full text-muted-foreground hover:text-destructive"><Trash2 size={15} /></button>
            </div>
          )
        })}
      </Card>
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
              <Link to="/boxes/$id/print" params={{ id }} className="flex min-h-10 items-center justify-center gap-2 rounded-full border border-white/[.12] px-4 text-[12px] font-semibold">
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
        <Card className="mt-6 p-4 text-[12px]">
          <p>{t('boxes.deleteConfirm')}</p>
          <div className="mt-3 flex gap-2">
            <Button variant="outline" className="flex-1" onClick={() => { void runWrite(() => deleteEntity('box', id)); setConfirmDelete(false) }}>{t('boxes.delete')}</Button>
            <Button variant="outline" onClick={() => setConfirmDelete(false)}>{t('items.cancel')}</Button>
          </div>
        </Card>
      )}
      {!box.deleted_at && !confirmDelete && (
        <button className="mt-6 flex items-center gap-2 text-[12px] text-destructive" onClick={() => setConfirmDelete(true)}><Trash2 size={14} />{t('boxes.delete')}</button>
      )}
      </div>
      </aside>

      {editing && (
        <Sheet title={t('boxes.edit')} onClose={() => setEditing(false)} testId="box-sheet">
          <BoxForm box={box} onDone={() => setEditing(false)} />
        </Sheet>
      )}

      {scanMode && (
        <Sheet title={t('items.scanMode')} onClose={() => setScanMode(false)} testId="scan-mode">
          <Scanner mode="barcode" autoStart compact onDetected={(code) => void scanItem(code)} />
          <p className="mt-3 text-[11px] text-muted-foreground">{t('items.scanModeHint')}</p>
          <FormError>{error}</FormError>
          <div className="mt-3 divide-y divide-white/[.06]" data-testid="scan-log">
            {scanLog.map((code) => {
              const item = boxItems.find((row) => row.barcode === code)
              if (!item) return null
              return (
                <div key={code} className="flex items-center gap-3 py-2.5 text-[13px]">
                  <span className="min-w-0 flex-1 truncate font-semibold">{namePending(item) ? t('items.namePending') : item.name}</span>
                  <span className="code text-[10px] text-muted-foreground">{code}</span>
                  <span className="code text-primary">{item.quantity.toLocaleString(locale === 'de' ? 'de-DE' : 'en-GB')}</span>
                </div>
              )
            })}
          </div>
          <Button className="mt-4 w-full" onClick={() => setScanMode(false)}>{t('items.scanModeDone')}</Button>
        </Sheet>
      )}

      {deleteItem && (
        <Sheet title={t('items.deleteConfirm')} onClose={() => setDeleteItem(null)} testId="item-delete">
          <p className="text-[13px] font-semibold">{namePending(deleteItem) ? deleteItem.barcode : deleteItem.name}</p>
          <div className="mt-4 flex gap-2">
            <Button className="flex-1 bg-destructive text-white hover:bg-destructive/90" data-testid="item-delete-confirm"
              onClick={() => { void runWrite(() => deleteEntity('item', deleteItem.id)); setDeleteItem(null) }}>{t('items.delete')}</Button>
            <Button variant="outline" onClick={() => setDeleteItem(null)}>{t('items.cancel')}</Button>
          </div>
        </Sheet>
      )}

      {formOpen && (
        <Sheet title={itemId ? t('items.edit') : t('items.add')} onClose={() => setFormOpen(false)} testId="item-sheet">
          <form onSubmit={(event) => void saveItem(event)}>
            {!itemId && (
              <div className="mb-4 grid grid-cols-2 gap-1 rounded-full bg-secondary p-1" role="group" aria-label={t('items.addMode')}>
                {([['scan', true, ScanBarcode], ['manual', false, Pencil]] as const).map(([mode, scan, Icon]) => (
                  <button key={mode} type="button" data-testid={`add-mode-${mode}`} aria-pressed={manual !== scan}
                    className={`flex min-h-10 items-center justify-center gap-2 rounded-full text-[12px] font-semibold ${manual !== scan ? 'bg-primary text-primary-foreground' : 'text-muted-foreground'}`}
                    onClick={() => {
                      setScanFirst(scan)
                      setManual(!scan)
                      if (!scan) { setBarcode(''); setBarcodeHint(''); setPendingProduct(null) }
                      localStorage.setItem('kk.addMode', mode)
                      if (!scan) nameInput.current?.focus()
                    }}>
                    <Icon size={15} />{t(scan ? 'items.addModeScan' : 'items.addModeManual')}
                  </button>
                ))}
              </div>
            )}
            {scanFirst && (
              <div className="mb-4" data-testid="item-scanner">
                <Scanner mode="barcode" autoStart compact onDetected={(code) => { setScanFirst(false); void runLookup(code) }} />
              </div>
            )}
            <Field label={t('items.name')}><input ref={nameInput} className={inputClass} value={name} onChange={(e) => setName(e.target.value)} maxLength={80}
              placeholder={autoName && !manual ? t('items.autoNamePlaceholder') : undefined} /></Field>
            {!manual && <label className="mt-2 flex items-center gap-2 text-[12px] text-muted-foreground">
              <input type="checkbox" data-testid="auto-name" checked={autoName} className="size-4 accent-[var(--primary)]"
                onChange={(e) => { setAutoName(e.target.checked); localStorage.setItem('kk.autoName', e.target.checked ? '1' : '0') }} />
              {t('items.autoName')}
            </label>}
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
            {!manual && <>
            <div className="mt-4">
              <Field label={t('items.barcode')}>
                <input className={inputClass} inputMode="numeric" data-testid="barcode-input"
                  value={barcode} onChange={(e) => setBarcode(e.target.value)}
                  onBlur={() => { if (validBarcode(barcode)) void runLookup(barcode) }} />
              </Field>
            </div>
            <div className="mt-3 grid gap-2">
              <Button type="button" variant="outline" className="flex-1" data-testid="barcode-scan-toggle"
                onClick={() => { setScanFirst(false); setBarcodeScan(true) }}><ScanBarcode size={15} />{t('barcode.scan')}</Button>
              <Button type="button" variant="outline" className="flex-1" data-testid="barcode-lookup"
                onClick={() => void runLookup(barcode)}>{t('barcode.lookup')}</Button>
            </div>
            <p data-testid="barcode-hint" className="mt-2 min-h-8 text-[11px] text-muted-foreground">{barcodeHint}</p>
            </>}
            {pendingProduct && (
              <div className="mt-3 rounded-2xl border border-white/[.1] p-4 text-[12px]" data-testid="barcode-confirm">
                <p>{t('barcode.overwrite')} <span className="font-semibold">{pendingProduct.product_name}</span></p>
                <div className="mt-3 flex gap-2">
                  <Button type="button" className="flex-1" onClick={() => {
                    setName(pendingProduct.product_name)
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
                <button type="button" className="ml-auto flex items-center gap-2 text-[12px] text-destructive"
                  onClick={() => { void runWrite(() => deleteEntity('item', editItem.id)); setFormOpen(false) }}>
                  <Trash2 size={14} />{t('items.delete')}
                </button>
              </div>
            </div>
          )}
          {barcodeScan && (
            <Sheet title={t('barcode.scan')} onClose={() => setBarcodeScan(false)} testId="barcode-scanner">
              <Scanner mode="barcode" autoStart onDetected={(code) => { setBarcodeScan(false); void runLookup(code) }} />
            </Sheet>
          )}
        </Sheet>
      )}
    </section>
  )
}
