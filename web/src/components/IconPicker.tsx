import { useMemo, useState } from 'react'
import { useT } from '@/lib/i18n'
import { ICON_NAMES } from '@/lib/iconnames'
import { foldName } from '@/lib/boxview'

// F23-04: choose the tile icon of an item. '' = automatic (name, then type).
function Glyph({ src, className }: { src: string; className: string }) {
  const url = `url(${src})`
  return <span aria-hidden="true" className={className}
    style={{ maskImage: url, WebkitMaskImage: url, maskSize: 'contain', WebkitMaskSize: 'contain', maskRepeat: 'no-repeat', WebkitMaskRepeat: 'no-repeat', maskPosition: 'center', WebkitMaskPosition: 'center' }} />
}

export function IconPicker({ value, preview, onChange }: { value: string; preview: string; onChange: (icon: string) => void }) {
  const t = useT()
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const matches = useMemo(() => {
    const needle = foldName(query.trim()).replace(/\s+/g, '_')
    return (needle ? ICON_NAMES.filter((name) => name.includes(needle)) : ICON_NAMES).slice(0, 60)
  }, [query])

  return (
    <div className="mt-4">
      <button type="button" data-testid="icon-pick" onClick={() => setOpen(!open)} aria-expanded={open}
        className="flex min-h-11 w-full items-center gap-3 rounded-xl border border-white/[.12] px-3 text-left text-[13px]">
        <Glyph src={preview} className="size-8 shrink-0 bg-primary" />
        <span className="min-w-0 flex-1 truncate">{t('items.icon')}: {value ? value.replace(/_/g, ' ') : t('items.iconAuto')}</span>
      </button>
      {open && (
        <div className="mt-2 rounded-xl border border-white/[.08] bg-secondary p-3" data-testid="icon-grid">
          <input className="mb-3 min-h-11 w-full rounded-lg border border-white/[.12] bg-transparent px-3 text-[13px]"
            value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t('items.iconSearch')} aria-label={t('items.iconSearch')} data-testid="icon-search" />
          <button type="button" data-testid="icon-auto" onClick={() => { onChange(''); setOpen(false) }}
            className={`mb-2 min-h-11 w-full rounded-lg border px-3 text-[12px] font-semibold ${value === '' ? 'border-primary text-primary' : 'border-white/[.12] text-muted-foreground'}`}>
            {t('items.iconAuto')}
          </button>
          <div className="grid max-h-64 grid-cols-5 gap-2 overflow-y-auto sm:grid-cols-6">
            {matches.map((name) => (
              <button key={name} type="button" data-testid={`icon-${name}`} aria-label={name.replace(/_/g, ' ')} aria-pressed={value === name}
                onClick={() => { onChange(name); setOpen(false) }}
                className={`flex aspect-square min-h-11 items-center justify-center rounded-lg border ${value === name ? 'border-primary' : 'border-transparent'} hover:bg-white/[.05]`}>
                <Glyph src={`/icons/${name}.svg`} className="size-7 bg-primary" />
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}
