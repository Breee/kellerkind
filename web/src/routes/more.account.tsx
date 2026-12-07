import { useEffect, useState } from 'react'
import { createFileRoute, useNavigate } from '@tanstack/react-router'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import QRCode from 'qrcode'
import { Copy, Fingerprint, KeyRound, LogOut, MonitorSmartphone, ShieldCheck } from 'lucide-react'
import { api, ApiError, errorMessage } from '@/lib/api'
import { logout, meQuery } from '@/lib/auth'
import { copyText } from '@/lib/clipboard'
import { formatDate, useT } from '@/lib/i18n'
import { useOnline } from '@/lib/online'
import { setTourState } from '@/replica/db'
import { passkeysQuery, sessionsQuery, type Session } from '@/lib/queries'
import { passkeyApi, registerPasskey, webauthnSupported, type PasskeyRecord } from '@/lib/webauthn'
import { LanguageToggle } from '@/components/LanguageToggle'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardText, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'

export const Route = createFileRoute('/more/account')({
  component: AccountScreen,
})

function codeError(cause: unknown, t: (key: 'account.totp.error') => string): string {
  return cause instanceof ApiError && cause.code === 'invalid_code' ? t('account.totp.error') : errorMessage(cause)
}

function deviceName(userAgent: string, unknownLabel: string): string {
  const browser = /Edg\//.test(userAgent)
    ? 'Edge'
    : /Firefox\//.test(userAgent)
      ? 'Firefox'
      : /Chrome\//.test(userAgent)
        ? 'Chrome'
        : /Safari\//.test(userAgent)
          ? 'Safari'
          : ''
  const system = /iPhone|iPad/.test(userAgent)
    ? 'iOS'
    : /Android/.test(userAgent)
      ? 'Android'
      : /Mac OS X/.test(userAgent)
        ? 'macOS'
        : /Windows/.test(userAgent)
          ? 'Windows'
          : /Linux/.test(userAgent)
            ? 'Linux'
            : ''
  return [browser, system].filter(Boolean).join(' · ') || unknownLabel
}

async function replayTour() {
  await setTourState({ done: false, step: 0 })
}

function AccountScreen() {
  const t = useT()
  const online = useOnline()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const { data: me } = useQuery(meQuery)
  const { data: sessions = [] } = useQuery(sessionsQuery)
  const { data: passkeys = [] } = useQuery(passkeysQuery)
  const [notice, setNotice] = useState('')

  return (
    <section className="px-5 pb-28 pt-6">
      <div className="mb-6">
        <p className="eyebrow mb-2">{t('route.account.eyebrow')}</p>
        <h1 className="display-title">
          {t('route.account.heading')}
          <span className="text-primary">.</span>
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">{t('empty.account')}</p>
      </div>

      {me?.two_factor_setup_required && (
        <p role="alert" className="card mb-4 border-primary/30 p-4 text-[12px] leading-relaxed">
          {t('account.twofa.required')}
        </p>
      )}
      {!online && (
        <p role="status" className="card mb-4 border-warning/20 p-4 text-[12px] text-warning">
          {t('account.offline')}
        </p>
      )}
      {notice && (
        <p role="status" className="card mb-4 border-primary/30 p-4 text-[12px]">
          {notice}
        </p>
      )}

      <Card className="mb-4 p-4">
        <p className="eyebrow mb-3">{t('account.signedIn')}</p>
        <p className="text-[14px] font-semibold" data-testid="account-name">{me?.display_name || me?.username || '—'}</p>
        {me?.display_name && me.display_name !== me.username && <p className="mt-1 text-[11px] text-muted-foreground" data-testid="account-username">{me.username}</p>}
        <div className="mt-3 flex items-center gap-2">
          <Badge variant="primary">{t(me?.role === 'admin' ? 'role.admin' : 'role.member')}</Badge>
          {me?.has_totp && <Badge>{t('account.totp.title')}</Badge>}
          {me?.has_passkey && <Badge>{t('account.passkeys.title')}</Badge>}
        </div>
      </Card>

      <Card className="mb-4 p-4">
        <p className="eyebrow mb-3">{t('lang.title')}</p>
        <LanguageToggle />
      </Card>

      <Card className="mb-4 p-4">
        <p className="eyebrow mb-3">{t('tour.replay.title')}</p>
        <Button variant="outline" className="w-full" data-testid="tour-replay" onClick={() => void replayTour().then(() => setNotice(t('tour.replay.started')))}>
          {t('tour.replay.button')}
        </Button>
      </Card>

      {me?.has_password !== false && <PasswordCard online={online} onNotice={setNotice} />}
      <PasskeysCard
        online={online}
        me={me}
        passkeys={passkeys}
        onNotice={setNotice}
      />
      <TotpCard online={online} hasTotp={!!me?.has_totp} onNotice={setNotice} />
      <SessionsCard online={online} sessions={sessions} onNotice={setNotice} />

      <Button
        variant="outline"
        className="mt-5 w-full"
        onClick={() => {
          void logout(queryClient).then(() => navigate({ to: '/login' }))
        }}
      >
        <LogOut size={16} />
        {t('action.logout')}
      </Button>
    </section>
  )
}

function PasswordCard({ online, onNotice }: { online: boolean; onNotice: (text: string) => void }) {
  const t = useT()
  const queryClient = useQueryClient()
  const [current, setCurrent] = useState('')
  const [password, setPassword] = useState('')
  const [repeat, setRepeat] = useState('')
  const [error, setError] = useState('')
  const mismatch = repeat !== '' && repeat !== password

  const change = useMutation({
    mutationFn: () => api.put('/me/password', { current_password: current, new_password: password }),
    onSuccess: () => {
      setCurrent('')
      setPassword('')
      setRepeat('')
      setError('')
      void queryClient.invalidateQueries({ queryKey: meQuery.queryKey })
      onNotice(t('account.password.done'))
    },
    onError: (cause) => setError(errorMessage(cause)),
  })

  return (
    <Card className="mb-4 p-4">
      <CardTitle className="flex items-center gap-2">
        <KeyRound size={17} className="text-primary" />
        {t('account.password.title')}
      </CardTitle>
      <CardText className="mt-1">{t('account.password.hint')}</CardText>
      <form
        className="mt-4 flex flex-col gap-3"
        onSubmit={(event) => {
          event.preventDefault()
          if (!mismatch) change.mutate()
        }}
      >
        <div className="space-y-1.5">
          <Label htmlFor="pw-current">{t('account.password.current')}</Label>
          <Input id="pw-current" type="password" autoComplete="current-password" required value={current} onChange={(e) => setCurrent(e.target.value)} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="pw-new">{t('account.password.new')}</Label>
          <Input id="pw-new" type="password" autoComplete="new-password" minLength={10} required value={password} onChange={(e) => setPassword(e.target.value)} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="pw-repeat">{t('account.password.repeat')}</Label>
          <Input id="pw-repeat" type="password" autoComplete="new-password" required aria-invalid={mismatch} value={repeat} onChange={(e) => setRepeat(e.target.value)} />
          {mismatch && <p className="text-[12px] text-destructive">{t('setup.mismatch')}</p>}
        </div>
        {error && <p role="alert" className="text-[12px] text-destructive">{error}</p>}
        <Button type="submit" disabled={!online || change.isPending || mismatch} className="w-full">
          {t('account.password.save')}
        </Button>
      </form>
    </Card>
  )
}

function PasskeysCard({
  online,
  me,
  passkeys,
  onNotice,
}: {
  online: boolean
  me?: { has_totp?: boolean; has_password?: boolean }
  passkeys: PasskeyRecord[]
  onNotice: (text: string) => void
}) {
  const t = useT()
  const queryClient = useQueryClient()
  const [name, setName] = useState('')
  const [error, setError] = useState('')
  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: passkeysQuery.queryKey })
    void queryClient.invalidateQueries({ queryKey: meQuery.queryKey })
  }

  const add = useMutation({
    mutationFn: async () => {
      const begin = await passkeyApi.addBegin()
      const body = await registerPasskey(begin, name || undefined)
      await passkeyApi.addFinish(body)
    },
    onSuccess: () => {
      setName('')
      setError('')
      refresh()
      onNotice(t('account.passkeys.added'))
    },
    onError: (cause) => setError(cause instanceof ApiError ? errorMessage(cause) : t('login.passkey.failed')),
  })

  const remove = useMutation({
    mutationFn: (id: string) => api.delete(`/me/passkey/${encodeURIComponent(id)}`),
    onSuccess: refresh,
    onError: (cause) => setError(errorMessage(cause)),
  })

  const lastFactor = passkeys.length === 1 && !me?.has_totp && me?.has_password === false

  return (
    <Card className="mb-4 p-4">
      <CardTitle className="flex items-center gap-2">
        <Fingerprint size={17} className="text-primary" />
        {t('account.passkeys.title')}
      </CardTitle>
      {passkeys.length === 0 ? (
        <CardText className="mt-2">{t('account.passkeys.empty')}</CardText>
      ) : (
        <div className="mt-3 divide-y divide-white/[.06]">
          {passkeys.map((key) => (
            <div key={key.id} className="flex items-center gap-2 py-3 first:pt-0">
              <div className="min-w-0 flex-1">
                <p className="truncate text-[12px] font-semibold">{key.name || t('account.passkeys.name')}</p>
                <p className="mt-1 text-[10px] text-muted-foreground">
                  {t('account.passkeys.created', { when: formatDate(key.created_at) })}
                  {key.last_used_at ? ` · ${t('account.passkeys.used', { when: formatDate(key.last_used_at) })}` : ''}
                </p>
              </div>
              <Button
                variant="ghost"
                size="icon"
                aria-label={t('account.passkeys.delete', { name: key.name || t('account.passkeys.name') })}
                title={lastFactor ? t('account.passkeys.last') : undefined}
                disabled={!online || remove.isPending || lastFactor}
                onClick={() => {
                  if (window.confirm(t('account.passkeys.confirm'))) remove.mutate(String(key.id))
                }}
              >
                ×
              </Button>
            </div>
          ))}
        </div>
      )}
      {webauthnSupported() ? (
        <form
          className="mt-4 flex items-end gap-2"
          onSubmit={(event) => {
            event.preventDefault()
            add.mutate()
          }}
        >
          <div className="min-w-0 flex-1 space-y-1.5">
            <Label htmlFor="key-name">{t('account.passkeys.name')}</Label>
            <Input id="key-name" value={name} maxLength={60} placeholder={t('account.passkeys.name.hint')} onChange={(e) => setName(e.target.value)} />
          </div>
          <Button type="submit" disabled={!online || add.isPending} className="shrink-0">
            {t('account.passkeys.add')}
          </Button>
        </form>
      ) : (
        <CardText className="mt-3">{t('account.passkeys.unsupported')}</CardText>
      )}
      {error && <p role="alert" className="mt-3 text-[12px] text-destructive">{error}</p>}
    </Card>
  )
}

function TotpCard({ online, hasTotp, onNotice }: { online: boolean; hasTotp: boolean; onNotice: (text: string) => void }) {
  const t = useT()
  const queryClient = useQueryClient()
  const [enrolment, setEnrolment] = useState<{ secret: string; url: string } | null>(null)
  const [qr, setQr] = useState('')
  const [recovery, setRecovery] = useState<string[] | null>(null)
  const [code, setCode] = useState('')
  const [error, setError] = useState('')

  useEffect(() => {
    if (!enrolment) return
    let alive = true
    void QRCode.toDataURL(enrolment.url, { width: 192, margin: 1 }).then((url) => {
      if (alive) setQr(url)
    })
    return () => {
      alive = false
    }
  }, [enrolment])

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: meQuery.queryKey })
  }

  const begin = useMutation({
    mutationFn: () => api.post<{ secret: string; url: string }>('/me/totp'),
    onSuccess: (result) => {
      setEnrolment(result)
      setError('')
    },
    onError: (cause) => setError(errorMessage(cause)),
  })
  const confirm = useMutation({
    mutationFn: () => api.post<{ recovery_codes: string[] }>('/me/totp/confirm', { code }),
    onSuccess: (result) => {
      setRecovery(result.recovery_codes)
      setEnrolment(null)
      setCode('')
      setError('')
      refresh()
    },
    onError: (cause) => setError(codeError(cause, t)),
  })
  const disable = useMutation({
    mutationFn: () => api.post('/me/totp/disable', { code }),
    onSuccess: () => {
      setCode('')
      setRecovery(null)
      setError('')
      refresh()
      onNotice(t('account.totp.disabled'))
    },
    onError: (cause) => setError(codeError(cause, t)),
  })

  return (
    <Card className="mb-4 p-4">
      <CardTitle className="flex items-center gap-2">
        <ShieldCheck size={17} className="text-primary" />
        {t('account.totp.title')}
      </CardTitle>
      <CardText className="mt-1">{t('account.totp.hint')}</CardText>

      {recovery && (
        <div className="mt-4 space-y-2 rounded-xl border border-primary/30 bg-secondary/40 p-3">
          <p className="text-[12px] font-semibold">{t('account.totp.recovery.title')}</p>
          <p className="text-[11px] text-muted-foreground">{t('account.totp.recovery.hint')}</p>
          <ul className="grid grid-cols-2 gap-1 font-mono text-[11px]">
            {recovery.map((value) => (
              <li key={value}>{value}</li>
            ))}
          </ul>
          <Button variant="outline" size="default" onClick={() => void copyText(recovery.join('\n'))}>
            <Copy size={14} />
            {t('account.totp.recovery.copy')}
          </Button>
        </div>
      )}

      {hasTotp ? (
        <form
          className="mt-4 flex flex-col gap-3"
          onSubmit={(event) => {
            event.preventDefault()
            disable.mutate()
          }}
        >
          <div className="space-y-1.5">
            <Label htmlFor="totp-disable">{t('account.totp.disable.code')}</Label>
            <Input id="totp-disable" value={code} autoComplete="one-time-code" required onChange={(e) => setCode(e.target.value)} />
          </div>
          {error && <p role="alert" className="text-[12px] text-destructive">{error}</p>}
          <Button type="submit" variant="outline" disabled={!online || disable.isPending} className="w-full">
            {t('account.totp.disable')}
          </Button>
        </form>
      ) : enrolment ? (
        <form
          className="mt-4 flex flex-col gap-3"
          onSubmit={(event) => {
            event.preventDefault()
            confirm.mutate()
          }}
        >
          <p className="text-[12px] text-muted-foreground">{t('account.totp.scan')}</p>
          {qr && <img src={qr} alt="" className="w-fit rounded-xl bg-white p-2" width={208} height={208} />}
          <p className="break-all font-mono text-[10px] text-muted-foreground">
            {t('account.totp.secret', { secret: enrolment.secret })}
          </p>
          <div className="space-y-1.5">
            <Label htmlFor="totp-code">{t('account.totp.code')}</Label>
            <Input id="totp-code" value={code} inputMode="numeric" autoComplete="one-time-code" required onChange={(e) => setCode(e.target.value)} />
          </div>
          {error && <p role="alert" className="text-[12px] text-destructive">{error}</p>}
          <Button type="submit" disabled={!online || confirm.isPending} className="w-full">
            {t('account.totp.activate')}
          </Button>
        </form>
      ) : (
        <Button className="mt-4 w-full" disabled={!online || begin.isPending} onClick={() => begin.mutate()}>
          {t('account.totp.enable')}
        </Button>
      )}
      {error && !hasTotp && !enrolment && <p role="alert" className="mt-2 text-[12px] text-destructive">{error}</p>}
    </Card>
  )
}

function SessionsCard({
  online,
  sessions,
  onNotice,
}: {
  online: boolean
  sessions: Session[]
  onNotice: (text: string) => void
}) {
  const t = useT()
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const refresh = () => void queryClient.invalidateQueries({ queryKey: sessionsQuery.queryKey })

  const end = useMutation({
    mutationFn: (session: Session) => api.delete(`/me/sessions/${encodeURIComponent(session.id)}`),
    onSuccess: (_, session) => {
      if (session.current) {
        void logout(queryClient).then(() => navigate({ to: '/login' }))
      } else refresh()
    },
  })
  const endOthers = useMutation({
    mutationFn: () => api.delete('/me/sessions'),
    onSuccess: () => {
      refresh()
      onNotice(t('account.sessions.othersDone'))
    },
  })

  return (
    <Card className="mb-4 p-4">
      <CardTitle className="flex items-center gap-2">
        <MonitorSmartphone size={17} className="text-primary" />
        {t('account.sessions.title')}
      </CardTitle>
      <CardText className="mt-1">{t('account.sessions.hint')}</CardText>
      <div className="mt-3 divide-y divide-white/[.06]">
        {sessions.map((session) => (
          <div key={session.id} className="flex items-center gap-2 py-3 first:pt-0">
            <div className="min-w-0 flex-1">
              <p className="truncate text-[12px] font-semibold">
                {deviceName(session.user_agent, t('account.unknown'))}
                {session.current && <span className="ml-2 text-primary">{t('account.sessions.current')}</span>}
              </p>
              <p className="mt-1 text-[10px] text-muted-foreground">
                {t('account.sessions.seen', { when: formatDate(session.last_seen_at) })}
              </p>
            </div>
            <Button
              variant="outline"
              size="default"
              className="shrink-0"
              disabled={!online || end.isPending}
              onClick={() => end.mutate(session)}
            >
              {t('account.sessions.revoke')}
            </Button>
          </div>
        ))}
      </div>
      {sessions.length > 1 && (
        <Button variant="outline" className="mt-3 w-full" disabled={!online || endOthers.isPending} onClick={() => endOthers.mutate()}>
          {t('account.sessions.revokeOthers')}
        </Button>
      )}
    </Card>
  )
}
