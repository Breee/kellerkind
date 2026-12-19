import { useEffect, useRef, useState, type ChangeEvent } from 'react'
import { Trash2, Pencil, ImageOff } from 'lucide-react'
import { useT, type MessageKey } from '@/lib/i18n'
import { copyText } from '@/lib/clipboard'
import { discardBlockedPhoto, ingestAndStore, photoErrorMessage, replaceBlockedPhoto, retryPhoto } from '@/lib/photos'
import { discardRejected, listPhotoFailures, listRows, retryRejected, type PhotoFailure } from '@/replica/db'
import { queuedChanges } from '@/replica/queue'
import { notifyLocalWrite } from '@/replica/sync'
import type { Mutation, PhotoRow } from '@/replica/types'
import { usePendingCount, useReplicaVersion } from '@/replica/hooks'
import { Button } from '@/components/ui/button'
import { Confirm } from '@/components/Confirm'
import { FormError } from '@/components/forms'

// Number bubble for the offline queue (F17). Tap it to see what will sync.
export function PendingQueue() {
  const t = useT()
  const pending = usePendingCount()
  const version = useReplicaVersion()
  const [open, setOpen] = useState(false)
  const [rows, setRows] = useState<Mutation[]>([])
  const [photos, setPhotos] = useState<PhotoRow[]>([])
  const [failures, setFailures] = useState<PhotoFailure[]>([])
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [discard, setDiscard] = useState<string | null>(null)
  const [discardSeq, setDiscardSeq] = useState<number | null>(null)
  const [copied, setCopied] = useState('')
  const picker = useRef<HTMLInputElement>(null)
  const replacing = useRef('')

  useEffect(() => {
    let active = true
    void Promise.all([queuedChanges(), listRows<PhotoRow>('photo'), listPhotoFailures()]).then(([mutations, allPhotos, allFailures]) => {
      if (!active) return
      setRows(mutations)
      setPhotos(allPhotos.filter((row) => row.local_only && !row.deleted_at))
      setFailures(allFailures)
    })
    return () => { active = false }
  }, [open, pending, version])

  const unqueued = photos.filter((photo) => !rows.some((row) => row.entity === 'photo' && row.entity_id === photo.id)).length
  const count = pending + unqueued
  if (count === 0) return null

  async function run(id: string, action: () => Promise<void>) {
    setBusy(id); setError(''); setCopied('')
    try { await action() } catch (cause) { setError(photoErrorMessage(cause)) } finally { setBusy('') }
  }

  function chooseReplacement(id: string) {
    replacing.current = id
    picker.current?.click()
  }

  async function replace(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    event.target.value = ''
    const id = replacing.current
    if (!file || !id) return
    await run(id, async () => replaceBlockedPhoto(id, await ingestAndStore(file)))
  }

  function diagnostic(photo: PhotoRow): string {
    const failure = failures.find((row) => row.id === photo.id)
    return [
      `photo_id: ${photo.id}`, `sha256: ${photo.sha256}`,
      `error: ${failure?.kind ?? 'pending'}`,
      failure?.requestId && `request_id: ${failure.requestId}`,
      failure?.status !== undefined && `http_status: ${failure.status}`,
      failure?.code && `code: ${failure.code}`,
      `message: ${failure?.message ?? t('photos.local')}`,
    ].filter(Boolean).join('\n')
  }

  return (
    <div className="relative">
      <button type="button" aria-expanded={open} aria-label={t('app.pending', { count })} data-testid="pending-bubble"
        onClick={() => setOpen((value) => !value)}
        className="flex min-h-11 min-w-11 items-center justify-center rounded-full">
        <span className="flex size-6 items-center justify-center rounded-full bg-primary text-[10px] font-bold text-primary-foreground">{count}</span>
      </button>
      <input ref={picker} data-testid="replace-photo-input" className="hidden" type="file" tabIndex={-1}
        accept="image/jpeg,image/png,image/webp" onChange={replace} />
      {open && (
        <div data-testid="pending-list" role="dialog" aria-label={t('app.pendingTitle')}
          className="card absolute right-0 top-12 z-30 w-[min(92vw,360px)] p-4 text-[12px]">
          <p className="mb-2 font-semibold">{t('app.pendingTitle')}</p>
          <ul className="max-h-72 space-y-2 overflow-y-auto">
            {photos.map((photo) => {
              const failure = failures.find((row) => row.id === photo.id)
              return (
                <li key={photo.id} data-testid="blocked-photo" data-photo-id={photo.id} className="rounded-xl border border-warning/30 p-3">
                  <p className="flex items-center gap-2 font-semibold"><ImageOff size={14} />{t('photos.blocked')}</p>
                  <p className="mt-2 text-destructive" role="alert">{failure?.message ?? t('photos.local')}</p>
                  <p className="mt-1 text-[11px] text-muted-foreground">{t('photos.suggestion')}</p>
                  <pre data-testid="photo-diagnostic" className="mt-2 max-h-28 overflow-auto whitespace-pre-wrap break-all rounded-lg bg-secondary p-2 text-[10px]">{diagnostic(photo)}</pre>
                  <div className="mt-2 flex flex-wrap gap-1">
                    <Button variant="outline" disabled={busy === photo.id} onClick={() => void run(photo.id, () => retryPhoto(photo.id))}>{t('photos.retry')}</Button>
                    <Button variant="outline" disabled={busy === photo.id} onClick={() => chooseReplacement(photo.id)}>{t('photos.replace')}</Button>
                    <Button variant="ghost" className="text-destructive" disabled={busy === photo.id} onClick={() => setDiscard(photo.id)}>{t('photos.discard')}</Button>
                    <Button variant="ghost" aria-label={t('photos.copy')} onClick={() => void copyText(diagnostic(photo)).then((ok) => { if (ok) setCopied(photo.id) })}>{copied === photo.id ? t('photos.copied') : t('photos.copy')}</Button>
                  </div>
                </li>
              )
            })}
            {rows.map((row) => (
              <li key={row.client_seq} data-testid={row.rejected_reason ? 'rejected-row' : 'pending-row'} className="flex flex-wrap items-center gap-2">
                <OpIcon op={row.op} />
                <span className="min-w-0 flex-1 truncate">{describe(row, t)}</span>
                {row.rejected_reason && <>
                  <p className="w-full text-destructive" role="alert">{row.rejected_message}</p>
                  <Button variant="outline" disabled={busy === `${row.client_seq}`} onClick={() => void run(`${row.client_seq}`, async () => { await retryRejected(row.client_seq); await notifyLocalWrite() })}>{t('photos.retry')}</Button>
                  <Button variant="ghost" className="text-destructive" onClick={() => setDiscardSeq(row.client_seq)}>{t('sync.discardChange')}</Button>
                </>}
              </li>
            ))}
          </ul>
          <FormError>{error}</FormError>
          <p className="mt-3 text-[11px] text-muted-foreground">{t('app.pendingHint')}</p>
        </div>
      )}
      {discard && <Confirm title={t('photos.discardTitle')} note={t('photos.discardNote')} action={t('photos.discard')}
        onCancel={() => setDiscard(null)} onConfirm={() => {
          const id = discard
          setDiscard(null)
          void run(id, () => discardBlockedPhoto(id))
        }} />}
      {discardSeq !== null && <Confirm title={t('sync.discardTitle')} note={t('sync.discardNote')} action={t('sync.discardChange')}
        onCancel={() => setDiscardSeq(null)} onConfirm={() => {
          const seq = discardSeq
          setDiscardSeq(null)
          void run(`${seq}`, () => discardRejected(seq))
        }} />}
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
