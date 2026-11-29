import { useEffect, useMemo, useState } from 'react'
import { Link, createFileRoute } from '@tanstack/react-router'
import { ArrowLeft, Printer } from 'lucide-react'
import { errorMessage } from '@/lib/api'
import { ensureStockCodes } from '@/lib/codes'
import { LAYOUTS, type LabelLayout } from '@/lib/labels'
import { useT } from '@/lib/i18n'
import { useReplicaList } from '@/replica/hooks'
import type { BoxRow, CodeRow } from '@/replica/types'
import { Button } from '@/components/ui/button'
import { QrImage } from '@/components/QrImage'

export const Route = createFileRoute('/print')({
  component: PrintScreen,
})

function PrintScreen() {
  const t = useT()
  const codes = useReplicaList<CodeRow>('code', false)
  const boxes = useReplicaList<BoxRow>('box')
  const [layout, setLayout] = useState<LabelLayout>(LAYOUTS[0])
  const [source, setSource] = useState<'stock' | 'boxes'>('stock')
  const [chosen, setChosen] = useState<string[]>([])
  const [stock, setStock] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    if (source !== 'stock') return
    let active = true
    setBusy(true)
    void ensureStockCodes(layout.count)
      .then((rows) => { if (active) setStock(rows.map((row) => row.code)) })
      .catch((cause) => { if (active) setError(errorMessage(cause)) })
      .finally(() => { if (active) setBusy(false) })
    return () => { active = false }
  }, [source, layout.count])

  const printCodes = useMemo(() => {
    if (source === 'stock') return stock
    return chosen
      .map((id) => codes.find((code) => code.box_id === id && !code.deleted_at)?.code)
      .filter((code): code is string => Boolean(code))
  }, [source, stock, chosen, codes])

  const shown = printCodes.slice(0, layout.count)

  return (
    <section className="px-5 pb-28 pt-6">
      <Link to="/more" className="mb-5 flex items-center gap-2 text-xs text-muted-foreground"><ArrowLeft size={15} /> {t('route.more.heading')}</Link>
      <p className="eyebrow mb-2">{t('route.print.eyebrow')}</p>
      <h1 className="display-title">{t('route.print.title')}<span className="text-primary">.</span></h1>
      <p className="mt-2 text-sm text-muted-foreground">{t('print.hint')}</p>

      <div className="print-controls mt-6 flex flex-wrap gap-2" data-testid="print-controls">
        {LAYOUTS.map((option) => (
          <button key={option.count} data-testid={`print-layout-${option.count}`}
            onClick={() => setLayout(option)}
            className={`rounded-full px-3.5 py-2 text-[11px] font-semibold ${layout.count === option.count ? 'bg-primary text-primary-foreground' : 'border border-white/[.09] bg-card text-muted-foreground'}`}>
            {t('print.count', { count: option.count })}
          </button>
        ))}
        <button data-testid="print-source-stock" onClick={() => setSource('stock')}
          className={`rounded-full px-3.5 py-2 text-[11px] font-semibold ${source === 'stock' ? 'bg-primary text-primary-foreground' : 'border border-white/[.09] bg-card text-muted-foreground'}`}>
          {t('print.stock')}
        </button>
        <button data-testid="print-source-boxes" onClick={() => setSource('boxes')}
          className={`rounded-full px-3.5 py-2 text-[11px] font-semibold ${source === 'boxes' ? 'bg-primary text-primary-foreground' : 'border border-white/[.09] bg-card text-muted-foreground'}`}>
          {t('print.boxCodes')}
        </button>
      </div>

      {source === 'boxes' && (
        <div className="print-controls mt-4 grid grid-cols-2 gap-2" data-testid="print-box-list">
          {boxes.map((box) => (
            <label key={box.id} className="flex items-center gap-2 rounded-xl border border-white/[.08] bg-card px-3 py-2 text-[11px]">
              <input type="checkbox" checked={chosen.includes(box.id)}
                onChange={() => setChosen((current) => current.includes(box.id)
                  ? current.filter((id) => id !== box.id) : [...current, box.id])} />
              <span className="truncate">{box.name || box.id}</span>
            </label>
          ))}
        </div>
      )}

      {busy && <p className="mt-4 text-[11px] text-muted-foreground">{t('print.preparing')}</p>}
      {error && <p role="alert" className="mt-4 text-[11px] text-destructive">{error}</p>}

      <div className="print-sheet mx-auto mt-6 bg-white p-[8mm]" data-testid="print-sheet">
        <div className="print-grid" style={{ gridTemplateColumns: `repeat(${layout.columns}, minmax(0, 1fr))` }}>
          {shown.map((code) => (
            <div className="print-label" key={code} data-testid="print-label" data-code={code}>
              <QrImage code={code} url={`${location.origin}/b/${code}`} size={96} mono />
              <span className="print-wordmark">KELLERKIND</span>
            </div>
          ))}
        </div>
      </div>
      <p className="mt-3 text-center text-[11px] text-muted-foreground print-controls">
        {t('print.pageInfo', { count: shown.length, columns: layout.columns, rows: layout.rows })}
      </p>
      <Button className="cta mt-4 print-controls" data-testid="print-button" onClick={() => window.print()}>
        <Printer size={17} /> {t('action.print')}
      </Button>
    </section>
  )
}
