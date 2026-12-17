import { useCallback } from 'react'
import { createFileRoute, useNavigate } from '@tanstack/react-router'
import { useT } from '@/lib/i18n'
import { Scanner } from '@/components/Scanner'

export const Route = createFileRoute('/scan')({
  component: ScanScreen,
})

function ScanScreen() {
  const t = useT()
  const navigate = useNavigate()
  const onDetected = useCallback((code: string | null, payload?: string) => {
    void navigate({
      to: '/b/$code',
      params: { code: code ?? '-' },
      search: { payload },
    })
  }, [navigate])

  return (
    <section className="px-5 pb-28 pt-6">
      <div className="mb-5 flex items-end justify-between">
        <div>
          <p className="eyebrow mb-2">{t('route.scan.eyebrow')}</p>
          <h1 className="display-title">{t('scan.title')}<span className="text-primary">.</span></h1>
        </div>
      </div>

      <Scanner onDetected={onDetected} />
    </section>
  )
}
