import { Link, createFileRoute } from '@tanstack/react-router'
import { ArrowLeft, Printer } from 'lucide-react'
import { useT } from '@/lib/i18n'
import { boxCode } from '@/lib/paths'
import { useReplicaList, useReplicaRow } from '@/replica/hooks'
import type { BoxRow, CodeRow } from '@/replica/types'
import { Button } from '@/components/ui/button'
import { QrImage } from '@/components/QrImage'

export const Route = createFileRoute('/boxes/$id/print')({
  component: BoxPrintScreen,
})

function BoxPrintScreen() {
  const t = useT()
  const { id } = Route.useParams()
  const box = useReplicaRow<BoxRow>('box', id)
  const codes = useReplicaList<CodeRow>('code', false)
  const code = boxCode(codes, id)?.code

  return (
    <section className="px-5 pb-28 pt-6">
      <Link to="/boxes/$id" params={{ id }} className="mb-5 flex min-h-11 items-center gap-2 text-xs text-muted-foreground print-controls">
        <ArrowLeft size={15} /> {box?.name ?? t('boxes.all')}
      </Link>
      <p className="eyebrow mb-2 print-controls">{t('route.boxPrint.eyebrow')}</p>
      <h1 className="display-title print-controls">{t('route.boxPrint.title')}<span className="text-primary">.</span></h1>

      <div className="print-sheet mx-auto mt-6 flex flex-col items-center bg-white p-[10mm]" data-testid="single-label">
        {code ? (
          <>
            <QrImage code={code} url={`${location.origin}/b/${code}`} size={260} mono />
            <span className="print-wordmark print-code">KELLERKIND</span>
          </>
        ) : (
          <p className="text-black print-controls">{t('boxes.unknown')}</p>
        )}
      </div>
      <Button className="cta mt-4 print-controls" data-testid="single-print-button" onClick={() => window.print()}>
        <Printer size={17} /> {t('action.print')}
      </Button>
    </section>
  )
}
