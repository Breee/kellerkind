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
        'flex h-7 w-12 shrink-0 items-center rounded-full p-1 transition-colors disabled:opacity-50',
        checked ? 'bg-primary' : 'bg-white/[.12]',
      )}
    >
      <span
        className={cn(
          'size-5 rounded-full bg-foreground shadow transition-transform',
          checked ? 'translate-x-5 bg-primary-foreground' : '',
        )}
      />
    </button>
  )
}
