import { useEffect, useState } from 'react'
import { createFileRoute, useNavigate } from '@tanstack/react-router'
import { useForm } from '@tanstack/react-form'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { KeyRound } from 'lucide-react'
import { api, ApiError } from '@/lib/api'
import { cacheMe, meQuery, normalizeMe, type Me } from '@/lib/auth'
import { adoptAccountLocale, useT } from '@/lib/i18n'
import { useOnline } from '@/lib/online'
import {
  autofillSupported,
  passkeyApi,
  registerPasskey,
  signPasskey,
  webauthnSupported,
  type LoginResult,
} from '@/lib/webauthn'
import { AuthShell, OfflineNotice } from '@/components/AuthShell'
import { PasskeyHelp } from '@/components/PasskeyHelp'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'

export const Route = createFileRoute('/login')({
  component: LoginScreen,
})

const OFFERED = 'kellerkind:passkey-offered'

function LoginScreen() {
  const t = useT()
  const online = useOnline()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const [withPassword, setWithPassword] = useState(false)
  const [needsCode, setNeedsCode] = useState(false)
  const [offer, setOffer] = useState(false)
  const [error, setError] = useState('')

  const enter = async (result: LoginResult) => {
    const me = normalizeMe({ authenticated: true, ...result } as Me)
    queryClient.setQueryData(meQuery.queryKey, me)
    cacheMe(me)
    adoptAccountLocale(me.locale)
    if (me.has_passkey === false && webauthnSupported() && !localStorage.getItem(OFFERED)) {
      setOffer(true)
      return
    }
    navigate({ to: me.two_factor_setup_required ? '/more/account' : '/scan' })
  }

  const errorText = (cause: unknown): string => {
    if (!online) return t('login.error.offline')
    if (cause instanceof ApiError) {
      if (cause.code === 'offline' || cause.status === 0) return t('login.error.offline')
      if (cause.code === 'rate_limited') return t('login.error.locked')
      if (cause.code === 'unauthorized') return t('login.error.invalid')
      if (cause.code === 'invalid_code') return t('login.error.code')
    }
    return t('login.error.generic')
  }

  const login = useMutation({
    mutationFn: (value: { username: string; password: string; totp?: string }) =>
      api.post<LoginResult>('/login', value),
    onSuccess: (result) => {
      setError('')
      void enter(result)
    },
    onError: (cause) => {
      if (cause instanceof ApiError && cause.code === 'totp_required') {
        setNeedsCode(true)
        setError('')
        return
      }
      setError(errorText(cause))
    },
  })

  const passkey = useMutation({
    mutationFn: async () => {
      const begin = await passkeyApi.loginBegin()
      const credential = await signPasskey(begin)
      return passkeyApi.loginFinish({ session_id: begin.session_id, credential })
    },
    onSuccess: (result) => {
      setError('')
      void enter(result)
    },
    onError: (cause) => {
      setError(cause instanceof ApiError ? errorText(cause) : t('login.passkey.failed.login'))
    },
  })

  const create = useMutation({
    mutationFn: async () => {
      const begin = await passkeyApi.addBegin()
      const body = await registerPasskey(begin, t('login.passkey.create'))
      await passkeyApi.addFinish(body)
    },
    onSuccess: () => {
      localStorage.setItem(OFFERED, '1')
      queryClient.invalidateQueries({ queryKey: meQuery.queryKey })
      navigate({ to: '/scan' })
    },
    onError: () => setError(t('login.passkey.failed')),
  })

  const form = useForm({
    defaultValues: { username: '', password: '', code: '' },
    onSubmit: ({ value }) => {
      setError('')
      login.mutate({ username: value.username, password: value.password, ...(needsCode ? { totp: value.code } : {}) })
    },
  })

  // Conditional UI: saved passkeys appear in the username field's suggestions.
  useEffect(() => {
    if (!withPassword || !webauthnSupported()) return
    let alive = true
    void autofillSupported().then((ok) => {
      if (ok && alive) void passkey.mutateAsync().catch(() => {
        passkey.reset()
        setError('')
      })
    })
    return () => {
      alive = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [withPassword])

  if (offer) {
    return (
      <AuthShell eyebrow="route.login.eyebrow" title={t('login.passkey.offer.title')} detail={t('login.passkey.offer.text')}>
        <Button size="cta" disabled={create.isPending} onClick={() => create.mutate()}>
          <KeyRound size={17} />
          {t('login.passkey.create')}
        </Button>
        <Button
          size="cta"
          variant="outline"
          onClick={() => {
            localStorage.setItem(OFFERED, '1')
            navigate({ to: '/scan' })
          }}
        >
          {t('login.passkey.later')}
        </Button>
        {error && <p role="alert" className="text-center text-[12px] text-destructive">{error}</p>}
      </AuthShell>
    )
  }

  const showForm = withPassword || needsCode || !webauthnSupported()

  return (
    <AuthShell eyebrow="route.login.eyebrow" title={t('route.login.title')} detail={t('empty.login')}>
      {!online && <OfflineNotice text={t('login.error.offline')} />}
      {webauthnSupported() && !needsCode && (
        <>
          <Button size="cta" disabled={passkey.isPending} onClick={() => passkey.mutate()}>
            <KeyRound size={17} />
            {t('action.passkey')}
          </Button>
          {passkey.isError && !(passkey.error instanceof ApiError) && <PasskeyHelp />}
        </>
      )}
      {!showForm && (
        <button
          type="button"
          className="relative min-h-12 text-center text-[13px] text-muted-foreground underline underline-offset-4 after:absolute after:-inset-y-2 after:inset-x-0"
          onClick={() => setWithPassword(true)}
        >
          {t('login.password.switch')}
        </button>
      )}
      {showForm && <form
        className="mt-2 flex flex-col gap-3 border-t border-white/[.08] pt-5"
        onSubmit={(event) => {
          event.preventDefault()
          void form.handleSubmit()
        }}
      >
        <p className="eyebrow">{t('login.password.title')}</p>
        <form.Field name="username">
          {(field) => (
            <div className="space-y-1.5">
              <Label htmlFor={field.name}>{t('login.username')}</Label>
              <Input
                id={field.name}
                autoComplete="username webauthn"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                value={field.state.value}
                onChange={(event) => field.handleChange(event.target.value)}
                required
              />
            </div>
          )}
        </form.Field>
        <form.Field name="password">
          {(field) => (
            <div className="space-y-1.5">
              <Label htmlFor={field.name}>{t('login.password')}</Label>
              <Input
                id={field.name}
                type="password"
                autoComplete="current-password"
                value={field.state.value}
                onChange={(event) => field.handleChange(event.target.value)}
                required
              />
            </div>
          )}
        </form.Field>
        {needsCode && (
          <form.Field name="code">
            {(field) => (
              <div className="space-y-1.5">
                <Label htmlFor={field.name}>{t('login.code')}</Label>
                <Input
                  id={field.name}
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  value={field.state.value}
                  onChange={(event) => field.handleChange(event.target.value)}
                  required
                />
                <p className="text-[11px] text-muted-foreground">{t('login.code.hint')}</p>
              </div>
            )}
          </form.Field>
        )}
        {error && <p role="alert" className="text-[12px] text-destructive">{error}</p>}
        <Button type="submit" size="cta" variant={webauthnSupported() && !needsCode ? 'outline' : 'default'} disabled={login.isPending}>
          {needsCode ? t('login.code.confirm') : t('login.signin')}
        </Button>
      </form>}
    </AuthShell>
  )
}
