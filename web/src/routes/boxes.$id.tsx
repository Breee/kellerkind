import { createFileRoute, Outlet } from '@tanstack/react-router'

export const Route = createFileRoute('/boxes/$id')({
  component: () => <Outlet />,
})
