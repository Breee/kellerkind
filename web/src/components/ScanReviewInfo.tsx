import { useEffect, useRef, useState } from 'react'
import { ExternalLink } from 'lucide-react'
import { Link } from '@tanstack/react-router'
import { useOnline } from '@/lib/online'
import { LookupError, lookupBarcode, type ProductLookup } from '@/lib/lookup'
import { useT } from '@/lib/i18n'
import { barcodePresence, productUrl } from '@/lib/scan-review'
import { useReplicaList } from '@/replica/hooks'
import { knownProduct } from '@/lib/itemtypes'
import type { BoxRow, CodeRow, ItemRow, LocationRow } from '@/replica/types'

export type ScanProduct =
  | { state: 'loading' | 'idle' }
  | { state: 'found'; product: ProductLookup }
  | { state: 'not_found' | 'unavailable' }

export function useScannedProduct(barcode: string, attempt = 1, onFound?: (product: ProductLookup) => void): ScanProduct {
  const online = useOnline()
  const [state, setState] = useState<ScanProduct>({ state: 'idle' })
  const request = useRef(0)
  const found = useRef(onFound)
  found.current = onFound

  useEffect(() => {
    const id = ++request.current
    if (!barcode.trim()) {
      setState({ state: 'idle' })
      return
    }
    if (!online) {
      setState({ state: 'unavailable' })
      return
    }
    setState({ state: 'loading' })
    lookupBarcode(barcode).then((product) => {
      if (id !== request.current) return
      setState({ state: 'found', product })
      found.current?.(product)
    }).catch((cause: unknown) => {
      if (id !== request.current) return
      setState({ state: cause instanceof LookupError && cause.code === 'not_found' ? 'not_found' : 'unavailable' })
    })
  }, [barcode, online, attempt])

  return state
}

export function ScanReviewInfo({ barcode, product }: { barcode: string; product: ScanProduct }) {
  const t = useT()
  const items = useReplicaList<ItemRow>('item', false)
  const boxes = useReplicaList<BoxRow>('box', false)
  const locations = useReplicaList<LocationRow>('location', false)
  const codes = useReplicaList<CodeRow>('code', false)
  const occurrences = barcodePresence(items, boxes, locations, codes, barcode)
  const found = product.state === 'found' && product.product.product_name.trim()
  const householdName = knownProduct(items, barcode)

  return (
    <div className="mt-3" data-testid="barcode-identification">
      <p className="text-[11px] font-semibold text-muted-foreground">{t('barcode.databaseName')}</p>
      {found ? (
        <>
          <p className="mt-1 text-[13px]" data-testid="database-name">{product.product.product_name}</p>
          <a href={productUrl(barcode)} target="_blank" rel="noreferrer" className="mt-1 inline-flex min-h-11 items-center gap-2 text-[12px] font-semibold text-primary" data-testid="database-link">
            {t('barcode.databaseLink')}<ExternalLink size={14} />
          </a>
        </>
      ) : (
        <p className="mt-1 text-[12px] text-muted-foreground" data-testid="database-state">
          {t(product.state === 'not_found' ? 'barcode.databaseNotFound' : product.state === 'loading' ? 'barcode.databaseLoading' : 'barcode.databaseUnavailable')}
        </p>
      )}

      <p className="mt-3 text-[11px] font-semibold text-muted-foreground">{t('barcode.householdName')}</p>
      {householdName ? (
        <p className="mt-1 text-[13px]" data-testid="household-name">{householdName}</p>
      ) : (
        <p className="mt-1 text-[12px] text-muted-foreground">{t('barcode.noHouseholdName')}</p>
      )}

      <p className="mt-3 text-[11px] font-semibold text-muted-foreground">{t('barcode.alreadyStored')}</p>
      <div className="mt-1" data-testid="household-occurrences">
        {occurrences.map(({ item, box, path }) => (
          <div key={item.id} className="border-b border-white/[.06] py-2 text-[12px] last:border-0">
            <Link to="/boxes/$id" params={{ id: item.box_id }} className="inline-flex min-h-11 items-center font-semibold text-primary underline underline-offset-2">{box}</Link>
            <span className="font-semibold"> · {t('barcode.storedQuantity', { count: item.quantity })}</span>
            {path && <p className="text-muted-foreground">{path}</p>}
            {item.expiry && <p className="text-muted-foreground">{item.expiry}</p>}
          </div>
        ))}
        {occurrences.length === 0 && <p className="text-[12px] text-muted-foreground">{t('barcode.notStored')}</p>}
      </div>
    </div>
  )
}
