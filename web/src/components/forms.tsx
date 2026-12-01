import type { ReactNode } from 'react'
import { Button } from '@/components/ui/button'

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block">
      <span className="eyebrow mb-2 block">{label}</span>
      {children}
    </label>
  )
}

export const inputClass =
  'min-h-[44px] h-12 w-full rounded-2xl border border-white/[.1] bg-secondary px-4 text-[13px] text-foreground outline-none focus:border-primary placeholder:text-muted-foreground'

export function FormActions({
  save, cancel, onCancel, busy,
}: { save: string; cancel: string; onCancel: () => void; busy?: boolean }) {
  return (
    <div className="mt-4 flex gap-2">
      <Button type="submit" className="flex-1" disabled={busy}>{save}</Button>
      <Button type="button" variant="outline" onClick={onCancel}>{cancel}</Button>
    </div>
  )
}

export function FormError({ children }: { children: ReactNode }) {
  if (!children) return null
  return <p className="mt-3 text-[11px] text-destructive" role="alert">{children}</p>
}
