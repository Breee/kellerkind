import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, createFileRoute } from '@tanstack/react-router'
import { ArrowLeft, Package, Printer, QrCode } from 'lucide-react'
import { errorMessage } from '@/lib/api'
import { mintStockCodes } from '@/lib/codes'
import {
  DEFAULT_SHEET_GRID, MAX_LABELS, PAPERS, PAPER_IDS, SIZE_IDS,
  clampColumns, maxColumns, paginate, rowsPerPage, sheetLayout, type PaperId, type SheetGrid, type SizeId,
} from '@/lib/labels'
import { useT } from '@/lib/i18n'
import { useReplicaList } from '@/replica/hooks'
import type { BoxRow, CodeRow } from '@/replica/types'
import { Button } from '@/components/ui/button'
import { QrImage } from '@/components/QrImage'

export const Route = createFileRoute('/print')({
  component: PrintScreen,
})

type Label = { key: string; code?: string; caption: string }

const chip = (active: boolean) =>
  `flex min-h-11 min-w-11 items-center justify-center rounded-full px-3.5 py-2 text-[11px] font-semibold ${active ? 'bg-primary text-primary-foreground' : 'border border-white/[.09] bg-card text-muted-foreground'}`

function PrintScreen() {
  const t = useT()
  const codes = useReplicaList<CodeRow>('code', false)
  const boxes = useReplicaList<BoxRow>('box')
  const [source, setSource] = useState<'blank' | 'boxes'>('blank')
  const [paper, setPaper] = useState<PaperId>('a4')
  const [size, setSize] = useState<SizeId>('m')
  const [perRow, setPerRow] = useState(99)
  const [amount, setAmount] = useState(maxColumns('a4', 'm') * rowsPerPage('a4', 'm'))
  const [sheetGrid, setSheetGrid] = useState<SheetGrid>({ ...DEFAULT_SHEET_GRID })
  const [reuse, setReuse] = useState(true)
  const [chosen, setChosen] = useState<string[]>([])
  // Codes fixed for the print job; while set, the sheet no longer follows the replica.
  const [job, setJob] = useState<string[] | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [zoom, setZoom] = useState(1)
  const frame = useRef<HTMLDivElement>(null)

  const columns = clampColumns(paper, size, perRow)
  const sheet = PAPERS[size === 'sheet' ? 'a4' : paper]
  const layout = sheetLayout(size === 'sheet' ? 'a4' : paper, size, sheetGrid, columns)
  const cell = layout.cell
  const count = Math.min(Math.max(1, Math.round(amount) || 1), MAX_LABELS)

  function selectSize(id: SizeId) {
    if (id === 'sheet') {
      setPerRow(sheetGrid.columns)
      if (size !== 'sheet') setAmount(sheetGrid.columns * sheetGrid.rows)
    }
    setSize(id)
  }

  function setGridValue(key: keyof SheetGrid, value: number) {
    const next = { ...sheetGrid, [key]: value }
    setSheetGrid(next)
    if (key === 'columns' || key === 'rows') setAmount(next.columns * next.rows)
  }

  const sheetFields = [
    ['widthMm', 'print.sheetWidth'], ['heightMm', 'print.sheetHeight'],
    ['columns', 'print.sheetColumns'], ['rows', 'print.sheetRows'],
  ] as const

  const unused = useMemo(() => codes
    .filter((row) => !row.box_id && !row.retired_at && !row.deleted_at)
    .map((row) => row.code), [codes])

  const labels = useMemo<Label[]>(() => {
    if (source === 'boxes') {
      return chosen.flatMap((id) => {
        const box = boxes.find((row) => row.id === id)
        const code = codes.find((row) => row.box_id === id && !row.retired_at && !row.deleted_at)?.code
        return box && code ? [{ key: code, code, caption: box.name }] : []
      })
    }
    const ready = job ?? (reuse ? unused.slice(0, count) : [])
    return Array.from({ length: count }, (_, index) => ({
      key: ready[index] ?? `new-${index}`, code: ready[index], caption: '',
    }))
  }, [source, chosen, boxes, codes, job, reuse, unused, count, t])

  const pages = layout.valid ? paginate(labels, size === 'sheet' ? 'a4' : paper, size, columns, sheetGrid) : []

  useEffect(() => { setJob(null) }, [source, reuse, count])

  useEffect(() => {
    const node = frame.current
    if (!node) return
    const fit = () => setZoom(Math.min(1, node.clientWidth / (sheet.widthMm * 96 / 25.4)))
    fit()
    const observer = new ResizeObserver(fit)
    observer.observe(node)
    return () => observer.disconnect()
  }, [sheet.widthMm])

  async function print() {
    setError('')
    const missing = labels.filter((label) => !label.code).length
    if (missing > 0) {
      setBusy(true)
      try {
        const minted = await mintStockCodes(missing)
        setJob([...labels.flatMap((label) => label.code ? [label.code] : []), ...minted.map((row) => row.code)])
      } catch (cause) {
        setError(errorMessage(cause))
        setBusy(false)
        return
      }
      // Wait until every QR image is in the sheet before the print dialog opens.
      for (let attempt = 0; attempt < 100; attempt++) {
        await new Promise((done) => setTimeout(done, 50))
        if (frame.current?.querySelectorAll('img.qr-print').length === labels.length) break
      }
      setBusy(false)
    }
    window.print()
  }

  return (
    <section className="print-root px-5 pb-28 pt-6">
      <style>{`@page { size: ${sheet.widthMm}mm ${sheet.heightMm}mm; margin: 0; }`}</style>
      <div className="print-controls">
        <Link to="/more" className="mb-5 flex min-h-11 items-center gap-2 text-xs text-muted-foreground"><ArrowLeft size={15} /> {t('route.more.heading')}</Link>
        <p className="eyebrow mb-2">{t('route.print.eyebrow')}</p>
        <h1 className="display-title">{t('route.print.title')}<span className="text-primary">.</span></h1>
        <p className="mt-2 text-sm text-muted-foreground">{t('print.hint')}</p>

        <p className="eyebrow mb-2 mt-7">{t('print.what')}</p>
        <div className="grid grid-cols-2 gap-2" data-testid="print-controls" data-tour="print-controls">
          {([['blank', QrCode, 'print.blank', 'print.blankHint'], ['boxes', Package, 'print.boxes', 'print.boxesHint']] as const).map(([id, Icon, title, hint]) => (
            <button key={id} data-testid={`print-source-${id}`} aria-pressed={source === id} onClick={() => setSource(id)}
              className={`rounded-[20px] border p-4 text-left ${source === id ? 'border-primary bg-primary/10' : 'border-white/[.08] bg-card'}`}>
              <Icon size={20} className={source === id ? 'text-primary' : 'text-muted-foreground'} />
              <span className="mt-3 block text-[13px] font-bold">{t(title)}</span>
              <span className="mt-1 block text-[11px] leading-snug text-muted-foreground">{t(hint)}</span>
            </button>
          ))}
        </div>

        {source === 'blank' ? (
          <div className="mt-5">
            <label className="eyebrow mb-2 block" htmlFor="print-amount">{t('print.amount')}</label>
            <input id="print-amount" data-testid="print-amount" type="number" inputMode="numeric" min={1} max={MAX_LABELS}
              value={amount || ''} onChange={(event) => setAmount(Number(event.target.value))}
              className="h-12 w-28 rounded-2xl border border-white/[.09] bg-secondary px-4 text-sm" />
            {unused.length > 0 && (
              <label className="mt-3 flex min-h-11 items-center gap-2 text-[11px]">
                <input type="checkbox" data-testid="print-reuse" className="mt-0.5" checked={reuse} onChange={() => setReuse(!reuse)} />
                <span>{t('print.reuse', { count: unused.length })}
                  <span className="mt-0.5 block text-muted-foreground">{t('print.reuseHint')}</span></span>
              </label>
            )}
          </div>
        ) : (
          <div className="mt-5" data-testid="print-box-list">
            <div className="mb-2 flex gap-2">
              <button className={chip(false)} data-testid="print-select-all" onClick={() => setChosen(boxes.map((box) => box.id))}>{t('print.selectAll')}</button>
              <button className={chip(false)} onClick={() => setChosen([])}>{t('print.selectNone')}</button>
            </div>
            <div className="grid grid-cols-2 gap-2">
              {boxes.map((box) => (
                <label key={box.id} className="flex min-h-11 items-center gap-2 rounded-xl border border-white/[.08] bg-card px-3 py-2 text-[11px]">
                  <input type="checkbox" checked={chosen.includes(box.id)}
                    onChange={() => setChosen((current) => current.includes(box.id)
                      ? current.filter((id) => id !== box.id) : [...current, box.id])} />
                  <span className="truncate">{box.name || codes.find((row) => row.box_id === box.id && !row.retired_at)?.code || box.id}</span>
                </label>
              ))}
            </div>
          </div>
        )}

        <p className="eyebrow mb-2 mt-6">{t('print.size')}</p>
        <div className="flex flex-wrap gap-2">
          {SIZE_IDS.map((id) => (
            <button key={id} data-testid={`print-size-${id}`} aria-pressed={size === id} className={chip(size === id)} onClick={() => selectSize(id)}>{t(`print.size.${id}`)}</button>
          ))}
        </div>

        {size === 'sheet' ? (
          <div className="mt-5 grid grid-cols-2 gap-3">
            {sheetFields.map(([key, label]) => (
              <label key={key} className="text-[11px] text-muted-foreground">
                <span className="mb-2 block">{t(label)}</span>
                <input type="number" inputMode="numeric" min={key === 'heightMm' ? 15 : key === 'widthMm' ? 10 : 1} max={key === 'widthMm' || key === 'heightMm' ? 100 : key === 'columns' ? 10 : 20} step={key === 'widthMm' || key === 'heightMm' ? .1 : 1}
                  data-testid={`print-sheet-${key}`} value={sheetGrid[key] || ''} onChange={(event) => setGridValue(key, Number(event.target.value))}
                  className="h-12 w-full rounded-2xl border border-white/[.09] bg-secondary px-4 text-sm text-foreground" />
              </label>
            ))}
            {!layout.valid && <p role="alert" className="col-span-2 text-[11px] text-destructive">{t('print.sheetInvalid')}</p>}
          </div>
        ) : (
          <>
            <p className="eyebrow mb-2 mt-5">{t('print.perRow')}</p>
            <div className="flex flex-wrap gap-2">
              {Array.from({ length: maxColumns(paper, size) }, (_, index) => index + 1).map((value) => (
                <button key={value} data-testid={`print-per-row-${value}`} aria-pressed={columns === value} className={chip(columns === value)} onClick={() => setPerRow(value)}>{value}</button>
              ))}
            </div>
            <p className="eyebrow mb-2 mt-5">{t('print.paper')}</p>
            <div className="flex flex-wrap gap-2">
              {PAPER_IDS.map((id) => (
                <button key={id} data-testid={`print-paper-${id}`} aria-pressed={paper === id} className={chip(paper === id)} onClick={() => setPaper(id)}>{t(`print.paper.${id}`)}</button>
              ))}
            </div>
          </>
        )}

        <p className="mt-6 text-[11px] text-muted-foreground" data-testid="print-summary">
          {labels.length === 0 ? t('print.noBoxes')
            : t('print.summary', { count: labels.length, pages: pages.length, width: cell.widthMm, height: cell.heightMm })}
        </p>
        {error && <p role="alert" className="mt-2 text-[11px] text-destructive">{error}</p>}
        <Button className="cta mt-3" data-testid="print-button" disabled={busy || labels.length === 0 || !layout.valid} onClick={() => void print()}>
          <Printer size={17} /> {busy ? t('print.preparing') : t('action.print')}
        </Button>
      </div>

      <div ref={frame} className="mt-6 print:mt-0">
        <div className="print-preview flex flex-col gap-3" data-testid="print-sheet" style={{ zoom }}>
          {pages.map((page, index) => (
            <div key={index} className="print-page shadow-lg" data-testid="print-page" style={{
              width: `${sheet.widthMm}mm`, height: `${sheet.heightMm}mm`, padding: `${layout.verticalMm}mm ${layout.horizontalMm}mm`,
              gridTemplateColumns: `repeat(${layout.columns}, ${cell.widthMm}mm)`, gridAutoRows: `${cell.heightMm}mm`,
              ['--qr' as string]: `${cell.qrMm}mm`,
            }}>
              {page.map((label) => (
                <div className="print-label" key={label.key} data-testid="print-label" data-code={label.code ?? ''}>
                  {label.code
                    ? <QrImage code={label.code} url={`${location.origin}/b/${label.code}`} size={240} mono />
                    : <><div className="print-blank-qr"><b>{t('print.newCode')}</b>{size !== 's' && <span>{t('print.newCodeHint')}</span>}</div><span className="print-code code">··········</span></>}
                  {label.caption && <span className="print-caption">{label.caption}</span>}
                </div>
              ))}
            </div>
          ))}
        </div>
      </div>
    </section>
  )
}
