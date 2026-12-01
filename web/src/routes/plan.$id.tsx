import { createFileRoute } from '@tanstack/react-router'
import { Plan } from '@/components/Plan'

export const Route = createFileRoute('/plan/$id')({
  validateSearch: (search: Record<string, unknown>): { at?: string; edit?: boolean } => ({
    ...(typeof search.at === 'string' ? { at: search.at } : {}),
    ...(search.edit === true || search.edit === 'true' ? { edit: true } : {}),
  }),
  component: PlanScreen,
})

function PlanScreen() {
  const { id } = Route.useParams()
  const { at, edit } = Route.useSearch()
  const navigate = Route.useNavigate()
  return <Plan key={id} id={id} at={at} startEditing={edit} onSelect={(block) => void navigate({ search: block ? { at: block } : {}, replace: true })} />
}
