import type { ReactNode } from 'react'
import { useT, type MessageKey } from '@/lib/i18n'
import logo from '@/assets/brand/logo-on-dark.svg'

export function AuthShell({
  eyebrow,
  title,
  detail,
  children,
}: {
  eyebrow: MessageKey
  title: string
  detail?: string
  children: ReactNode
}) {
  const t = useT()
  return (
    <section className="mx-auto flex min-h-svh w-full max-w-[430px] flex-col px-6 pb-9 pt-14 md:justify-center">
      <div>
        <img src={logo} alt="Kellerkind" className="h-7 w-auto" />
        <div className="mt-14">
          <p className="eyebrow mb-3">{t(eyebrow)}</p>
          <h1 className="font-display text-[39px] font-extrabold leading-[.98] tracking-[-.07em]">{title}</h1>
          {detail && <p className="mt-4 max-w-[300px] text-sm leading-relaxed text-muted-foreground">{detail}</p>}
        </div>
      </div>
      <div className="mt-8 flex flex-col gap-3">{children}</div>
    </section>
  )
}

export function OfflineNotice({ text }: { text: string }) {
  return (
    <p role="status" className="pill w-fit border border-warning/20 bg-warning/[.08] text-warning">
      {text}
    </p>
  )
}
