import { useCallback, useState } from 'react'
import { createFileRoute, useNavigate } from '@tanstack/react-router'
import { useT } from '@/lib/i18n'
import { Scanner } from '@/components/Scanner'
import { ScanReviewInfo, useScannedProduct } from '@/components/ScanReviewInfo'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Card } from '@/components/ui/card'
import { Button } from '@/components/ui/button'

type ScanTab = 'boxes' | 'barcodes'

export const Route = createFileRoute('/scan')({
  validateSearch: (search: Record<string, unknown>): { tab?: ScanTab } =>
    search.tab === 'barcodes' ? { tab: 'barcodes' } : {},
  component: ScanScreen,
})

function ScanScreen() {
  const t = useT()
  const navigate = useNavigate()
  const { tab = 'boxes' } = Route.useSearch()
  const onDetected = useCallback((code: string | null, payload?: string) => {
    void navigate({ to: '/b/$code', params: { code: code ?? '-' }, search: { payload } })
  }, [navigate])

  return (
    <section className="px-5 pb-28 pt-6">
      <div className="mb-5">
        <p className="eyebrow mb-2">{t('route.scan.eyebrow')}</p>
        <h1 className="display-title">{t('scan.title')}<span className="text-primary">.</span></h1>
      </div>

      <Tabs value={tab} onValueChange={(value) => void navigate({ to: '/scan', search: value === 'barcodes' ? { tab: 'barcodes' } : {}, replace: true })}>
        <TabsList className="mb-4 h-14! w-full rounded-full bg-muted p-1">
          <TabsTrigger value="boxes" data-testid="scan-tab-boxes">{t('scan.tabBoxes')}</TabsTrigger>
          <TabsTrigger value="barcodes" data-testid="scan-tab-barcodes">{t('scan.tabBarcodes')}</TabsTrigger>
        </TabsList>
        <TabsContent value="boxes">
          <Scanner onDetected={onDetected} />
        </TabsContent>
        <TabsContent value="barcodes">
          <BarcodeScan />
        </TabsContent>
      </Tabs>
    </section>
  )
}

// Look up any product barcode without adding or taking items (#91).
function BarcodeScan() {
  const [barcode, setBarcode] = useState<string | null>(null)
  if (barcode) return <BarcodeResult barcode={barcode} onAgain={() => setBarcode(null)} />
  return <Scanner mode="barcode" onDetected={(code) => { if (code) setBarcode(code) }} />
}

function BarcodeResult({ barcode, onAgain }: { barcode: string; onAgain: () => void }) {
  const t = useT()
  const product = useScannedProduct(barcode)
  return (
    <Card className="p-4" data-testid="scan-barcode-result">
      <p className="font-mono text-[12px] text-muted-foreground" data-testid="scan-barcode-code">{barcode}</p>
      <ScanReviewInfo barcode={barcode} product={product} />
      <Button className="mt-4 w-full" onClick={onAgain} data-testid="scan-barcode-again">{t('scan.again')}</Button>
    </Card>
  )
}
