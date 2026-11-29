import { createFileRoute } from '@tanstack/react-router'
import { KeyRound, LockKeyhole } from 'lucide-react'
import { useT } from '@/lib/i18n'
import { Button } from '@/components/ui/button'

export const Route = createFileRoute('/login')({
  component: LoginScreen,
})

function LoginScreen() {
  const t = useT()
  return (
    <section className="flex min-h-svh flex-col justify-between px-6 pb-10 pt-16">
      <div>
        <span className="font-display text-[24px] font-extrabold tracking-[-.07em]">
          Kellerkind<span className="text-primary">.</span>
        </span>
        <div className="mt-24">
          <p className="eyebrow mb-3">{t('route.login.eyebrow')}</p>
          <h1 className="font-display text-[39px] font-extrabold leading-[.98] tracking-[-.07em]">
            {t('route.login.title')}
          </h1>
          <p className="mt-4 max-w-[270px] text-sm leading-relaxed text-muted-foreground">{t('empty.login')}</p>
        </div>
      </div>
      <div className="flex flex-col gap-3">
        <Button size="cta" disabled>
          <KeyRound size={17} />
          {t('action.passkey')}
        </Button>
        <Button size="cta" variant="outline" disabled>
          <LockKeyhole size={17} />
          {t('action.password')}
        </Button>
      </div>
    </section>
  )
}
