import { useState } from 'react'
import { createFileRoute } from '@tanstack/react-router'
import { useMutation } from '@tanstack/react-query'
import { api, ApiError } from '@/lib/api'
import { useT } from '@/lib/i18n'
import { AuthShell } from '@/components/AuthShell'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'

export const Route = createFileRoute('/device')({
  component: DeviceScreen,
})

// ADR 0027: approves the CLI device login shown in the terminal.
function DeviceScreen() {
  const t = useT()
  const [code, setCode] = useState('')
  const [error, setError] = useState('')
  const [checked, setChecked] = useState<string | null>(null)
  const lookup = useMutation({
    mutationFn: (userCode: string) =>
      api.get<{ name: string }>(`/auth/device?userCode=${encodeURIComponent(userCode)}`),
    onSuccess: (data, userCode) => {
      setError('')
      setChecked(userCode)
      setDeviceName(data.name)
    },
    onError: () => {
      setChecked(null)
      setError(t('device.error.unknown'))
    },
  })
  const [deviceName, setDeviceName] = useState('')
  const approve = useMutation({
    mutationFn: (userCode: string) => api.post<void>('/auth/device/approve', { userCode }),
    onSuccess: () => setError(''),
    onError: (cause) => {
      setError(cause instanceof ApiError && cause.status === 404 ? t('device.error.unknown') : t('device.error.generic'))
    },
  })

  return (
    <AuthShell eyebrow="device.eyebrow" title={t('device.title')} detail={t('device.detail')}>
      <form
        className="flex flex-col gap-3"
        onSubmit={(event) => {
          event.preventDefault()
          const value = code.trim()
          if (checked !== value) {
            lookup.mutate(value)
            return
          }
          approve.mutate(value)
        }}
      >
        <Label htmlFor="device-code">{t('device.code')}</Label>
        <Input
          id="device-code"
          autoComplete="one-time-code"
          autoCapitalize="characters"
          spellCheck={false}
          value={code}
          onChange={(event) => setCode(event.target.value)}
          required
        />
        {checked && deviceName && (
          <p role="status" className="text-sm">
            {t('device.confirm', { name: deviceName })}
          </p>
        )}
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        {approve.isSuccess && <p role="status" className="text-sm">{t('device.done')}</p>}
        <Button type="submit" disabled={approve.isPending || lookup.isPending || code.trim() === ''}>
          {checked === code.trim() ? t('device.approve') : t('device.check')}
        </Button>
      </form>
    </AuthShell>
  )
}
