import { Link } from '@tanstack/react-router'
import { Plus } from 'lucide-react'
import { useT, type MessageKey } from '@/lib/i18n'
import { Card } from '@/components/ui/card'

interface Props {
  eyebrow: MessageKey
  title: MessageKey
  empty: MessageKey
  detail?: MessageKey
  action?: { label: MessageKey; to: '/boxes' | '/expiry' | '/print' }
}

export function Placeholder({ eyebrow, title, empty, detail, action }: Props) {
  const t = useT()
  const heading = t(title)

  return (
    <section className="px-5 pb-28 pt-6">
      <div className="mb-6">
        <p className="eyebrow mb-2">{t(eyebrow)}</p>
        <h1 className="display-title">
          {heading}
          {heading.endsWith('.') ? null : <span className="text-primary">.</span>}
        </h1>
        {detail && <p className="mt-2 text-sm text-muted-foreground">{t(detail)}</p>}
      </div>
      <Card className="p-5">
        <p className="text-[13px] font-semibold">{t('empty.title')}</p>
        <p className="mt-1.5 text-[12px] leading-relaxed text-muted-foreground">{t(empty)}</p>
        {action && (
          <Link to={action.to} className="cta mt-5">
            <Plus size={17} />
            {t(action.label)}
          </Link>
        )}
      </Card>
    </section>
  )
}
