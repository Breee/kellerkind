import { useEffect, useState } from 'react'
import { createFileRoute, Link, useNavigate } from '@tanstack/react-router'
import { useForm } from '@tanstack/react-form'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { KeyRound } from 'lucide-react'
import { api, ApiError, errorMessage } from '@/lib/api'
import { cacheMe, meQuery, normalizeMe } from '@/lib/auth'
import { adoptAccountLocale, useT } from '@/lib/i18n'
import { useOnline } from '@/lib/online'
import { passkeyApi, registerPasskey, webauthnSupported, type SetupResult } from '@/lib/webauthn'
import { AuthShell, OfflineNotice } from '@/components/AuthShell'
import { PasskeyHelp } from '@/components/PasskeyHelp'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'

const MIN_PASSWORD = 10

interface SetupInfo {
  username: string
  display_name: string
  locale?: string
  valid: boolean
}

export const Route = createFileRoute('/setup/$token')({
  loader: async ({ params }): Promise<SetupInfo> => {
    try {
      const info = await api.get<SetupInfo>(`/setup/${encodeURIComponent(params.token)}`)
      return { ...info, valid: info.valid !== false }
    } catch {
      return { username: '', display_name: '', valid: false }
    }
  },
  component: SetupScreen,
})

function SetupScreen() {
  const t = useT()
  const online = useOnline()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const { token } = Route.useParams()
  const info = Route.useLoaderData()
  const [saved, setSaved] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    if (info.valid && info.locale) adoptAccountLocale(info.locale)
  }, [info.valid, info.locale])

  const enter = async (result: SetupResult) => {
    const raw = await queryClient.fetchQuery({ ...meQuery, staleTime: 0 })
    const me = normalizeMe({
      ...raw,
      two_factor_setup_required: result.two_factor_setup_required || raw.two_factor_setup_required,
    })
    cacheMe(me)
    adoptAccountLocale(me.locale)
    navigate({ to: me.two_factor_setup_required ? '/more/account' : '/scan' })
  }

  const failure = (cause: unknown): string => {
    if (!online || (cause instanceof ApiError && (cause.code === 'offline' || cause.status === 0))) {
      return t('setup.offline')
    }
    return cause instanceof ApiError && cause.code === 'rate_limited'
      ? t('login.error.locked')
      : errorMessage(cause)
  }

  const save = useMutation({
    mutationFn: (password: string) => api.post<SetupResult>(`/setup/${encodeURIComponent(token)}`, { password }),
    onSuccess: (result) => {
      setError('')
      if (result.signed_in) void enter(result)
      else setSaved(true)
    },
    onError: (cause) => setError(failure(cause)),
  })

  const passkey = useMutation({
    mutationFn: async () => {
      const begin = await passkeyApi.setupBegin(token)
      const body = await registerPasskey(begin)
      return passkeyApi.setupFinish(token, body)
    },
    onSuccess: (result) => {
      setError('')
      void enter(result)
    },
    onError: (cause) => setError(cause instanceof ApiError ? failure(cause) : t('login.passkey.failed')),
  })

  const form = useForm({
    defaultValues: { password: '', repeat: '' },
    onSubmit: ({ value }) => {
      setError('')
      if (value.password === value.repeat) save.mutate(value.password)
    },
  })

  if (!info.valid) {
    return (
      <AuthShell eyebrow="route.setup.eyebrow" title={t('setup.invalid.title')} detail={t('setup.invalid.text')}>
        <Link to="/login" className="cta">
          {t('setup.to.login')}
        </Link>
      </AuthShell>
    )
  }

  const name = info.display_name || info.username
  if (saved) {
    return (
      <AuthShell eyebrow="route.setup.eyebrow" title={t('setup.done.title')} detail={t('setup.done.text')}>
        <Link to="/login" className="cta">
          {t('setup.to.login')}
        </Link>
      </AuthShell>
    )
  }

  return (
    <AuthShell
      eyebrow="route.setup.eyebrow"
      title={t('setup.hello', { name })}
      detail={t('setup.intro', { user: info.username })}
    >
      {!online && <OfflineNotice text={t('setup.offline')} />}
      {webauthnSupported() && (
        <>
          <Button size="cta" disabled={passkey.isPending || save.isPending} onClick={() => passkey.mutate()}>
            <KeyRound size={17} />
            {t('setup.passkey')}
          </Button>
          <p className="px-2 text-center text-[11px] leading-relaxed text-muted-foreground">{t('setup.passkey.hint')}</p>
          {passkey.isError && !(passkey.error instanceof ApiError) && <PasskeyHelp />}
          <p className="eyebrow mt-2 text-center">{t('setup.or.password')}</p>
        </>
      )}
      <form
        className="flex flex-col gap-3"
        onSubmit={(event) => {
          event.preventDefault()
          void form.handleSubmit()
        }}
      >
        <form.Field name="password">
          {(field) => (
            <div className="space-y-1.5">
              <Label htmlFor={field.name}>{t('setup.password.label', { n: MIN_PASSWORD })}</Label>
              <Input
                id={field.name}
                type="password"
                autoComplete="new-password"
                minLength={MIN_PASSWORD}
                maxLength={200}
                required
                value={field.state.value}
                onChange={(event) => field.handleChange(event.target.value)}
              />
            </div>
          )}
        </form.Field>
        <form.Field name="repeat">
          {(field) => {
            const mismatch =
              field.state.value !== '' && field.state.value !== form.getFieldValue('password')
            return (
              <div className="space-y-1.5">
                <Label htmlFor={field.name}>{t('setup.repeat')}</Label>
                <Input
                  id={field.name}
                  type="password"
                  autoComplete="new-password"
                  required
                  aria-invalid={mismatch}
                  value={field.state.value}
                  onChange={(event) => field.handleChange(event.target.value)}
                />
                {mismatch && <p className="text-[12px] text-destructive">{t('setup.mismatch')}</p>}
              </div>
            )
          }}
        </form.Field>
        {error && <p role="alert" className="text-[12px] text-destructive">{error}</p>}
        <Button type="submit" size="cta" variant={webauthnSupported() ? 'outline' : 'default'} disabled={save.isPending || passkey.isPending}>
          {t('setup.save')}
        </Button>
      </form>
    </AuthShell>
  )
}
