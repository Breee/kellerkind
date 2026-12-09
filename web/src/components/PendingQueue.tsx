import { useEffect, useState } from 'react'
import { Trash2, Pencil } from 'lucide-react'
import { useT, type MessageKey } from '@/lib/i18n'
import { queuedChanges } from '@/replica/queue'
import type { Mutation } from '@/replica/types'
import { usePendingCount } from '@/replica/hooks'

// Number bubble for the offline queue (F17). Tap it to see what will sync.
export function PendingQueue() {
  const t = useT()
  const count = usePendingCount()
  const [open, setOpen] = useState(false)
  const [rows, setRows] = useState<Mutation[]>([])

  useEffect(() => {
    if (!open) return
    let active = true
    void queuedChanges().then((list) => { if (active) setRows(list) })
    return () => { active = false }
  }, [open, count])

  if (count === 0) return null
  return (
    <div className="relative">
      <button type="button" aria-expanded={open} aria-label={t('app.pending', { count })} data-testid="pending-bubble"
        onClick={() => setOpen((value) => !value)}
        className="flex min-h-11 min-w-11 items-center justify-center rounded-full">
        <span className="flex size-6 items-center justify-center rounded-full bg-primary text-[10px] font-bold text-primary-foreground">{count}</span>
      </button>
      {open && (
        <div data-testid="pending-list" role="dialog" aria-label={t('app.pendingTitle')}
          className="card absolute right-0 top-12 z-30 w-[min(90vw,320px)] p-4 text-[12px]">
          <p className="mb-2 font-semibold">{t('app.pendingTitle')}</p>
          <ul className="max-h-72 space-y-2 overflow-y-auto">
            {rows.map((row) => (
              <li key={row.client_seq} data-testid="pending-row" className="flex items-center gap-2">
                <OpIcon op={row.op} />
                <span className="min-w-0 flex-1 truncate">{describe(row, t)}</span>
              </li>
            ))}
          </ul>
          <p className="mt-3 text-[11px] text-muted-foreground">{t('app.pendingHint')}</p>
        </div>
      )}
    </div>
  )
}

function OpIcon({ op }: { op: Mutation['op'] }) {
  if (op === 'delete') return <Trash2 size={14} className="shrink-0 text-destructive" />
  return <Pencil size={14} className="shrink-0 text-primary" />
}

function describe(row: Mutation, t: (key: MessageKey, vars?: Record<string, string | number>) => string): string {
  const name = typeof row.payload.name === 'string' ? row.payload.name : row.entity_id.slice(-6)
  if (row.entity === 'item') return t('app.pendingItem', { op: row.op === 'delete' ? t('app.pendingDelete') : t('app.pendingChange'), name })
  return t('app.pendingOther', { entity: row.entity, op: row.op })
}
