import { useCallback, useState } from 'react'
import { createFileRoute, useNavigate } from '@tanstack/react-router'
import { useT } from '@/lib/i18n'
import { useOnline } from '@/lib/online'
import { useReplicaList } from '@/replica/hooks'
import type { CodeRow } from '@/replica/types'
import { Card } from '@/components/ui/card'
import { Scanner } from '@/components/Scanner'
import { BoxForm } from '@/components/BoxForm'

export const Route = createFileRoute('/scan')({
  component: ScanScreen,
})

function ScanScreen() {
  const t = useT()
  const online = useOnline()
  const navigate = useNavigate()
  const codes = useReplicaList<CodeRow>('code', false)
  const [unused, setUnused] = useState<string | null>(null)
  const [unknown, setUnknown] = useState<string | null>(null)

  const onDetected = useCallback((code: string) => {
    const row = codes.find((item) => item.code === code && !item.deleted_at)
    setUnknown(null)
    if (!row) {
      setUnused(null)
      setUnknown(code)
      return
    }
    if (row.box_id) void navigate({ to: '/b/$code', params: { code } })
    else setUnused(code)
  }, [codes, navigate])

  const unusedRow = codes.find((row) => row.code === unused && !row.deleted_at)

  return (
    <section className="px-5 pb-28 pt-6">
      <div className="mb-5 flex items-end justify-between">
        <div>
          <p className="eyebrow mb-2">{t('route.scan.eyebrow')}</p>
          <h1 className="display-title">{t('scan.title')}<span className="text-primary">.</span></h1>
        </div>
      </div>

      <Scanner onDetected={onDetected} />

      {unused && unusedRow && (
        <Card className="mt-4 p-5" data-testid="create-box-sheet">
          <p className="text-[13px] font-semibold">{t('scan.unused')}</p>
          <p className="code mt-1 text-primary">{unused}</p>
          <div className="mt-4"><BoxForm codeId={unusedRow.id} /></div>
        </Card>
      )}
      {unknown && (
        <Card className="mt-4 p-5" data-testid="unknown-code" role="alert">
          <p className="text-[13px] font-semibold">{online ? t('codes.unknown') : t('codes.offlineUnknown')}</p>
          <p className="code mt-1 text-muted-foreground">{unknown}</p>
        </Card>
      )}
    </section>
  )
}
