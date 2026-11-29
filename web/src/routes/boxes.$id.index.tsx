import { createFileRoute } from '@tanstack/react-router'
import { BoxView } from '@/components/BoxView'

export const Route = createFileRoute('/boxes/$id/')({
  component: BoxRoute,
})

function BoxRoute() {
  const { id } = Route.useParams()
  return <BoxView id={id} />
}
