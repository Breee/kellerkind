import { createFileRoute } from '@tanstack/react-router'
import { Placeholder } from '@/components/Placeholder'

export const Route = createFileRoute('/print')({
  component: () => (
    <Placeholder
      eyebrow="route.print.eyebrow"
      title="route.print.title"
      empty="empty.print"
      action={{ label: 'action.print', to: '/boxes' }}
    />
  ),
})
