import * as React from 'react'
import { cva, type VariantProps } from 'class-variance-authority'
import { cn } from '@/lib/utils'

const badgeVariants = cva(
  'inline-flex w-fit shrink-0 items-center justify-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-semibold',
  {
    variants: {
      variant: {
        primary: 'bg-primary text-primary-foreground',
        mute: 'bg-secondary text-muted-foreground',
        offline: 'border border-warning/20 bg-warning/[.08] text-warning',
        outline: 'border border-white/[.12] text-foreground',
      },
    },
    defaultVariants: { variant: 'mute' },
  },
)

export function Badge({
  className,
  variant,
  ...props
}: React.ComponentProps<'span'> & VariantProps<typeof badgeVariants>) {
  return <span className={cn(badgeVariants({ variant }), className)} {...props} />
}

export { badgeVariants }
