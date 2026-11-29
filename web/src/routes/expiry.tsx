import { createFileRoute } from '@tanstack/react-router'
import { Placeholder } from '@/components/Placeholder'

export const Route = createFileRoute('/expiry')({
  component: () => <Placeholder eyebrow="route.expiry.eyebrow" title="route.expiry.title" empty="empty.expiry" />,
})
