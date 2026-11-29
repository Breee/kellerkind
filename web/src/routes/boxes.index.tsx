import { createFileRoute } from '@tanstack/react-router'
import { Placeholder } from '@/components/Placeholder'

export const Route = createFileRoute('/boxes/')({
  component: () => (
    <Placeholder
      eyebrow="route.boxes.eyebrow"
      title="route.boxes.title"
      empty="empty.boxes"
      action={{ label: 'action.print', to: '/print' }}
    />
  ),
})
