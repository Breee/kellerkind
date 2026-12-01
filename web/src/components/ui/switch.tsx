import { cn } from '@/lib/utils'

export function Switch({
  checked,
  onChange,
  label,
  disabled,
}: {
  checked: boolean
  onChange: (next: boolean) => void
  label: string
  disabled?: boolean
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={cn(
        'relative flex h-8 w-14 shrink-0 items-center after:absolute after:-inset-1.5 after:content-[\'\'] rounded-full p-1 transition-colors disabled:opacity-50',
        checked ? 'bg-primary' : 'bg-white/[.12]',
      )}
    >
      <span
        className={cn(
          'size-6 rounded-full bg-foreground shadow transition-transform',
          checked ? 'translate-x-6 bg-primary-foreground' : '',
        )}
      />
    </button>
  )
}
