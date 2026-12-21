import { useEffect, useRef, useState, type FormEvent } from 'react'
import { useNavigate } from '@tanstack/react-router'
import { Flashlight, Keyboard, ImageUp } from 'lucide-react'
import { prepareZXingModule, readBarcodes } from 'zxing-wasm/reader'
import { useT } from '@/lib/i18n'
import { addScan } from '@/replica/db'
import { useReplicaList, useScans } from '@/replica/hooks'
import { parsePayload } from '@/lib/scan'
import type { CodeRow } from '@/replica/types'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { inputClass } from '@/components/forms'
import scanMark from '@/assets/brand/scan-mark-animated.svg'
import scanLabel from '@/assets/brand/scan-label.svg'

// The wasm is copied into public/ by scripts/copy-wasm.mjs and precached by
// the service worker. Without this override zxing fetches from a CDN.
export const wasmUrl = new URL('/zxing_reader.wasm', location.origin).href
export const wasmReady = Promise.resolve(
  prepareZXingModule({
    overrides: {
      locateFile: (path: string, prefix: string) =>
        path.endsWith('.wasm') ? wasmUrl : prefix + path,
    },
    fireImmediately: true,
  }),
)

export function Scanner({
  onDetected, mode = 'qr', autoStart = false, compact = false, paused = false, manualOnly = false, initialManual = '',
}: { onDetected: (code: string | null, payload?: string) => void; mode?: 'qr' | 'barcode'; autoStart?: boolean; compact?: boolean; paused?: boolean; manualOnly?: boolean; initialManual?: string }) {
  const t = useT()
  const navigate = useNavigate()
  const video = useRef<HTMLVideoElement>(null)
  const last = useRef<string | null>(null)
  const lastAt = useRef(0)
  const detected = useRef(onDetected)
  detected.current = onDetected
  // While paused (a review is open) codes still refresh lastAt, so a code that
  // stays in view does not fire again the moment the scanner resumes.
  const isPaused = useRef(paused)
  const [status, setStatus] = useState<'idle' | 'starting' | 'running' | 'denied' | 'error'>(manualOnly ? 'denied' : autoStart ? 'starting' : 'idle')
  isPaused.current = paused || status === 'denied'
  const [enabled, setEnabled] = useState(manualOnly ? false : autoStart)
  const [manual, setManual] = useState(initialManual)
  const [torch, setTorch] = useState(false)
  const [hasTorch, setHasTorch] = useState(false)
  const [fileError, setFileError] = useState(false)

  useEffect(() => {
    if (!enabled) return
    let active = true
    setStatus('starting')
    const stop = () => { setEnabled(false); setStatus('idle'); setTorch(false); setHasTorch(false) }
    // The camera costs battery: it stops after a minute without a code
    // and when the app goes to the background.
    let idle = setTimeout(stop, 60_000)
    const onHide = () => { if (document.hidden) stop() }
    document.addEventListener('visibilitychange', onHide)
    let stream: MediaStream | undefined
    let timer: ReturnType<typeof setInterval> | undefined
    const canvas = document.createElement('canvas')
    const ctx = canvas.getContext('2d', { willReadFrequently: true })

    async function start() {
      try {
        await wasmReady
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false })
        if (!active || !video.current) return
        video.current.srcObject = stream
        await video.current.play()
        // Manual entry can cancel camera startup while getUserMedia/play is pending.
        if (!active) return
        setStatus('running')
        const track = stream.getVideoTracks()[0]
        const capabilities = track.getCapabilities?.() as { torch?: boolean } | undefined
        setHasTorch(Boolean(capabilities?.torch))
        let busy = false
        timer = setInterval(async () => {
          const element = video.current
          if (busy) return
          if (!ctx || !element || element.readyState < HTMLMediaElement.HAVE_CURRENT_DATA || !element.videoWidth) return
          canvas.width = element.videoWidth
          canvas.height = element.videoHeight
          ctx.drawImage(element, 0, 0, canvas.width, canvas.height)
          busy = true
          try {
            const hits = await readBarcodes(ctx.getImageData(0, 0, canvas.width, canvas.height), {
              formats: mode === 'barcode' ? ['EAN13', 'EAN8', 'UPCA'] : ['QRCode'],
              tryHarder: true, tryDenoise: true, maxNumberOfSymbols: 1,
            })
            if (hits.length > 0) {
              const code = parsePayload(hits[0].text, mode)
              const now = Date.now()
              if (!code && mode === 'qr' && !isPaused.current) {
                stop()
                detected.current(null, hits[0].text)
              } else if (code && !isPaused.current && (code !== last.current || now - lastAt.current > 3000)) {
                last.current = code
                lastAt.current = now
                clearTimeout(idle)
                idle = setTimeout(stop, 60_000)
                if (mode === 'qr') void addScan(code)
                detected.current(code)
              } else if (code) lastAt.current = now
            }
          } catch {
            // A single bad frame is not an error; keep decoding.
          } finally {
            busy = false
          }
        }, 100)
      } catch (cause) {
        console.error('scanner start failed', cause)
        if (active) setStatus('denied')
      }
    }
    void start()
    return () => {
      active = false
      clearTimeout(idle)
      document.removeEventListener('visibilitychange', onHide)
      if (timer) clearInterval(timer)
      stream?.getTracks().forEach((track) => track.stop())
    }
  }, [mode, enabled])

  async function toggleTorch() {
    const track = video.current?.srcObject instanceof MediaStream ? video.current.srcObject.getVideoTracks()[0] : undefined
    if (!track) return
    await track.applyConstraints({ advanced: [{ torch: !torch } as MediaTrackConstraintSet] })
    setTorch(!torch)
  }

  function submitManual(event: FormEvent) {
    event.preventDefault()
    const code = parsePayload(manual, mode)
    if (!code) {
      if (mode === 'qr' && !/^[A-Z0-9-]+$/i.test(manual.trim())) onDetected(null, manual.trim())
      else setStatus('error')
      return
    }
    if (mode === 'qr') void addScan(code)
    onDetected(code)
  }

  // F10-08: a picture of the code works where the camera does not.
  async function readFile(file: File | undefined) {
    if (!file) return
    try {
      await wasmReady
      const hits = await readBarcodes(file, {
        formats: mode === 'barcode' ? ['EAN13', 'EAN8', 'UPCA'] : ['QRCode'],
        tryHarder: true, tryDenoise: true, maxNumberOfSymbols: 1,
      })
      const code = hits.length > 0 ? parsePayload(hits[0].text, mode) : null
      if (!code) {
        setEnabled(false)
        if (mode === 'qr' && hits.length > 0) onDetected(null, hits[0].text)
        else setFileError(true)
        return
      }
      setFileError(false)
      if (mode === 'qr') void addScan(code)
      onDetected(code)
    } catch {
      setEnabled(false)
      setFileError(true)
    }
  }

  const codes = useReplicaList<CodeRow>('code', false)
  const scans = useScans()
  void codes

  Object.assign(window, {
    __kkScan: { wasmUrl, ready: wasmReady, mode, result: () => last.current },
  })

  return (
    <div>
      <div className={`relative flex ${compact ? 'h-[220px]' : 'h-[340px]'} w-full flex-col items-center justify-center overflow-hidden rounded-[26px] border border-white/[.08] bg-[radial-gradient(ellipse_at_50%_48%,#282b2c_0%,#191b1f_42%,#111215_100%)]`}>
        <video ref={video} playsInline muted className="absolute inset-0 size-full object-cover opacity-90" data-testid="camera" />
        <div className={`relative ${compact ? 'h-[90px] w-full max-w-[250px]' : 'h-[190px] w-full max-w-[230px]'} rounded-[28px] border-2 border-primary shadow-[0_0_48px_rgba(200,245,74,.09)]`} />
        {status !== 'idle' && (
          <p className={`relative ${compact ? 'mt-3' : 'mt-6'} rounded-full bg-black/50 px-3 py-1 text-[11px] text-foreground`}>
            {status === 'starting' ? t('scan.starting') : status === 'denied' ? t('scan.denied') : status === 'error' ? t('scan.decodeError') : t(mode === 'barcode' ? 'barcode.hint' : 'scan.hint')}
          </p>
        )}
        {!enabled && status !== 'denied' && (
          <button data-testid="scan-start" onClick={() => setEnabled(true)}
            className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-3 bg-black/40 text-foreground">
            <img src={mode === 'barcode' ? scanLabel : scanMark} alt="" className="size-14" />
            <span className="text-[14px] font-semibold">{t('scan.start')}</span>
            <span className="text-[11px] text-muted-foreground">{t('scan.idle')}</span>
          </button>
        )}
        {hasTorch && (
          <button data-testid="torch" aria-label={t('scan.torch')} onClick={() => void toggleTorch()}
            className="absolute right-4 top-4 z-10 flex size-11 items-center justify-center rounded-full bg-black/60 text-primary">
            <Flashlight size={20} />
          </button>
        )}
      </div>

      {status === 'denied' && (
        <Card className="mt-4 p-5">
          <form onSubmit={submitManual} className="flex gap-2">
            <input className={inputClass} value={manual} onChange={(event) => setManual(event.target.value)}
              placeholder={t('scan.manual')} aria-label={t('scan.manual')} />
            <Button type="submit">{t('scan.manualSubmit')}</Button>
          </form>
        </Card>
      )}
      <label className="mt-4 flex min-h-11 cursor-pointer items-center gap-2 text-[11px] text-muted-foreground">
        <ImageUp size={15} /> {t('scan.upload')}
        <input type="file" accept="image/*" className="sr-only" data-testid="scan-file"
          onChange={(event) => { void readFile(event.target.files?.[0]); event.target.value = '' }} />
      </label>
      {fileError && <p data-testid="scan-file-error" className="mt-2 text-[11px] text-destructive">{t('scan.uploadNone')}</p>}
      {status !== 'denied' && (
        <button onClick={() => { isPaused.current = true; setEnabled(false); setStatus('denied') }} className="mt-4 flex min-h-11 items-center gap-2 text-[11px] text-muted-foreground">
          <Keyboard size={15} /> {t('scan.manual')}
        </button>
      )}

      {mode === 'qr' && scans.length > 0 && (
        <div className="mt-6">
          <p className="eyebrow mb-3">{t('scan.last')}</p>
          <div className="flex gap-3 overflow-x-auto pb-1">
            {scans.map((scan) => (
              <button key={scan.id} onClick={() => navigate({ to: '/b/$code', params: { code: scan.code }, search: { payload: undefined } })}
                className="min-w-[130px] rounded-2xl border border-white/[.07] bg-card p-3 text-left">
                <span className="code block text-[11px] text-primary">{scan.code}</span>
                <span className="mt-1 block text-[10px] text-muted-foreground">{new Date(scan.at).toLocaleTimeString()}</span>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}
