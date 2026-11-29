import { createFileRoute } from '@tanstack/react-router'
import { Placeholder } from '@/components/Placeholder'

export const Route = createFileRoute('/more/sections')({
  component: () => (
    <Placeholder eyebrow="route.sections.eyebrow" title="route.sections.title" empty="empty.sections" />
  ),
})
