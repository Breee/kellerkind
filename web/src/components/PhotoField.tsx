import { useState, type ChangeEvent } from 'react'
import { ImagePlus, Trash2 } from 'lucide-react'
import { useT } from '@/lib/i18n'
import { ingestAndStore, photoErrorMessage, usePhotoUrl, type StoredPhoto } from '@/lib/photos'
import { FormError } from '@/components/forms'

export function PhotoField({
  photoId, unsavedSha, localOnly, onChange,
}: {
  unsavedSha?: string
  photoId?: string | null
  localOnly?: boolean
  onChange: (photo: StoredPhoto | null, removedId?: string) => void
}) {
  const t = useT()
  const url = usePhotoUrl(photoId, unsavedSha)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function pick(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    setBusy(true)
    setError('')
    try {
      const stored = await ingestAndStore(file)
      onChange(stored, photoId ?? undefined)
    } catch (cause) {
      setError(photoErrorMessage(cause))
    } finally {
      setBusy(false)
    }
  }

  function remove() {
    if (!photoId) return
    onChange(null, photoId)
  }

  return (
    <div data-testid="photo-field">
      <span className="eyebrow mb-2 block">{t('photos.photo')}</span>
      {url && (
        <div className="mb-3 flex items-center gap-3">
          <img src={url} alt={t('photos.photo')} data-testid="photo-image" className="size-20 rounded-xl border border-white/10 object-cover" />
          <button type="button" aria-label={t('photos.remove')} onClick={remove} className="flex size-11 items-center justify-center rounded-full text-destructive">
            <Trash2 size={17} />
          </button>
        </div>
      )}
      {localOnly && <p data-testid="photo-local" className="mb-2 text-[10px] text-warning">{t('photos.local')}</p>}
      {photoId && !url && !busy && <p className="mb-2 text-[10px] text-muted-foreground">{t('photos.missing')}</p>}
      {busy && <p className="mb-2 text-[10px] text-muted-foreground">{t('photos.busy')}</p>}
      <label className="flex min-h-11 cursor-pointer items-center gap-2 rounded-xl border border-white/10 px-3 text-[12px] font-semibold text-primary">
        <ImagePlus size={16} />
        {photoId ? t('photos.replace') : t('photos.add')}
        <input type="file" accept="image/*" capture="environment" className="hidden"
          data-testid="photo-input" aria-label={t('photos.add')} onChange={(event) => void pick(event)} />
      </label>
      <FormError>{error}</FormError>
    </div>
  )
}
