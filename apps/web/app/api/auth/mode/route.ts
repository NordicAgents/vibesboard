import { authSettings } from '@vibesboard/adapter-better-auth'

export const dynamic = 'force-dynamic'
export function GET() {
  const { mode, provider } = authSettings()
  return Response.json(
    { mode, emailDelivery: provider !== 'none' },
    { headers: { 'Cache-Control': 'no-store' } }
  )
}
