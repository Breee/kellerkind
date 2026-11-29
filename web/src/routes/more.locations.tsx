import { createFileRoute } from '@tanstack/react-router'
import { Placeholder } from '@/components/Placeholder'

export const Route = createFileRoute('/more/locations')({
  component: () => (
    <Placeholder eyebrow="route.locations.eyebrow" title="route.locations.title" empty="empty.locations" />
  ),
})
