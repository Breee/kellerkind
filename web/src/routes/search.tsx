import { createFileRoute } from '@tanstack/react-router'
import { Placeholder } from '@/components/Placeholder'

export const Route = createFileRoute('/search')({
  component: () => <Placeholder eyebrow="route.search.eyebrow" title="route.search.title" empty="empty.search" />,
})
