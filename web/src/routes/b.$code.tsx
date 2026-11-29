import { createFileRoute } from '@tanstack/react-router'
import { Placeholder } from '@/components/Placeholder'

export const Route = createFileRoute('/b/$code')({
  component: () => <Placeholder eyebrow="route.qr.eyebrow" title="route.qr.title" empty="empty.qr" />,
})
