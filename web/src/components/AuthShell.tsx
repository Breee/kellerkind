import type { ReactNode } from 'react'
import { useT, type MessageKey } from '@/lib/i18n'

// Look lifted from docs/v0: wordmark, big display heading, CTA stack at the bottom.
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
    <section className="mx-auto flex min-h-svh w-full max-w-[430px] flex-col justify-between px-6 pb-9 pt-14">
      <div>
        <span className="font-display text-[24px] font-extrabold tracking-[-.07em]">
          Kellerkind<span className="text-primary">.</span>
        </span>
        <div className="mt-20">
          <p className="eyebrow mb-3">{t(eyebrow)}</p>
          <h1 className="font-display text-[39px] font-extrabold leading-[.98] tracking-[-.07em]">{title}</h1>
          {detail && <p className="mt-4 max-w-[300px] text-sm leading-relaxed text-muted-foreground">{detail}</p>}
        </div>
      </div>
      <div className="mt-10 flex flex-col gap-3">{children}</div>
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
