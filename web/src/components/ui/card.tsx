import * as React from 'react'
import { cn } from '@/lib/utils'

export function Card({ className, ...props }: React.ComponentProps<'div'>) {
  return <div className={cn('card', className)} {...props} />
}

export function CardTitle({ className, ...props }: React.ComponentProps<'h2'>) {
  return <h2 className={cn('font-display text-lg font-bold tracking-[-.04em]', className)} {...props} />
}

export function CardText({ className, ...props }: React.ComponentProps<'p'>) {
  return <p className={cn('text-[12px] leading-relaxed text-muted-foreground', className)} {...props} />
}
