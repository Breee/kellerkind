import { createFileRoute } from '@tanstack/react-router'
import { Placeholder } from '@/components/Placeholder'

export const Route = createFileRoute('/scan')({
  component: () => (
    <Placeholder
      eyebrow="route.scan.eyebrow"
      title="route.scan.title"
      empty="empty.scan"
      action={{ label: 'action.addBox', to: '/boxes' }}
    />
  ),
})
