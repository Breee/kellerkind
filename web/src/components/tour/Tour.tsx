import { useEffect, useRef, useState } from 'react'
import { useRouterState } from '@tanstack/react-router'
import { useT, type MessageKey } from '@/lib/i18n'
import { getTourState, setTourState, type TourState } from '@/replica/db'
import { useReplicaList, useReplicaVersion } from '@/replica/hooks'
import type { ItemRow } from '@/replica/types'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'

interface Context { path: string; items: ItemRow[] }

interface Step {
  id: string
  /** `data-tour` anchors, first visible one wins (rail on desktop, bottom nav or Mehr on mobile). */
  targets: string[]
  /** Action steps advance on their own once this holds (F21-02). */
  done?: (ctx: Context) => boolean
}

const boxPage = /^\/boxes\/([^/]+)\/?$/

// F21-03: the steps, in order.
export const steps: Step[] = [
  { id: 'nav-boxes', targets: ['nav-boxes'], done: ({ path }) => path === '/boxes' },
  { id: 'box-new', targets: ['box-new'], done: ({ path }) => boxPage.test(path) },
  {
    id: 'item-add', targets: ['item-add'],
    done: ({ path, items }) => {
      const id = boxPage.exec(path)?.[1]
      return Boolean(id) && items.some((item) => item.box_id === id)
    },
  },
  { id: 'box-print', targets: ['box-print'] },
  { id: 'nav-search', targets: ['nav-search'], done: ({ path }) => path === '/search' },
  { id: 'search-input', targets: ['search-input'] },
  { id: 'nav-print', targets: ['nav-print', 'more-print', 'nav-more'], done: ({ path }) => path === '/print' },
  { id: 'print-controls', targets: ['print-controls'] },
]

function findTarget(names: string[]): HTMLElement | null {
  for (const name of names) {
    for (const element of document.querySelectorAll<HTMLElement>(`[data-tour="${name}"]`)) {
      if (element.getClientRects().length > 0 && element.checkVisibility()) return element
    }
  }
  return null
}

// Follows the target while it moves (scroll, resize, layout changes).
function useTargetRect(names: string[] | null): DOMRect | null {
  const [rect, setRect] = useState<DOMRect | null>(null)
  const key = names?.join(',') ?? ''
  useEffect(() => {
    if (!key) { setRect(null); return }
    let frame = 0
    let scrolled = false
    const tick = () => {
      const element = findTarget(key.split(','))
      if (element && !scrolled) { element.scrollIntoView({ block: 'center', behavior: 'smooth' }); scrolled = true }
      const next = element?.getBoundingClientRect() ?? null
      setRect((prev) => (prev && next && prev.x === next.x && prev.y === next.y && prev.width === next.width && prev.height === next.height) ? prev : next)
      frame = requestAnimationFrame(tick)
    }
    tick()
    return () => cancelAnimationFrame(frame)
  }, [key])
  return rect
}

/** Starts once per user and never blocks the app (F21-01, F21-04, edge cases). */
export function Tour() {
  const [state, setState] = useState<TourState | null>(null)
  const version = useReplicaVersion() // replay from Konto writes the state
  useEffect(() => { void getTourState().then(setState) }, [version])
  if (!state || state.done) return null
  return <TourStep state={state} onChange={(next) => void setTourState(next).then(() => setState(next))} />
}

function TourStep({ state, onChange }: { state: TourState; onChange: (next: TourState) => void }) {
  const t = useT()
  const path = useRouterState({ select: (s) => s.location.pathname })
  const items = useReplicaList<ItemRow>('item')
  const index = Math.min(state.step, steps.length - 1)
  const step = steps[index]
  const isLast = index === steps.length - 1
  const rect = useTargetRect(step.targets)

  const advance = () => onChange(isLast ? { done: true, step: index } : { done: false, step: index + 1 })
  // Advance only when the action happens while the step is shown, so "Zurück"
  // onto an already-met step does not bounce forward again.
  const reached = step.done?.({ path, items }) ?? false
  const was = useRef({ index, reached })
  useEffect(() => {
    const before = was.current
    was.current = { index, reached }
    if (reached && before.index === index && !before.reached) onChange({ done: false, step: index + 1 })
  }, [reached, index, onChange])

  // The card sits on the half of the screen away from the highlighted control.
  const cardOnTop = rect ? rect.top + rect.height / 2 > window.innerHeight / 2 : false
  const pad = 6

  return (
    <>
      {rect && (
        <div
          aria-hidden
          data-testid="tour-highlight"
          className="pointer-events-none fixed z-40 rounded-2xl ring-2 ring-primary shadow-[0_0_0_9999px_rgba(0,0,0,.45)]"
          style={{ left: rect.left - pad, top: rect.top - pad, width: rect.width + pad * 2, height: rect.height + pad * 2 }}
        />
      )}
      <Card
        className={`fixed inset-x-4 z-40 mx-auto max-w-[400px] p-4 shadow-lg ${cardOnTop ? 'top-20' : 'bottom-24 md:bottom-6'}`}
        data-testid="tour" data-step={step.id} role="dialog" aria-label={t('tour.title')}
      >
        <p className="eyebrow mb-1">{t('tour.progress', { current: index + 1, total: steps.length })}</p>
        <p className="text-[14px] font-semibold" data-testid="tour-title">{t(`tour.${step.id}.title` as MessageKey)}</p>
        <p className="mt-1 text-[12px] text-muted-foreground">{t(`tour.${step.id}.text` as MessageKey)}</p>
        <div className="mt-4 flex items-center justify-between gap-2">
          <Button variant="ghost" onClick={() => onChange({ done: true, step: index })} data-testid="tour-skip">{t('tour.skip')}</Button>
          <div className="flex gap-2">
            {index > 0 && <Button variant="outline" onClick={() => onChange({ done: false, step: index - 1 })} data-testid="tour-back">{t('tour.back')}</Button>}
            <Button onClick={advance} data-testid="tour-next">{isLast ? t('tour.finish') : t('tour.next')}</Button>
          </div>
        </div>
      </Card>
    </>
  )
}
