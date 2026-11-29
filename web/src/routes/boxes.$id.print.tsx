import { createFileRoute } from '@tanstack/react-router'
import { Placeholder } from '@/components/Placeholder'

export const Route = createFileRoute('/boxes/$id/print')({
  component: () => (
    <Placeholder eyebrow="route.boxPrint.eyebrow" title="route.boxPrint.title" empty="empty.print" />
  ),
})
