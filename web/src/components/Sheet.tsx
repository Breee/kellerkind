import { useEffect, useRef, type ReactNode } from 'react'
import { X } from 'lucide-react'
import { useT } from '@/lib/i18n'

export function Sheet({
  title, onClose, children, testId,
}: { title: string; onClose: () => void; children: ReactNode; testId?: string }) {
  const t = useT()
  const ref = useRef<HTMLDialogElement>(null)

  useEffect(() => {
    const dialog = ref.current
    if (dialog && !dialog.open) dialog.showModal()
    return () => dialog?.close()
  }, [])

  return (
    <dialog
      ref={ref}
      data-testid={testId}
      aria-label={title}
      className="sheet"
      onCancel={(event) => { event.preventDefault(); onClose() }}
      onClick={(event) => { if (event.target === ref.current) onClose() }}
    >
      <div className="sheet-body">
        <div className="mb-4 flex items-center justify-between gap-3">
          <h2 className="font-display text-xl font-extrabold tracking-[-.05em]">{title}<span className="text-primary">.</span></h2>
          <button type="button" aria-label={t('action.close')} onClick={onClose}
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-white/[.12] text-muted-foreground">
            <X size={18} />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  )
}
