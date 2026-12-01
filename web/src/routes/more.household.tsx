import { useEffect, useState, type FormEvent } from 'react'
import { createFileRoute } from '@tanstack/react-router'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { api, errorMessage } from '@/lib/api'
import { requireAdmin } from '@/lib/auth'
import { useT } from '@/lib/i18n'
import { useOnline } from '@/lib/online'
import { instanceQuery } from '@/lib/queries'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'

export const Route = createFileRoute('/more/household')({
  beforeLoad: ({ context }) => requireAdmin(context.queryClient),
  component: HouseholdScreen,
})

function HouseholdScreen() {
  const t = useT()
  const online = useOnline()
  const queryClient = useQueryClient()
  const { data: instance } = useQuery(instanceQuery)
  const [name, setName] = useState('')
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (instance?.household_name !== undefined) setName(instance.household_name)
  }, [instance?.household_name])

  async function save(event: FormEvent) {
    event.preventDefault()
    setError('')
    setNotice('')
    setSaving(true)
    try {
      await api.put('/instance', { household_name: name })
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
        <h1 className="display-title">{t('users.household.title')}<span className="text-primary">.</span></h1>
      </div>

      {!online && <p role="status" className="card mb-4 p-4 text-[12px] text-warning">{t('account.offline')}</p>}
      {notice && <p role="status" data-testid="household-saved" className="card mb-4 p-4 text-[12px]">{notice}</p>}
      {error && <p role="alert" className="card mb-4 border-destructive/30 p-4 text-[12px] text-destructive">{error}</p>}

      <Card className="mb-4 p-4">
        <form className="flex flex-col gap-3" onSubmit={(event) => void save(event)}>
          <div className="space-y-1.5">
            <Label htmlFor="household_name">{t('users.household.name')}</Label>
            <Input id="household_name" value={name} maxLength={80} onChange={(event) => { setName(event.target.value); setNotice('') }} />
          </div>
          <Button type="submit" disabled={!online || saving} className="w-full" data-testid="household-save">{t('users.household.save')}</Button>
        </form>
      </Card>
    </section>
  )
}
