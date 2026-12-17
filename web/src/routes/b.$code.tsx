import { createFileRoute } from '@tanstack/react-router'
import { BoxView } from '@/components/BoxView'

export const Route = createFileRoute('/b/$code')({
  validateSearch: (search: Record<string, unknown>) => ({ payload: typeof search.payload === 'string' ? search.payload : undefined }),
  component: QrRoute,
})

function QrRoute() {
  const { code } = Route.useParams()
  const { payload } = Route.useSearch()
  return <BoxView key={payload ?? code} code={code.toUpperCase()} unknownPayload={payload} />
}
