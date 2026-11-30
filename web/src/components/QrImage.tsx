import { useEffect, useState } from 'react'
import QRCode from 'qrcode'
import { useT } from '@/lib/i18n'

export function QrImage({
  code, url, size = 220, mono = false,
}: { code: string; url: string; size?: number; mono?: boolean }) {
  const t = useT()
  const [src, setSrc] = useState('')

  useEffect(() => {
    let active = true
    void QRCode.toDataURL(url, {
      errorCorrectionLevel: 'H',
      margin: 2,
      width: size,
      // Print labels need black on white with an intact quiet zone; screen
      // labels use the lime-on-ink palette (F09-05).
      color: mono
        ? { dark: '#000000', light: '#FFFFFF' }
        : { dark: '#C8F54A', light: '#0B0C0E' },
    }).then((data) => { if (active) setSrc(data) })
    return () => { active = false }
  }, [url, size, mono])

  return (
    <div className="flex flex-col items-center">
      <div className={mono ? 'bg-white p-[2mm] leading-[0]' : 'rounded-[20px] bg-background p-3'}>
        {src ? <img src={src} width={size} height={size} alt={t('codes.qrCaption', { code })} className={mono ? 'qr-print' : ''} /> : null}
      </div>
      <span className={mono ? 'print-code code' : 'code mt-2 text-primary'}>{code}</span>
    </div>
  )
}
