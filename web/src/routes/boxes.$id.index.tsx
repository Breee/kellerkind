import { createFileRoute } from '@tanstack/react-router'
import { Placeholder } from '@/components/Placeholder'

export const Route = createFileRoute('/boxes/$id/')({
  component: () => <Placeholder eyebrow="route.box.eyebrow" title="route.box.title" empty="empty.box" />,
})
