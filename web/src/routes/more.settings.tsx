import { useEffect, useState, type FormEvent } from 'react'
import { createFileRoute } from '@tanstack/react-router'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { api, errorMessage } from '@/lib/api'
import { isAdmin, meQuery } from '@/lib/auth'
import { useT } from '@/lib/i18n'
import { useOnline } from '@/lib/online'
import { instanceQuery } from '@/lib/queries'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { SectionsEditor } from '@/components/settings/SectionsEditor'

export const Route = createFileRoute('/more/settings')({
  component: SettingsScreen,
})

function SettingsScreen() {
  const t = useT()
  const online = useOnline()
  const queryClient = useQueryClient()
  const { data: instance } = useQuery(instanceQuery)
  const { data: me } = useQuery(meQuery)
  const [name, setName] = useState('')
  const [locale, setLocale] = useState('de')
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const admin = isAdmin(me)

  useEffect(() => {
    if (instance?.household_name !== undefined) setName(instance.household_name)
    if (instance?.default_locale) setLocale(instance.default_locale)
  }, [instance?.household_name, instance?.default_locale])

  async function save(event: FormEvent) {
    event.preventDefault()
    setError('')
    setNotice('')
    setSaving(true)
    try {
      await api.put('/instance', { household_name: name, default_locale: locale })
      await queryClient.invalidateQueries({ queryKey: instanceQuery.queryKey })
      setNotice(t('users.household.saved'))
    } catch (cause) {
      setError(errorMessage(cause))
    } finally {
      setSaving(false)
    }
  }

  return (
    <section className="px-5 pb-28 pt-6">
      <div className="mb-6">
        <p className="eyebrow mb-2">{t('route.users.eyebrow')}</p>
        <h1 className="display-title">{t('route.settings.title')}<span className="text-primary">.</span></h1>
      </div>

      {!online && <p role="status" className="card mb-4 p-4 text-[12px] text-warning">{t('account.offline')}</p>}
      {notice && <p role="status" data-testid="settings-saved" className="card mb-4 p-4 text-[12px]">{notice}</p>}
      {error && <p role="alert" className="card mb-4 border-destructive/30 p-4 text-[12px] text-destructive">{error}</p>}

      {admin && (
        <Card className="mb-4 p-4">
          <form className="flex flex-col gap-3" onSubmit={(event) => void save(event)}>
            <div className="space-y-1.5">
              <Label htmlFor="household_name">{t('users.household.name')}</Label>
              <Input id="household_name" value={name} maxLength={80} onChange={(event) => { setName(event.target.value); setNotice('') }} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="default_locale">{t('settings.locale')}</Label>
              <select
                id="default_locale"
                value={locale}
                onChange={(event) => { setLocale(event.target.value); setNotice('') }}
                className="h-11 w-full rounded-xl border border-white/[.08] bg-white/[.04] px-3 text-[13px]"
              >
                <option value="de">Deutsch</option>
                <option value="en">English</option>
              </select>
            </div>
            <Button type="submit" disabled={!online || saving} className="w-full" data-testid="settings-save">{t('users.household.save')}</Button>
          </form>
        </Card>
      )}

      <h2 className="mb-2 mt-8 text-lg font-semibold">{t('sections.title')}</h2>
      <Card className="p-4">
        <SectionsEditor />
      </Card>
    </section>
  )
}
