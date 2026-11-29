import * as React from 'react'
import { cn } from '@/lib/utils'

export function Input({ className, ...props }: React.ComponentProps<'input'>) {
  return (
    <input
      className={cn(
        'min-h-12 w-full rounded-xl border border-white/[.09] bg-secondary px-4 text-[13px] text-foreground outline-none',
        'placeholder:text-muted-foreground/70 focus:border-primary/60 focus:ring-2 focus:ring-primary/20',
        'disabled:opacity-50 aria-[invalid=true]:border-destructive',
        className,
      )}
      {...props}
    />
  )
}
