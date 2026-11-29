import { createFileRoute, useRouter } from '@tanstack/react-router'
import { useQueryClient } from '@tanstack/react-query'
import { LogOut } from 'lucide-react'
import { useT } from '@/lib/i18n'
import { logout } from '@/lib/auth'
import { LanguageToggle } from '@/components/LanguageToggle'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'

export const Route = createFileRoute('/more/account')({
  component: AccountScreen,
})

function AccountScreen() {
  const t = useT()
  const queryClient = useQueryClient()
  const router = useRouter()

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
      <Card className="p-5">
        <p className="eyebrow mb-3">{t('lang.title')}</p>
        <LanguageToggle />
      </Card>
      <Button
        variant="outline"
        className="mt-5"
        onClick={() => {
          void logout(queryClient).then(() => router.navigate({ to: '/login' }))
        }}
      >
        <LogOut size={16} />
        {t('action.logout')}
      </Button>
    </section>
  )
}
