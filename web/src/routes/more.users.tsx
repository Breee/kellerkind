import { createFileRoute } from '@tanstack/react-router'
import { Placeholder } from '@/components/Placeholder'

export const Route = createFileRoute('/more/users')({
  component: () => <Placeholder eyebrow="route.users.eyebrow" title="route.users.title" empty="empty.users" />,
})
