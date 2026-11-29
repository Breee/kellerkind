import { createFileRoute } from '@tanstack/react-router'
import { KeyRound } from 'lucide-react'
import { Placeholder } from '@/components/Placeholder'
import { Button } from '@/components/ui/button'
import { useT } from '@/lib/i18n'

export const Route = createFileRoute('/setup/$token')({
  component: SetupScreen,
})

function SetupScreen() {
  const t = useT()
  return (
    <section className="px-5 pb-28 pt-6">
      <Placeholder eyebrow="route.setup.eyebrow" title="route.setup.title" empty="empty.setup" />
      <Button size="cta" disabled className="mt-2">
        <KeyRound size={17} />
        {t('action.save')}
      </Button>
    </section>
  )
}
