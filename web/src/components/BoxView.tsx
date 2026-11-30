import { useEffect, useState, type FormEvent } from 'react'
import { Link } from '@tanstack/react-router'
import { ArrowLeft, ChevronDown, ChevronUp, MapPin, Minus, Plus, Printer, Trash2 } from 'lucide-react'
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
import { LookupError, lookupBarcode, validBarcode } from '@/lib/lookup'
import { PhotoField } from '@/components/PhotoField'
import { Scanner } from '@/components/Scanner'
import { Card, CardText, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Field, FormActions, FormError, inputClass } from '@/components/forms'
import { QrImage } from '@/components/QrImage'
import { BoxForm } from '@/components/BoxForm'

function PhotoThumb({ sha }: { sha: string }) {
  const url = usePhotoUrl(sha)
  if (!url) return null
  return <img src={url} alt="" data-testid="item-photo" className="mb-2 size-12 rounded-xl border border-white/10 object-cover" />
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
        <div className="mt-5"><BoxForm codeId={matchedCode?.id} /></div>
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
  const currentCode = code ?? codes.find((row) => row.box_id === id && !row.deleted_at)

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
    const payload = {
      box_id: id, name: name.trim(), quantity: Number(quantity) || 0, unit,
      expiry: expiry || null, barcode: barcode || null, product_name: null, notes,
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

  async function step(item: ItemRow, delta: number) {
    await runWrite(() => writeEntity('item', { quantity: Math.max(0, item.quantity + delta) }, item.id))
  }

  async function moveItem(item: ItemRow, target: string) {
    if (!target) return
    await runWrite(() => writeEntity('item', { box_id: target }, item.id))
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

  return (
    <section className="px-5 pb-32 pt-6">
      <div className="flex items-center justify-between">
        <Link to="/boxes" className="flex items-center gap-2 text-xs text-muted-foreground"><ArrowLeft size={15} /> {t('boxes.all')}</Link>
        {box.deleted_at && <Badge variant="offline">{t('boxes.deleted')}</Badge>}
      </div>
      <div className="mt-5 flex flex-wrap items-center gap-2">
        {section && <Badge variant={section.archived_at ? 'mute' : 'primary'}>{section.name}{section.archived_at ? ` · ${t('boxes.archived')}` : ''}</Badge>}
        {currentCode && <span className="code rounded-full border border-white/[.12] px-3 py-1.5 text-muted-foreground">{currentCode.code}</span>}
        {currentCode?.retired_at && <Badge variant="offline">{t('codes.old')}</Badge>}
      </div>
      <h1 className="display-title mt-4 break-words">{box.name || currentCode?.code || t('boxes.code')}<span className="text-primary">.</span></h1>
      {path.length > 0 && (
        <p className="mt-3 flex items-center gap-1.5 text-[12px] text-muted-foreground"><MapPin size={13} className="text-primary" />{path.join(' / ')}</p>
      )}
      {box.notes && <p className="mt-3 text-[12px] leading-relaxed text-muted-foreground">{box.notes}</p>}

      {currentCode && (
        <div className="mt-5 flex justify-center"><QrImage code={currentCode.code} url={`${location.origin}/b/${currentCode.code}`} /></div>
      )}

      <div className="mt-5">
        <PhotoField
          photoId={box.photo_id}
          localOnly={photos.find((row) => row.id === box.photo_id)?.local_only}
          onChange={(photo, removed) => void saveEntityPhoto('box', id, photo, removed)}
        />
      </div>

      <div className="mt-5 flex gap-2">
        <Button variant="outline" className="flex-1" onClick={() => setEditing(true)}>{t('boxes.edit')}</Button>
        {currentCode && (
          <Button variant="outline" className="flex-1" onClick={() => setConfirmCode(true)}>{t('codes.replace')}</Button>
        )}
        <Link to="/boxes/$id/print" params={{ id }} className="flex size-10 items-center justify-center rounded-full border border-white/[.12] text-muted-foreground" aria-label={t('action.print')}>
          <Printer size={17} />
        </Link>
      </div>
      {confirmCode && (
        <Card className="mt-3 p-4 text-[12px]">
          <p>{t('codes.replaceConfirm')}</p>
          <div className="mt-3 flex gap-2">
            <Button className="flex-1" onClick={() => void replaceCode()}>{t('codes.replace')}</Button>
            <Button variant="outline" onClick={() => setConfirmCode(false)}>{t('items.cancel')}</Button>
          </div>
        </Card>
      )}
      {editing && <div className="mt-4"><BoxForm box={box} onDone={() => setEditing(false)} /></div>}

      {box.deleted_at && (
        <Button className="cta mt-4" onClick={() => void runWrite(() => restoreBox(id))}>{t('boxes.restore')}</Button>
      )}
      {confirmDelete && !box.deleted_at && (
        <Card className="mt-4 p-4 text-[12px]">
          <p>{t('boxes.deleteConfirm')}</p>
          <div className="mt-3 flex gap-2">
            <Button variant="outline" className="flex-1" onClick={() => { void runWrite(() => deleteEntity('box', id)); setConfirmDelete(false) }}>{t('boxes.delete')}</Button>
            <Button variant="outline" onClick={() => setConfirmDelete(false)}>{t('items.cancel')}</Button>
          </div>
        </Card>
      )}
      {!box.deleted_at && (
        <button className="mt-4 text-[11px] text-destructive" onClick={() => setConfirmDelete(true)}>{t('boxes.delete')}</button>
      )}

      <h2 className="mt-8 font-display text-lg font-bold tracking-[-.04em]">{t('items.title')} <span className="text-muted-foreground">{boxItems.length}</span></h2>
      <Card className="mt-3 divide-y divide-white/[.06] overflow-hidden">
        {boxItems.length === 0 && <p className="p-4 text-[12px] text-muted-foreground">{t('items.empty')}</p>}
        {boxItems.map((item) => (
          <div key={item.id} className="p-4" data-testid="item-row">
            {item.photo_id && <PhotoThumb sha={item.photo_id} />}
            <div className="flex items-center gap-2">
              {expiryLevel(item.expiry) !== 'none' && (
                <span data-testid={`expiry-dot-${item.id}`} aria-label={expiryLevel(item.expiry) === 'expired' ? t('expiry.expired') : t('expiry.soon')}
                  className={`size-2 shrink-0 rounded-full ${expiryLevel(item.expiry) === 'expired' ? 'bg-destructive' : 'bg-warning'}`} />
              )}
              <span className="min-w-0 flex-1 truncate text-[13px] font-semibold">{item.name}</span>
              <button aria-label={t('items.stepDown')} onClick={() => void step(item, -1)} className="text-muted-foreground"><Minus size={15} /></button>
              <span className="code min-w-12 text-center text-[11px] text-primary">{t('items.qty', { quantity: item.quantity.toLocaleString(locale === 'de' ? 'de-DE' : 'en-GB'), unit: item.unit === 'pcs' ? t('unit.pcs') : item.unit === 'pack' ? t('unit.pack') : item.unit })}</span>
              <button aria-label={t('items.stepUp')} onClick={() => void step(item, 1)} className="text-muted-foreground"><Plus size={15} /></button>
            </div>
            <div className="mt-2 flex items-center gap-3 text-muted-foreground">
              {item.expiry && (
                <span className={`code text-[10px] ${expiryLevel(item.expiry) === 'expired' ? 'text-destructive' : expiryLevel(item.expiry) === 'warning' ? 'text-warning' : 'text-muted-foreground'}`}>
                  {formatExpiry(item.expiry, locale)}
                </span>
              )}
              {item.barcode && <span className="code text-[9px]">{item.barcode}</span>}
              <button aria-label={t('items.up')} onClick={() => void reorder(item, -1)}><ChevronUp size={14} /></button>
              <button aria-label={t('items.down')} onClick={() => void reorder(item, 1)}><ChevronDown size={14} /></button>
              <button aria-label={t('items.edit')} className="text-primary" onClick={() => startItem(item)}>✎</button>
              <button aria-label={t('items.delete')} className="text-destructive" onClick={() => void runWrite(() => deleteEntity('item', item.id))}><Trash2 size={14} /></button>
            </div>
            <select className="mt-2 h-9 w-full rounded-xl border border-white/[.1] bg-background px-2 text-[11px] text-muted-foreground"
              aria-label={t('items.move')} value="" onChange={(event) => void moveItem(item, event.target.value)}>
              <option value="">{t('items.move')}</option>
              {boxes.filter((row) => !row.deleted_at && row.id !== id).map((row) => (
                <option key={row.id} value={row.id}>{row.name || codes.find((entry) => entry.box_id === row.id && !entry.deleted_at)?.code || row.id}</option>
              ))}
            </select>
          </div>
        ))}
      </Card>

      <div className="mt-4">
        <Button size="cta" onClick={() => startItem()}>{t('items.add')}</Button>
        {formOpen && (
          <Card className="mt-3 p-5">
            <form onSubmit={(event) => void saveItem(event)}>
              <Field label={t('items.name')}><input className={inputClass} value={name} onChange={(e) => setName(e.target.value)} maxLength={80} /></Field>
              <div className="mt-4 flex gap-2">
                <div className="flex-1"><Field label={t('items.quantity')}><input className={inputClass} type="number" step="any" min="0" value={quantity} onChange={(e) => setQuantity(e.target.value)} /></Field></div>
                <div className="flex-1"><Field label={t('items.unit')}><input className={inputClass} value={unit} onChange={(e) => setUnit(e.target.value)} maxLength={16} /></Field></div>
              </div>
              <div className="mt-4 flex gap-2">
                <div className="flex-1"><Field label={t('items.expiry')}><input className={inputClass} type="date" value={expiry} onChange={(e) => setExpiry(e.target.value)} /></Field></div>
                <div className="flex-1">
                  <Field label={t('items.barcode')}>
                    <input className={inputClass} inputMode="numeric" data-testid="barcode-input"
                      value={barcode} onChange={(e) => setBarcode(e.target.value)}
                      onBlur={() => { if (validBarcode(barcode)) void runLookup(barcode) }} />
                  </Field>
                </div>
              </div>
              <div className="mt-3 flex gap-2">
                <Button type="button" variant="outline" className="flex-1" data-testid="barcode-lookup"
                  onClick={() => void runLookup(barcode)}>{t('barcode.lookup')}</Button>
                <Button type="button" variant="outline" className="flex-1" data-testid="barcode-scan-toggle"
                  onClick={() => setBarcodeScan(!barcodeScan)}>{t('barcode.scan')}</Button>
              </div>
              {barcodeScan && (
                <div className="mt-3" data-testid="barcode-scanner">
                  <Scanner mode="barcode" autoStart onDetected={(code) => { setBarcodeScan(false); void runLookup(code) }} />
                </div>
              )}
              {barcodeHint && <p data-testid="barcode-hint" className="mt-2 text-[11px] text-muted-foreground">{barcodeHint}</p>}
              {pendingProduct && (
                <Card className="mt-3 p-4 text-[12px]" data-testid="barcode-confirm">
                  <p>{t('barcode.overwrite')} <span className="font-semibold">{pendingProduct.product_name}</span></p>
                  <div className="mt-3 flex gap-2">
                    <Button type="button" className="flex-1" onClick={() => {
                      setName(pendingProduct.product_name)
                      setPendingProduct(null)
                      setBarcodeHint(t('barcode.found', { name: pendingProduct.product_name }))
                    }}>{t('barcode.overwriteYes')}</Button>
                    <Button type="button" variant="outline" onClick={() => setPendingProduct(null)}>{t('barcode.overwriteNo')}</Button>
                  </div>
                </Card>
              )}
              <div className="mt-4"><Field label={t('items.notes')}><textarea className={`${inputClass} h-20 py-3`} value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={2000} /></Field></div>
              <div className="mt-4">
                <PhotoField
                  photoId={itemPhoto?.id ?? itemPhotoSha}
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
          </Card>
        )}
        <FormError>{!formOpen ? error : ''}</FormError>
      </div>
    </section>
  )
}
