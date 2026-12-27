import { NextResponse } from 'next/server'
import { requireWorkspace } from '@/lib/auth/workspace'
import { isFeatureEnabled } from '@vibesboard/policy/features'
import {
  getDataConnection,
  getValidDataAccessToken
} from '@vibesboard/data/connections'
import { createDataProvider } from '@vibesboard/data/providers'

export const runtime = 'nodejs'

/**
 * POST /api/data/connections/[id]/test
 * Test a data connection to verify it's working.
 */
export async function POST(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id: connectionId } = await params
  const authResult=await requireWorkspace(req,'admin')
  if(!authResult.ok)return authResult.response
  const tenantId=authResult.workspace.id

  const enabled = await isFeatureEnabled(tenantId, 'AGENT_ACTIONS')
  if (!enabled) {
    return NextResponse.json(
      { error: 'Data actions feature is not enabled' },
      { status: 403 }
    )
  }

  const connection = await getDataConnection(tenantId, connectionId)
  if (!connection) {
    return NextResponse.json({ error: 'Connection not found' }, { status: 404 })
  }

  try {
    const accessToken = await getValidDataAccessToken(connection)
    const provider = createDataProvider(connection, accessToken)
    const result = await provider.testConnection()

    return NextResponse.json(result)
  } catch (error) {
    return NextResponse.json({
      ok: false,
      error: error instanceof Error ? error.message : 'Test failed'
    })
  }
}
