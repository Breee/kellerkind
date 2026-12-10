import { useState, type FormEvent } from 'react'
import { Archive, ChevronDown, ChevronUp, Ellipsis, Pencil, RotateCcw, Trash2 } from 'lucide-react'
import { useT } from '@/lib/i18n'
import { runWrite } from '@/lib/writes'
import { useReplicaList } from '@/replica/hooks'
import { deleteEntity, writeBatch, writeEntity } from '@/replica/db'
import { slugify, validateDelete, validateSection } from '@/replica/validation'
import type { BoxRow, SectionRow } from '@/replica/types'
import { Confirm } from '@/components/Confirm'
import { Sheet } from '@/components/Sheet'
import { Card } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { IconPicker } from '@/lib/icons'
import { ITEM_TYPES, isItemType } from '@/lib/itemtypes'
import { Field, FormActions, FormError, inputClass } from '@/components/forms'

const colors = ['#64748b', '#c8f54a', '#ff5c5c', '#ffb020', '#60a5fa', '#c084fc']

export function SectionsEditor() {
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
  const [menu, setMenu] = useState<string | null>(null)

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
    <div>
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
              <IconPicker value={icon} onChange={(key) => { if (key) setIcon(key) }} label={t('sections.icon')} />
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
        {sections.map((section, index) => {
          const blocked = validateDelete('section', section.id, sections, boxes)
          return (
            <div key={section.id} className="flex items-center gap-x-3 px-4 py-2" data-testid="section-row">
              <span aria-hidden="true" data-testid="section-type-icon" className="size-6 shrink-0 bg-primary"
                style={{ maskImage: `url(/icons/type_${isItemType(section.item_type) ? section.item_type : 'things'}.svg)`, WebkitMaskImage: `url(/icons/type_${isItemType(section.item_type) ? section.item_type : 'things'}.svg)`, maskSize: 'contain', WebkitMaskSize: 'contain', maskRepeat: 'no-repeat', WebkitMaskRepeat: 'no-repeat' }} />
              <span className={`flex min-h-11 min-w-0 flex-1 flex-wrap items-center gap-x-2 text-[13px] font-semibold ${section.archived_at ? 'text-muted-foreground' : ''}`}>
                <span className="min-w-0 break-words">{section.name}</span>
                <span className="text-[11px] font-normal text-muted-foreground">{t(`itemType.${isItemType(section.item_type) ? section.item_type : 'things'}`)}</span>
                {section.archived_at && <span className="text-[10px] uppercase">{t('sections.archived')}</span>}
              </span>
              <button aria-label={t('sections.edit')} onClick={() => startEdit(section)} className="flex size-11 shrink-0 items-center justify-center rounded-full text-muted-foreground"><Pencil size={16} /></button>
              <button aria-label={t('sections.more', { name: section.name })} data-testid="section-more" onClick={() => { setError(''); setMenu(section.id) }}
                className="flex size-11 shrink-0 items-center justify-center rounded-full text-muted-foreground"><Ellipsis size={18} /></button>
              {menu === section.id && (
                <Sheet title={section.name} testId="section-menu" onClose={() => { setMenu(null); setError('') }}>
                  <div className="flex flex-col gap-2">
                    <Button variant="outline" className="justify-start" disabled={index === 0} onClick={() => { setMenu(null); void move(section, -1) }}><ChevronUp size={16} />{t('sections.up')}</Button>
                    <Button variant="outline" className="justify-start" disabled={index === sections.length - 1} onClick={() => { setMenu(null); void move(section, 1) }}><ChevronDown size={16} />{t('sections.down')}</Button>
                    <Button variant="outline" className="justify-start" onClick={() => {
                      setMenu(null)
                      void runWrite(() => writeEntity('section', {
                        ...section, archived_at: section.archived_at ? null : new Date().toISOString(),
                      }, section.id))
                    }}>
                      {section.archived_at ? <RotateCcw size={16} /> : <Archive size={16} />}
                      {t(section.archived_at ? 'sections.unarchive' : 'sections.archive')}
                    </Button>
                    <Button variant="outline" className="mt-4 justify-start border-destructive/40 text-destructive" data-testid="section-delete"
                      onClick={() => { if (blocked) setError(t(blocked)); else { setMenu(null); setConfirm(section.id) } }}><Trash2 size={16} />{t('sections.delete')}</Button>
                    <FormError>{error}</FormError>
                  </div>
                </Sheet>
              )}
              {confirm === section.id && (
                <Confirm title={t('sections.deleteTitle', { name: section.name })} action={t('sections.delete')} onCancel={() => setConfirm(null)}
                  onConfirm={() => { void runWrite(() => deleteEntity('section', section.id)); setConfirm(null) }} />
              )}
            </div>
          )
        })}
      </Card>
      {!menu && <FormError>{error}</FormError>}
    </div>
  )
}
