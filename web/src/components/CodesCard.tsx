import { useState, type FormEvent } from 'react'
import { QrCode } from 'lucide-react'
import { api, errorMessage } from '@/lib/api'
import { useT } from '@/lib/i18n'
import { useReplicaList } from '@/replica/hooks'
import { validateBatchCount } from '@/replica/validation'
import type { CodeRow } from '@/replica/types'
import { Card, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Field, FormError, inputClass } from '@/components/forms'

export function CodesCard() {
  const t = useT()
  const codes = useReplicaList<CodeRow>('code')
  const [count, setCount] = useState('24')
  const [received, setReceived] = useState<string[]>([])
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const unused = codes.filter((code) => !code.box_id && !code.retired_at).length

  async function request(event: FormEvent) {
    event.preventDefault()
    const problem = validateBatchCount(Number(count))
    if (problem) { setError(t(problem)); return }
    setBusy(true)
    setError('')
    try {
      const result = await api.post<{ codes: string[] }>('/codes/batch', { count: Number(count) })
      setReceived(result.codes)
    } catch (cause) {
      setError(errorMessage(cause))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Card className="p-5" data-testid="codes-card">
      <CardTitle className="flex items-center gap-2"><QrCode size={18} className="text-primary" />{t('codes.title')}</CardTitle>
      <p className="mt-2 text-[11px] text-muted-foreground">{t('codes.hint')}</p>
      <p className="mt-1 text-[11px] text-primary">{t('codes.available', { count: unused })}</p>
      <form onSubmit={(event) => void request(event)} className="mt-4 flex items-end gap-2">
        <div className="flex-1">
          <Field label={t('codes.count')}>
            <input className={inputClass} type="number" min={1} max={104} value={count}
              onChange={(event) => setCount(event.target.value)} aria-label={t('codes.count')} />
          </Field>
        </div>
        <Button type="submit" disabled={busy}>{busy ? t('codes.requesting') : t('codes.request')}</Button>
      </form>
      {received.length > 0 && (
        <p className="mt-3 text-[11px] text-primary" data-testid="codes-received">{t('codes.batchDone', { count: received.length })}</p>
      )}
      <FormError>{error}</FormError>
    </Card>
  )
}
