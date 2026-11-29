import { createFileRoute } from '@tanstack/react-router'
import { BoxView } from '@/components/BoxView'

export const Route = createFileRoute('/b/$code')({
  component: QrRoute,
})

function QrRoute() {
  const { code } = Route.useParams()
  return <BoxView code={code.toUpperCase()} />
}
