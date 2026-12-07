import { useEffect, useState } from 'react'
import { useNavigate } from '@tanstack/react-router'
import { useT, type MessageKey } from '@/lib/i18n'
import { getTourState, setTourState, listRows, listScans, type TourState } from '@/replica/db'
import type { BoxRow } from '@/replica/types'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'

interface Step {
  title: MessageKey
  text: MessageKey
  /** Screen the step points to. Step 1 has none: it is completed by data. */
  to?: '/boxes' | '/search' | '/expiry' | '/more/settings' | '/print' | '/more/account'
}

// F21-02: step 1 is practical; the rest walk through the main screens (F21-03).
const steps: Step[] = [
  { title: 'tour.box.title', text: 'tour.box.text', to: '/boxes' },
  { title: 'tour.search.title', text: 'tour.search.text', to: '/search' },
  { title: 'tour.expiry.title', text: 'tour.expiry.text', to: '/expiry' },
  { title: 'tour.sections.title', text: 'tour.sections.text', to: '/more/settings' },
  { title: 'tour.print.title', text: 'tour.print.text', to: '/print' },
  { title: 'tour.settings.title', text: 'tour.settings.text', to: '/more/account' },
]

// Step 1 completes when a box exists and at least one code was scanned (F21-02).
async function boxStepDone(): Promise<boolean> {
  const boxes = await listRows<BoxRow>('box')
  const scans = await listScans()
  return boxes.length > 0 && scans.length > 0
}

/** Starts once per user and never blocks the app (F21-01, F21-04, edge cases). */
export function Tour() {
  const t = useT()
  const navigate = useNavigate()
  const [state, setState] = useState<TourState | null>(null)

  useEffect(() => {
    void getTourState().then(setState)
  }, [])

  if (!state || state.done) return null

  const index = Math.min(state.step, steps.length - 1)
  const step = steps[index]
  const isLast = index === steps.length - 1

  async function update(next: TourState) {
    await setTourState(next)
    setState(next)
  }

  async function next() {
    if (index === 0 && !(await boxStepDone())) return
    if (isLast) {
      await update({ done: true, step: state!.step })
      return
    }
    await update({ done: false, step: index + 1 })
    const target = steps[index + 1].to
    if (target) void navigate({ to: target })
  }

  async function back() {
    if (index === 0) return
    await update({ done: false, step: index - 1 })
  }

  return (
    <Card className="fixed inset-x-4 bottom-24 z-40 mx-auto max-w-[400px] p-4 shadow-lg md:bottom-6" data-testid="tour" role="dialog" aria-label={t('tour.title')}>
      <p className="eyebrow mb-1">{t('tour.progress', { current: index + 1, total: steps.length })}</p>
      <p className="text-[14px] font-semibold" data-testid="tour-title">{t(step.title)}</p>
      <p className="mt-1 text-[12px] text-muted-foreground">{t(step.text)}</p>
      <div className="mt-4 flex items-center justify-between gap-2">
        <Button variant="ghost" onClick={() => void update({ done: true, step: state.step })} data-testid="tour-skip">{t('tour.skip')}</Button>
        <div className="flex gap-2">
          {index > 0 && <Button variant="outline" onClick={() => void back()} data-testid="tour-back">{t('tour.back')}</Button>}
          <Button onClick={() => void next()} data-testid="tour-next">
            {isLast ? t('tour.finish') : t('tour.next')}
          </Button>
        </div>
      </div>
    </Card>
  )
}
