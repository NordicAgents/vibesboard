import { requireAuth } from '@/lib/auth/route-handler'
import { listUserWorkspaces } from '@/lib/tenant-context'

export async function GET() {
  const session = await requireAuth()
  if (!session.ok) return session.response

  const workspaces = await listUserWorkspaces(session.user.id)
  return Response.json(
    { workspaces },
    { headers: { 'Cache-Control': 'private, no-store' } }
  )
}
