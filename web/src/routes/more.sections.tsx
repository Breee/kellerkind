import { useState, type FormEvent } from 'react'
import { createFileRoute } from '@tanstack/react-router'
import { Archive, ChevronDown, ChevronUp, Pencil, RotateCcw, Trash2 } from 'lucide-react'
import { useT } from '@/lib/i18n'
import { runWrite } from '@/lib/writes'
import { useReplicaList } from '@/replica/hooks'
import { deleteEntity, writeBatch, writeEntity } from '@/replica/db'
import { slugify, validateDelete, validateSection } from '@/replica/validation'
import type { BoxRow, SectionRow } from '@/replica/types'
import { Confirm } from '@/components/Confirm'
import { Card } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { IconPicker } from '@/lib/icons'
import { ITEM_TYPES, isItemType } from '@/lib/itemtypes'
import { Field, FormActions, FormError, inputClass } from '@/components/forms'

export const Route = createFileRoute('/more/sections')({
  component: SectionsScreen,
})

const colors = ['#64748b', '#c8f54a', '#ff5c5c', '#ffb020', '#60a5fa', '#c084fc']

function SectionsScreen() {
  const t = useT()
  const sections = useReplicaList<SectionRow>('section', false)
  const boxes = useReplicaList<BoxRow>('box')
  const [editing, setEditing] = useState<string | null>(null)
  const [open, setOpen] = useState(false)
  const [name, setName] = useState('')
  const [icon, setIcon] = useState('package')
  const [color, setColor] = useState(colors[0])
  const [itemType, setItemType] = useState<string>('things')
  const [confirm, setConfirm] = useState<string | null>(null)
  const [error, setError] = useState('')

  function startEdit(section?: SectionRow) {
    setEditing(section?.id ?? null)
    setName(section?.name ?? '')
    setIcon(section?.icon ?? 'package')
    setColor(section?.color ?? colors[0])
    setItemType(section?.item_type || 'things')
    setError('')
    setOpen(true)
  }

  async function save(event: FormEvent) {
    event.preventDefault()
    const problem = validateSection({ name, icon, color }, sections, editing ?? '')
    if (problem) { setError(t(problem)); return }
    const message = await runWrite(() => writeEntity('section', {
      name: name.trim(), slug: slugify(name.trim()), icon, color, item_type: itemType,
      sort: editing ? (sections.find((s) => s.id === editing)?.sort ?? 0) : sections.length,
      archived_at: editing ? (sections.find((s) => s.id === editing)?.archived_at ?? null) : null,
    }, editing ?? undefined))
    if (message) { setError(message); return }
    setOpen(false)
    setEditing(null)
  }

  async function move(section: SectionRow, direction: -1 | 1) {
    const sorted = [...sections].filter((s) => !s.deleted_at).sort((a, b) => a.sort - b.sort)
    const index = sorted.findIndex((s) => s.id === section.id)
    const other = sorted[index + direction]
    if (!other) return
    await runWrite(() => writeBatch([
      { entity: 'section', id: section.id, payload: { ...section, sort: other.sort } },
      { entity: 'section', id: other.id, payload: { ...other, sort: section.sort } },
    ]))
  }

  return (
    <section className="px-5 pb-28 pt-6">
      <p className="eyebrow mb-2">{t('route.sections.eyebrow')}</p>
      <h1 className="display-title">{t('sections.title')}<span className="text-primary">.</span></h1>
      <p className="mt-2 text-sm text-muted-foreground">{t('sections.subtitle')}</p>

      <Button className="cta mt-6" onClick={() => startEdit()}>{t('sections.add')}</Button>

      {open && (
        <Card className="mt-4 p-5">
          <form onSubmit={(event) => void save(event)}>
            <Field label={t('sections.name')}>
              <input className={inputClass} value={name} onChange={(e) => setName(e.target.value)} maxLength={40} />
            </Field>
            <div className="mt-4">
              <span className="eyebrow mb-2 block">{t('sections.icon')}</span>
              <IconPicker value={icon} onChange={(key) => setIcon(key || 'package')} label={t('sections.icon')} />
            </div>
            <div className="mt-4">
              <span className="eyebrow mb-2 block">{t('sections.color')}</span>
              <div className="flex gap-2">
                {colors.map((value) => (
                  <button key={value} type="button" aria-label={value} aria-pressed={color === value}
                    onClick={() => setColor(value)}
                    className={`size-11 rounded-full border-2 ${color === value ? 'border-foreground' : 'border-transparent'}`}
                    style={{ background: value }} />
                ))}
              </div>
            </div>
            <div className="mt-4">
              <Field label={t('sections.itemType')}>
                <select className={inputClass} data-testid="section-type" value={itemType} onChange={(e) => setItemType(e.target.value)}>
                  {ITEM_TYPES.map((value) => <option key={value} value={value}>{t(`itemType.${value}`)}</option>)}
                </select>
              </Field>
            </div>
            <FormError>{error}</FormError>
            <FormActions save={t('sections.save')} cancel={t('sections.cancel')} onCancel={() => setOpen(false)} />
          </form>
        </Card>
      )}

      <Card className="mt-5 divide-y divide-white/[.06] overflow-hidden">
        {sections.length === 0 && <p className="p-4 text-[12px] text-muted-foreground">{t('sections.empty')}</p>}
        {sections.map((section) => {
          const blocked = validateDelete('section', section.id, sections, boxes)
          return (
            <div key={section.id} className="flex flex-wrap items-center gap-x-3 px-4 py-2 md:flex-nowrap" data-testid="section-row">
              <span className="size-3 shrink-0 rounded-full" style={{ background: section.color }} />
              <span className={`flex min-h-11 min-w-0 flex-1 basis-[calc(100%-1.5rem)] items-center text-[13px] font-semibold md:basis-0 ${section.archived_at ? 'text-muted-foreground' : ''}`}>
                {section.name}
                <span className="ml-2 text-[11px] font-normal text-muted-foreground">{t(`itemType.${isItemType(section.item_type) ? section.item_type : 'things'}`)}</span>
                {section.archived_at && <span className="ml-2 text-[10px] uppercase">{t('sections.archived')}</span>}
              </span>
              <button aria-label={t('sections.up')} onClick={() => void move(section, -1)} className="ml-auto flex size-11 shrink-0 items-center justify-center rounded-full text-muted-foreground"><ChevronUp size={16} /></button>
              <button aria-label={t('sections.down')} onClick={() => void move(section, 1)} className="flex size-11 shrink-0 items-center justify-center rounded-full text-muted-foreground"><ChevronDown size={16} /></button>
              <button aria-label={t('sections.edit')} onClick={() => startEdit(section)} className="flex size-11 shrink-0 items-center justify-center rounded-full text-primary"><Pencil size={16} /></button>
              <button aria-label={t(section.archived_at ? 'sections.unarchive' : 'sections.archive')}
                onClick={() => void runWrite(() => writeEntity('section', {
                  ...section, archived_at: section.archived_at ? null : new Date().toISOString(),
                }, section.id))}
                className="flex size-11 shrink-0 items-center justify-center rounded-full text-muted-foreground">
                {section.archived_at ? <RotateCcw size={16} /> : <Archive size={16} />}
              </button>
              <button aria-label={t('sections.delete')} title={blocked ? t(blocked) : undefined}
                onClick={() => (blocked ? setError(t(blocked)) : setConfirm(section.id))}
                className="flex size-11 shrink-0 items-center justify-center rounded-full text-muted-foreground"><Trash2 size={16} /></button>
              {confirm === section.id && (
                <Confirm title={t('sections.deleteTitle', { name: section.name })} action={t('sections.delete')} onCancel={() => setConfirm(null)}
                  onConfirm={() => { void runWrite(() => deleteEntity('section', section.id)); setConfirm(null) }} />
              )}
            </div>
          )
        })}
      </Card>
      <FormError>{error}</FormError>
    </section>
  )
}
