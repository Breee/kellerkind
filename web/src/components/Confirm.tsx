import { useT } from '@/lib/i18n'
import { Button } from '@/components/ui/button'
import { Sheet } from '@/components/Sheet'

// Every delete asks here first (KK-UI: a dialog, never a line of text in the page).
export function Confirm({ title, note, action, onConfirm, onCancel }: {
  title: string; note?: string; action: string; onConfirm: () => void; onCancel: () => void
}) {
  const t = useT()
  return (
    <Sheet title={title} onClose={onCancel} testId="confirm">
      {note && <p className="text-[13px] font-semibold" data-testid="confirm-note">{note}</p>}
      <div className="mt-4 flex gap-2">
        <Button autoFocus className="flex-1 bg-destructive text-white hover:bg-destructive/90" data-testid="confirm-yes" onClick={onConfirm}>{action}</Button>
        <Button variant="outline" onClick={onCancel}>{t('items.cancel')}</Button>
      </div>
    </Sheet>
  )
}
