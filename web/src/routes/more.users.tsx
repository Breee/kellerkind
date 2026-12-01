import { useEffect, useState } from 'react'
import { createFileRoute } from '@tanstack/react-router'
import { useForm } from '@tanstack/react-form'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Copy, KeyRound, Plus, ShieldOff, Trash2 } from 'lucide-react'
import { api, errorMessage } from '@/lib/api'
import { meQuery, requireAdmin } from '@/lib/auth'
import { copyText } from '@/lib/clipboard'
import { formatDate, useT } from '@/lib/i18n'
import { useOnline } from '@/lib/online'
import { instanceQuery, usersQuery, type User } from '@/lib/queries'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardText, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { Sheet } from '@/components/Sheet'

export const Route = createFileRoute('/more/users')({
  beforeLoad: ({ context }) => requireAdmin(context.queryClient),
  component: UsersScreen,
})

type Role = 'admin' | 'member'

function UsersScreen() {
  const t = useT()
  const online = useOnline()
  const queryClient = useQueryClient()
  const { data: users = [] } = useQuery(usersQuery)
  const { data: instance } = useQuery(instanceQuery)
  const { data: me } = useQuery(meQuery)
  const [creating, setCreating] = useState(false)
  const [link, setLink] = useState<{ user: string; url: string } | null>(null)
  const [notice, setNotice] = useState('')
  const [copied, setCopied] = useState(false)
  const [error, setError] = useState('')

  const refresh = () => void queryClient.invalidateQueries({ queryKey: usersQuery.queryKey })
  const run = (work: () => Promise<unknown>, message?: string) => {
    setError('')
    if (message) setNotice(message)
    return work().then(refresh).catch((cause: unknown) => setError(errorMessage(cause)))
  }

  const setActive = useMutation({
    mutationFn: ({ id, active }: { id: string; active: boolean }) => api.put(`/users/${id}/active`, { active }),
    onSuccess: refresh,
    onError: (cause) => setError(errorMessage(cause)),
  })
  const setRole = useMutation({
    mutationFn: ({ id, role }: { id: string; role: Role }) => api.put(`/users/${id}/role`, { role }),
    onSuccess: refresh,
    onError: (cause) => setError(errorMessage(cause)),
  })
  const remove = useMutation({
    mutationFn: (user: User) => api.delete(`/users/${user.id}`),
    onSuccess: refresh,
    onError: (cause) => setError(errorMessage(cause)),
  })
  const resetTotp = useMutation({
    mutationFn: (user: User) => api.post(`/users/${user.id}/totp/reset`),
    onSuccess: () => setNotice(t('users.totp.reset.done')),
    onError: (cause) => setError(errorMessage(cause)),
  })
  const newLink = useMutation({
    mutationFn: (user: User) =>
      api.post<{ setup_url: string }>(`/users/${user.id}/setup-link`, {}).then((r) => ({ user: user.username, url: r.setup_url })),
    onSuccess: (value) => { setCopied(false); setLink(value) },
    onError: (cause) => setError(errorMessage(cause)),
  })

  const create = useMutation({
    mutationFn: (value: { username: string; display_name: string; role: Role }) =>
      api.post<{ id: string; setup_url: string }>('/users', value),
    onSuccess: (result, value) => {
      setCreating(false)
      setCopied(false)
      setLink({ user: value.username, url: result.setup_url })
      refresh()
    },
    onError: (cause) => setError(errorMessage(cause)),
  })

  const createForm = useForm({
    defaultValues: { username: '', display_name: '', role: 'member' as Role },
    onSubmit: ({ value }) => create.mutate(value),
  })

  const nameForm = useForm({
    defaultValues: { household_name: instance?.household_name ?? '' },
    onSubmit: ({ value }) =>
      run(() => api.put('/instance', { household_name: value.household_name }), t('users.household.saved')),
  })

  useEffect(() => {
    if (instance?.household_name !== undefined) nameForm.setFieldValue('household_name', instance.household_name)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [instance?.household_name])

  return (
    <section className="px-5 pb-28 pt-6">
      <div className="mb-6 flex items-start justify-between gap-3">
        <div>
          <p className="eyebrow mb-2">{t('route.users.eyebrow')}</p>
          <h1 className="display-title">
            {t('route.users.title')}
            <span className="text-primary">.</span>
          </h1>
        </div>
        <Button size="default" className="shrink-0" disabled={!online} onClick={() => { setError(''); createForm.reset(); setCreating(true) }}>
          <Plus size={16} />
          {t('users.create')}
        </Button>
      </div>

      {!online && <p role="status" className="card mb-4 p-4 text-[12px] text-warning">{t('account.offline')}</p>}
      {notice && <p role="status" className="card mb-4 p-4 text-[12px]">{notice}</p>}
      {error && !creating && <p role="alert" className="card mb-4 border-destructive/30 p-4 text-[12px] text-destructive">{error}</p>}

      <Card className="mb-4 divide-y divide-white/[.06] overflow-hidden">
        {users.length === 0 && <p className="p-4 text-[12px] text-muted-foreground">{t('users.list.empty')}</p>}
        {users.map((user) => (
          <div key={user.id} className={`p-4 ${user.active ? '' : 'opacity-60'}`}>
            <div className="flex items-start gap-3">
              <div className="min-w-0 flex-1">
                <p className="truncate text-[13px] font-semibold">{user.display_name || user.username}</p>
                <p className="mt-1 text-[11px] text-muted-foreground">{user.username}</p>
                <div className="mt-2 flex flex-wrap items-center gap-1.5">
                  <Badge variant="primary">{t(user.role === 'admin' ? 'role.admin' : 'role.member')}</Badge>
                  {!user.active && <Badge>{t('users.inactive')}</Badge>}
                  {user.totp && <Badge>{t('users.totp')}</Badge>}
                </div>
                {user.last_seen_at && (
                  <p className="mt-2 text-[10px] text-muted-foreground">
                    {t('users.lastSeen', { when: formatDate(user.last_seen_at) })}
                  </p>
                )}
              </div>
              <span className="flex shrink-0 items-center gap-2">
                <span className="text-[11px] text-muted-foreground" data-testid="user-state" aria-hidden="true">{t(user.active ? 'users.stateActive' : 'users.stateInactive')}</span>
                <Switch
                  checked={user.active}
                  label={t(user.active ? 'users.deactivate' : 'users.activate', { name: user.username })}
                  disabled={!online || setActive.isPending || user.id === me?.id}
                  onChange={(active) => setActive.mutate({ id: user.id, active })}
                />
              </span>
            </div>
            <div className="mt-3 flex flex-wrap gap-2">
              <select
                aria-label={t('users.role')}
                className="min-h-11 rounded-xl border border-white/[.09] bg-secondary px-3 text-[12px] outline-none"
                value={user.role}
                disabled={!online || user.id === me?.id}
                onChange={(event) => setRole.mutate({ id: user.id, role: event.target.value as Role })}
              >
                <option value="member">{t('role.member')}</option>
                <option value="admin">{t('role.admin')}</option>
              </select>
              <Button variant="outline" size="default" disabled={!online || newLink.isPending} onClick={() => newLink.mutate(user)}>
                <KeyRound size={15} />
                {t('users.link.new')}
              </Button>
              <Button variant="outline" size="default" disabled={!online || resetTotp.isPending} onClick={() => {
                if (window.confirm(t('users.totp.reset.confirm', { name: user.username }))) resetTotp.mutate(user)
              }}>
                <ShieldOff size={15} />
                {t('users.totp')}
              </Button>
              {user.id !== me?.id && (
                <Button variant="outline" size="default" disabled={!online || remove.isPending} onClick={() => {
                  if (window.confirm(t('users.delete.confirm', { name: user.username }))) remove.mutate(user)
                }}>
                  <Trash2 size={15} />
                  {t('users.delete', { name: user.username })}
                </Button>
              )}
            </div>
          </div>
        ))}
      </Card>

      <Card className="mb-4 p-4">
        <CardTitle>{t('users.household.title')}</CardTitle>
        <form
          className="mt-3 flex flex-col gap-3"
          onSubmit={(event) => {
            event.preventDefault()
            void nameForm.handleSubmit()
          }}
        >
          <nameForm.Field name="household_name">
            {(field) => (
              <div className="space-y-1.5">
                <Label htmlFor={field.name}>{t('users.household.name')}</Label>
                <Input id={field.name} value={field.state.value} maxLength={80} onChange={(e) => field.handleChange(e.target.value)} />
              </div>
            )}
          </nameForm.Field>
          <Button type="submit" disabled={!online} className="w-full">{t('users.household.save')}</Button>
        </form>
      </Card>

      {creating && (
        <Sheet title={t('users.create.title')} onClose={() => setCreating(false)} testId="user-sheet">
          <CardText>{t('users.create.hint')}</CardText>
          {error && <p role="alert" className="mt-3 text-[12px] text-destructive">{error}</p>}
          <form
            className="mt-4 flex flex-col gap-3"
            onSubmit={(event) => {
              event.preventDefault()
              void createForm.handleSubmit()
            }}
          >
            <createForm.Field name="username">
              {(field) => (
                <div className="space-y-1.5">
                  <Label htmlFor={field.name}>{t('users.username')}</Label>
                  <Input id={field.name} value={field.state.value} autoComplete="off" maxLength={32} required autoFocus onChange={(e) => field.handleChange(e.target.value)} />
                </div>
              )}
            </createForm.Field>
            <createForm.Field name="display_name">
              {(field) => (
                <div className="space-y-1.5">
                  <Label htmlFor={field.name}>{t('users.displayName')}</Label>
                  <Input id={field.name} value={field.state.value} maxLength={80} onChange={(e) => field.handleChange(e.target.value)} />
                </div>
              )}
            </createForm.Field>
            <createForm.Field name="role">
              {(field) => (
                <div className="space-y-1.5">
                  <Label htmlFor={field.name}>{t('users.role')}</Label>
                  <select
                    id={field.name}
                    className="min-h-12 w-full rounded-xl border border-white/[.09] bg-secondary px-4 text-[13px] outline-none"
                    value={field.state.value}
                    onChange={(e) => field.handleChange(e.target.value as Role)}
                  >
                    <option value="member">{t('role.member')}</option>
                    <option value="admin">{t('role.admin')}</option>
                  </select>
                </div>
              )}
            </createForm.Field>
            <div className="flex gap-2">
              <Button type="submit" className="flex-1" disabled={!online || create.isPending}>{t('users.create.submit')}</Button>
              <Button type="button" variant="outline" onClick={() => setCreating(false)}>{t('items.cancel')}</Button>
            </div>
          </form>
        </Sheet>
      )}

      {link && (
        <Sheet title={t('users.link.title', { name: link.user })} onClose={() => setLink(null)} testId="link-sheet">
          <CardText>{t('users.link.hint')}</CardText>
          <div className="mt-3 flex gap-2">
            <Input readOnly value={link.url} aria-label={t('users.link.title', { name: link.user })} onFocus={(event) => event.target.select()} />
            <Button
              variant="outline"
              size="icon"
              className="shrink-0"
              aria-label={t('users.link.copy')}
              onClick={() => void copyText(link.url).then((ok) => { if (ok) setCopied(true) })}
            >
              <Copy size={16} />
            </Button>
          </div>
          {copied && <p role="status" className="mt-2 text-[12px] text-primary">{t('users.link.copied')}</p>}
        </Sheet>
      )}
    </section>
  )
}
