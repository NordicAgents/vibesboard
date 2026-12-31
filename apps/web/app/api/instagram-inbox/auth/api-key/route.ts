import { NextRequest, NextResponse } from 'next/server'
import { requireWorkspace } from '@/lib/auth/workspace'
import { isFeatureEnabled } from '@vibesboard/policy/features'
import { connectApiKeyAccount } from '@vibesboard/channel-instagram/accounts'
import { trackActivity } from '@/lib/activity'

export const runtime = 'nodejs'

/**
 * POST — Connect an Instagram account using a Page access token.
 *
 * Body: { accessToken: string, pageId: string }
 */
export async function POST(request: NextRequest) {
  try {
    const authResult = await requireWorkspace(request,'admin')
    if (!authResult.ok) return authResult.response

    const tenantId = authResult.workspace.id

    const hasAccess = await isFeatureEnabled(
      tenantId,
      'INSTAGRAM_INBOX_API_KEY'
    )
    if (!hasAccess) {
      return NextResponse.json(
        {
          error:
            'Instagram API Key connection is not enabled for your workspace'
        },
        { status: 403 }
      )
    }

    const body = await request.json()
    const { accessToken, pageId } = body

    if (!accessToken || typeof accessToken !== 'string') {
      return NextResponse.json(
        { error: 'Access token is required' },
        { status: 400 }
      )
    }

    if (!pageId || typeof pageId !== 'string') {
      return NextResponse.json(
        { error: 'Page ID is required' },
        { status: 400 }
      )
    }

    if (!/^\d+$/.test(pageId.trim())) {
      return NextResponse.json(
        { error: 'Page ID must be a numeric string (e.g. "123456789012345")' },
        { status: 400 }
      )
    }

    const account = await connectApiKeyAccount({
      tenantId,
      accessToken: accessToken.trim(),
      pageId: pageId.trim(),
      userId: authResult.user.id
    })

    await trackActivity({
      action: 'channel.connected',
      userId: authResult.user.id,
      tenantId,
      detail: 'instagram'
    })

    const { accessToken: _token, ...safeAccount } = account
    return NextResponse.json(safeAccount, { status: 201 })
  } catch {
    return NextResponse.json({error:'Connection failed. Check the account ID, token and provider permissions.'},{status:422})
  }
}
