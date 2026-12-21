import { useEffect, useRef, useState } from 'react'
import { Check, Undo2 } from 'lucide-react'
import { Link } from '@tanstack/react-router'
import { useT } from '@/lib/i18n'
import { useOnline } from '@/lib/online'
import { knownProduct } from '@/lib/itemtypes'
import { ScanReviewInfo, useScannedProduct } from '@/components/ScanReviewInfo'
import { takeQuantity } from '@/lib/scan-review'
import { runWrite } from '@/lib/writes'
import { getRow, writeEntity, writeItemRevision } from '@/replica/db'
import { useReplicaList } from '@/replica/hooks'
import type { BoxRow, ItemRow } from '@/replica/types'
import { Scanner } from '@/components/Scanner'
import { Sheet } from '@/components/Sheet'
import { Button } from '@/components/ui/button'
import { Field, FormError, inputClass } from '@/components/forms'

interface Taken { id: string; before: number; remaining: number; revision: string }

export function TakeItems({ box, onClose }: { box: BoxRow; onClose: () => void }) {
  const t = useT()
  const online = useOnline()
  const items = useReplicaList<ItemRow>('item')
  const [barcode, setBarcode] = useState<string | null>(null)
  const [taken, setTaken] = useState<Taken | null>(null)
  const [decided, setDecided] = useState(false)
  const [error, setError] = useState('')
  const [name, setName] = useState('')
  const [manualRetry, setManualRetry] = useState<string | null>(null)
  const busy = useRef(false)
  const [selected, setSelected] = useState<ItemRow | null>(null)

  const matches = barcode ? items.filter((item) => item.box_id === box.id && item.barcode === barcode) : []
  const householdName = barcode ? knownProduct([...items, ...(selected ? [selected] : [])], barcode) : null
  const product = useScannedProduct(barcode ?? '')
  const shownName = selected?.name && selected.name !== selected.barcode ? selected.name : householdName

  useEffect(() => {
    if (matches.length === 1 && selected?.id !== matches[0].id) {
      setSelected(matches[0])
      setDecided(false)
    }
  }, [matches, selected?.id])

  function reset() {
    setBarcode(null)
    setSelected(null)
    setTaken(null)
    setDecided(false)
    setError('')
    setName('')
    setManualRetry(null)
    busy.current = false
  }

  function handleDetected(code: string | null) {
    if (!code) return
    const unchanged = barcode === code
    setBarcode(code)
    if (!unchanged) setSelected(null)
    if (!unchanged) {
      setDecided(false)
      setTaken(null)
      setName('')
    }
    setError('')
    setManualRetry(null)
  }

  async function confirmTake() {
    if (!selected || selected.quantity <= 0 || busy.current) return
    busy.current = true

    const current = await getRow<ItemRow>('item', selected.id)
    const quantity = current && barcode ? takeQuantity(current, selected.quantity, box.id, barcode) : null
    if (!current || quantity === null) {
      setError(t('shopping.changed'))
      setDecided(true)
      busy.current = false
      return
    }
    let revision = ''
    const message = await runWrite(async () => {
      const written = await writeItemRevision(selected.id, current.updated_at, { quantity })
      if (!written) throw new Error(t('shopping.changed'))
      revision = written
    })
    if (message) {
      setError(message)
      setDecided(true)
      busy.current = false
      return
    }

    setSelected({ ...selected, quantity })
    setTaken({ id: selected.id, before: selected.quantity, remaining: quantity, revision })
    setDecided(true)
    busy.current = false
  }

  async function undo() {
    if (!taken || busy.current) return
    busy.current = true

    const current = await getRow<ItemRow>('item', taken.id)
    if (!current || current.deleted_at || current.quantity !== taken.remaining || current.updated_at !== taken.revision) {
      setError(t('shopping.undoChanged'))
      setTaken(null)
      busy.current = false
      return
    }

    const message = await runWrite(async () => {
      if (!await writeItemRevision(taken.id, current.updated_at, { quantity: taken.before })) throw new Error(t('shopping.undoChanged'))
    })
    if (message) {
      setError(message)
      setTaken(null)
      busy.current = false
      return
    }

    setSelected(selected ? { ...selected, quantity: taken.before } : null)
    setTaken(null)
    setDecided(true)
    busy.current = false
  }

  async function saveName() {
    if (!selected || !name.trim() || selected.name !== selected.barcode) return

    const message = await runWrite(async () => {
      const current = await getRow<ItemRow>('item', selected.id)
      if (!current || current.deleted_at || current.name !== current.barcode) {
        throw new Error(t('shopping.changed'))
      }
      await writeEntity('item', { name: name.trim() }, selected.id)
    })

    if (message) {
      setError(message)
    } else {
      setSelected({ ...selected, name: name.trim() })
      setName('')
    }
  }

  return (
    <Sheet title={t('shopping.title')} onClose={onClose} testId="shopping-sheet">
      {!barcode ? (
        <>
          <Scanner mode="barcode" autoStart compact manualOnly={manualRetry !== null} initialManual={manualRetry ?? ''} onDetected={handleDetected} />
          <FormError>{error}</FormError>
        </>
      ) : (
        <div data-testid="shopping-review">
          <p className="code text-[11px] text-muted-foreground">{barcode}</p>
          <h3 className="mt-2 text-lg font-bold" data-testid="shopping-name">{shownName || name || barcode}</h3>

          <ScanReviewInfo barcode={barcode} product={product} />

          {matches.length === 0 ? (
            <>
              <p className="mt-4 rounded-2xl bg-secondary p-4 text-[13px]" data-testid="shopping-not-here">{t('shopping.notHere')}</p>
              <div className="mt-3 grid grid-cols-2 gap-2">
                <Button variant="outline" data-testid="shopping-retry-code" onClick={() => { setBarcode(null); setSelected(null); setTaken(null); setDecided(false); setManualRetry(barcode) }}>{t('scan.manual')}</Button>
                <Link to="/search" search={{ q: barcode }} onClick={onClose} data-testid="shopping-search" className="inline-flex min-h-11 items-center justify-center rounded-full border border-input px-5 text-sm font-semibold">{t('codes.search')}</Link>
              </div>
            </>
          ) : (
            <>
              {matches.length > 1 && (
                <div className="mt-4 grid gap-2" data-testid="shopping-choices">
                  {matches.map((item) => (
                    <button
                      type="button"
                      key={item.id}
                      data-testid="shopping-choice"
                      aria-pressed={selected?.id === item.id}
                      disabled={taken !== null}
                      className={`min-h-11 rounded-2xl border p-3 text-left text-[12px] ${selected?.id === item.id ? 'border-primary' : 'border-white/[.12]'}`}
                      onClick={() => { setSelected(item); setError('') }}
                    >
                      <span className="block font-semibold">{t('barcode.storedQuantity', { count: item.quantity })}</span>
                      <span className="text-muted-foreground">
                        {item.expiry || t('items.dateNone')}{item.compartment ? ` · ${item.compartment}` : ''}
                      </span>
                    </button>
                  ))}
                </div>
              )}

              {selected && selected.quantity <= 0 && (
                <p className="mt-4 text-[13px] text-destructive" data-testid="shopping-empty">{t('shopping.empty')}</p>
              )}

              {selected && selected.name === selected.barcode && !taken && (
                <div className="mt-4 rounded-2xl bg-secondary p-4" data-testid="shopping-name-form">
                  <Field label={t('barcode.namePrompt')}>
                    <input
                      className={inputClass}
                      value={name}
                      maxLength={80}
                      autoFocus
                      data-testid="shopping-name-input"
                      onChange={(event) => setName(event.target.value)}
                    />
                  </Field>
                  <Button
                    type="button"
                    variant="outline"
                    className="mt-2 w-full"
                    data-testid="shopping-name-save"
                    disabled={!name.trim()}
                    onClick={() => void saveName()}
                  >
                    {t('barcode.saveName')}
                  </Button>
                </div>
              )}

              {!decided && !taken && selected && (
                <div className="mt-5">
                  <p className="text-[14px] font-semibold">{t('shopping.takeQ')}</p>
                  <div className="mt-3 grid grid-cols-2 gap-2">
                    <Button
                      data-testid="take-yes"
                      disabled={selected.quantity <= 0}
                      onClick={() => void confirmTake()}
                    >
                      {t('action.yes')}
                    </Button>
                    <Button variant="outline" data-testid="take-no" onClick={() => setDecided(true)}>
                      {t('action.no')}
                    </Button>
                  </div>
                </div>
              )}

              {taken && (
                <div className="mt-4 text-center" data-testid="take-result">
                  <Check className="mx-auto text-primary" size={30} />
                  <p className="mt-2 font-semibold">{t('shopping.remaining', { count: taken.remaining })}</p>
                  <Button type="button" variant="outline" className="mt-3" data-testid="take-undo" onClick={() => void undo()}>
                    <Undo2 size={16} />{t('items.undo')}
                  </Button>
                </div>
              )}
            </>
          )}

          <FormError>{error}</FormError>

          {(decided || taken || matches.length === 0) && (
            <div className="mt-5" data-testid="take-next">
              <p className="text-[14px] font-semibold">{t('shopping.anotherQ')}</p>
              <div className="mt-3 grid grid-cols-2 gap-2">
                <Button data-testid="take-another-yes" onClick={reset}>{t('action.yes')}</Button>
                <Button variant="outline" data-testid="take-another-no" onClick={onClose}>{t('action.no')}</Button>
              </div>
            </div>
          )}

          {taken && <p className="mt-3 text-[11px] text-muted-foreground">
            {online ? t('items.savedOnline') : t('items.savedQueued')}
          </p>}

          {matches.length > 0 && (
            <Link
              data-testid="shopping-back-to-box"
              to="/boxes/$id"
              params={{ id: box.id }}
              onClick={onClose}
              className="mt-2 inline-flex min-h-11 items-center text-[12px] text-primary"
            >
              {t('shopping.backToBox')}
            </Link>
          )}
        </div>
      )}
    </Sheet>
  )
}
