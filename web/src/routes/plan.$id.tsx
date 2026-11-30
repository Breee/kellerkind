import { createFileRoute } from '@tanstack/react-router'
import { Plan } from '@/components/Plan'

export const Route = createFileRoute('/plan/$id')({
  validateSearch: (search: Record<string, unknown>): { at?: string } => (typeof search.at === 'string' ? { at: search.at } : {}),
  component: PlanScreen,
})

function PlanScreen() {
  const { id } = Route.useParams()
  const { at } = Route.useSearch()
  const navigate = Route.useNavigate()
  return <Plan key={id} id={id} at={at} onSelect={(block) => void navigate({ search: block ? { at: block } : {}, replace: true })} />
}
