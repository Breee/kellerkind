import { useState, type FormEvent } from 'react'
import { Plus, Trash2 } from 'lucide-react'
import { monotonicFactory } from 'ulid'
import { useNavigate } from '@tanstack/react-router'
import { useT } from '@/lib/i18n'
import { runWrite } from '@/lib/writes'
import { LocationPicker } from '@/components/LocationPicker'
import { Whereabouts } from '@/components/Whereabouts'
import { withShelfLayout } from '@/lib/plan'
import { takeUnusedCode, writeBatch } from '@/replica/db'
import { useReplicaList } from '@/replica/hooks'
import { generateCode, isValidCode, normalizeCode, validateBox } from '@/replica/validation'
import type { BoxRow, CodeRow, LocationRow, PhotoRow, SectionRow } from '@/replica/types'
import { PhotoField } from '@/components/PhotoField'
import { saveEntityPhoto, type StoredPhoto } from '@/lib/photos'
import { IconPicker } from '@/lib/icons'
import { Field, FormActions, FormError, inputClass } from '@/components/forms'
import { Button } from '@/components/ui/button'
import { boxItemType } from '@/lib/itemtypes'
import { cleanCompartments, compartmentProblem, parseCompartments, serialiseCompartments, MAX_COMPARTMENTS } from '@/lib/compartments'

export function BoxForm({
  box, codeId, onDone, initialName, initialCode,
}: { box?: BoxRow; codeId?: string; onDone?: () => void; initialName?: string; initialCode?: string }) {
  const t = useT()
  const navigate = useNavigate()
  const sections = useReplicaList<SectionRow>('section')
  const locations = useReplicaList<LocationRow>('location')
  const boxes = useReplicaList<BoxRow>('box')
  const codes = useReplicaList<CodeRow>('code', false)
  const [name, setName] = useState(box?.name ?? initialName ?? '')
  const [sectionId, setSectionId] = useState(box?.section_id ?? '')
  const [locationId, setLocationId] = useState(box?.location_id ?? '')
  const [notes, setNotes] = useState(box?.notes ?? '')
  const [compartments, setCompartments] = useState<string[]>(() => parseCompartments(box?.compartments))
  // Compartments are for freezers (F22-02): the box's effective type decides.
  const compartmentsAllowed = boxItemType({ section_id: sectionId || null, item_type: box?.item_type ?? '' }, sections) === 'freezer'
  const [error, setError] = useState('')
  const photos = useReplicaList<PhotoRow>('photo')
  const [newPhoto, setNewPhoto] = useState<StoredPhoto | null>(null)

  const activeCode = codes.find((code) => code.id === codeId)
  const currentCode = box ? codes.find((code) => code.box_id === box.id && !code.retired_at && !code.deleted_at) : undefined
  const [icon, setIcon] = useState(box?.icon ?? '')
  const [ownCode, setOwnCode] = useState(currentCode?.code ?? initialCode ?? '')

  async function save(event: FormEvent) {
    event.preventDefault()
    const problem = validateBox({ name, notes }, boxes, box?.id ?? '')
    if (problem) { setError(t(problem)); return }
    const kept = compartmentsAllowed ? cleanCompartments(compartments) : []
    const compartmentError = compartmentProblem(kept)
    if (compartmentError) { setError(t(compartmentError)); return }
    const compartmentsJson = serialiseCompartments(kept)
    // F09-08: an own code replaces the generated one; a changed code retires the old label.
    const wanted = normalizeCode(ownCode)
    const changed = wanted !== '' && wanted !== (currentCode?.code ?? '')
    if (changed) {
      if (!isValidCode(wanted)) { setError(t('validation.code')); return }
      if (codes.some((code) => code.code === wanted)) { setError(t('validation.codeTaken')); return }
    }
    const now = new Date().toISOString()
    let id = box?.id
    const message = await runWrite(async () => {
      if (box) {
        await writeBatch([
          { entity: 'box', id: box.id, payload: {
            ...box, name: name.trim(), section_id: sectionId || null, location_id: locationId || null, notes, icon,
            compartments: compartmentsJson,
            ...((locationId || null) !== box.location_id ? { placed_at: locationId ? now : '' } : {}),
          } },
          ...(changed ? [
            ...(currentCode ? [{ entity: 'code' as const, id: currentCode.id, payload: { ...currentCode, retired_at: now } }] : []),
            { entity: 'code' as const, payload: { code: wanted, box_id: box.id, created_at: now } },
          ] : []),
        ])
      } else {
        const stock = changed ? undefined : await takeUnusedCode()
        const code = activeCode?.code ?? (changed ? wanted : stock?.code ?? generateCode())
        const newBoxId = monotonicFactory()()
        id = newBoxId
        const codeEntry = activeCode || stock
          ? { entity: 'code' as const, id: (activeCode ?? stock)!.id, payload: { code, box_id: newBoxId, retired_at: null } }
          : { entity: 'code' as const, payload: { code, box_id: newBoxId, created_at: now } }
        await writeBatch([codeEntry, { entity: 'box', id: newBoxId, payload: {
          name: name.trim(), section_id: sectionId || null, location_id: locationId || null, notes, icon, placed_at: locationId ? now : '',
          compartments: compartmentsJson,
        } }])
        if (newPhoto) await saveEntityPhoto('box', newBoxId, newPhoto)
      }
    })
    if (message) { setError(message); return }
    onDone?.()
    if (!box && id) await navigate({ to: '/boxes/$id', params: { id } })
  }

  return (
      <form onSubmit={(event) => void save(event)}>
        <Field label={t('boxes.name')}>
          <input className={inputClass} value={name} onChange={(e) => setName(e.target.value)} maxLength={80} />
        </Field>
        <div className="mt-4">
          <Field label={t('boxes.section')}>
            <select className={inputClass} value={sectionId} onChange={(e) => setSectionId(e.target.value)}>
              <option value="">{t('form.none')}</option>
              {sections.map((section) => (
                <option key={section.id} value={section.id}>{section.name}{section.archived_at ? ` (${t('boxes.archived')})` : ''}</option>
              ))}
            </select>
          </Field>
        </div>
        <div className="mt-4">
          <Field label={t('boxes.location')}>
            <LocationPicker value={locationId || null} locations={locations}
              onChange={(id) => setLocationId(id ?? '')} />
          </Field>
          <Whereabouts locationId={locationId || null} locations={withShelfLayout(locations)} boxes={boxes} boxId={box?.id} />
        </div>
        <div className="mt-4">
          <Field label={t('boxes.notes')}>
            <textarea className={`${inputClass} h-24 py-3`} value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={2000} />
          </Field>
        </div>
        {compartmentsAllowed && (
        <div className="mt-4" data-testid="compartments-editor">
          <span className="eyebrow mb-2 block">{t('boxes.compartments')}</span>
          <p className="mb-2 text-[11px] leading-4 text-muted-foreground">{t('boxes.compartmentsHint')}</p>
          {compartments.map((value, index) => (
            <div key={index} className="mb-2 flex items-center gap-2">
              <input className={inputClass} value={value} maxLength={40} aria-label={t('boxes.compartments')}
                placeholder={t('boxes.compartmentPlaceholder')} data-testid="compartment-input"
                onChange={(e) => setCompartments((list) => list.map((item, i) => i === index ? e.target.value : item))} />
              <button type="button" aria-label={t('boxes.compartmentRemove')} data-testid="compartment-remove"
                onClick={() => setCompartments((list) => list.filter((_, i) => i !== index))}
                className="flex size-11 shrink-0 items-center justify-center rounded-full border border-white/[.12] text-muted-foreground">
                <Trash2 size={16} />
              </button>
            </div>
          ))}
          {compartments.length < MAX_COMPARTMENTS && (
            <Button type="button" variant="outline" data-testid="compartment-add"
              onClick={() => setCompartments((list) => [...list, ''])}>
              <Plus size={15} />{t('boxes.compartmentAdd')}
            </Button>
          )}
        </div>
        )}
        <div className="mt-4">
          <span className="eyebrow mb-2 block">{t('boxes.icon')}</span>
          <IconPicker value={icon} onChange={setIcon} label={t('boxes.icon')} />
        </div>
        {!activeCode && (
          <div className="mt-4">
            <Field label={t('boxes.ownCode')}>
              <input className={`${inputClass} code uppercase`} data-testid="own-code" value={ownCode} maxLength={32}
                autoCapitalize="characters" autoComplete="off" spellCheck={false}
                placeholder={t('boxes.ownCodePlaceholder')} onChange={(e) => setOwnCode(e.target.value)} />
            </Field>
            <p className="mt-2 text-[11px] leading-4 text-muted-foreground">{t(box ? 'boxes.ownCodeChange' : 'boxes.ownCodeHint')}</p>
          </div>
        )}
        <div className="mt-4">
          {box ? (
            <PhotoField
              photoId={box.photo_id}
              localOnly={photos.find((row) => row.id === box.photo_id)?.local_only}
              onChange={(photo, removed) => void saveEntityPhoto('box', box.id, photo, removed)}
            />
          ) : (
            <PhotoField photoId={newPhoto?.id} unsavedSha={newPhoto?.sha256} localOnly={newPhoto ? true : undefined}
              onChange={(photo) => setNewPhoto(photo)} />
          )}
        </div>
        {activeCode && <p className="code mt-3 text-primary">{activeCode.code}</p>}
        <div className="box-actions" data-testid="box-form-actions">
          <FormError>{error}</FormError>
          <FormActions save={t('boxes.save')} cancel={t('boxes.cancel')} onCancel={() => onDone?.()} />
        </div>
      </form>
  )
}
