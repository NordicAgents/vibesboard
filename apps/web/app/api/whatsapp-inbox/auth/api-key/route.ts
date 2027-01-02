import { NextRequest, NextResponse } from 'next/server'
import { requireWorkspace } from '@/lib/auth/workspace'
import { isFeatureEnabled } from '@vibesboard/policy/features'
import { connectApiKeyAccount } from '@vibesboard/channel-whatsapp/accounts'
import { trackActivity } from '@/lib/activity'

export const runtime = 'nodejs'

/**
 * POST — Connect a WhatsApp Business Account using a System User access token.
 *
 * Body: { accessToken: string, wabaId: string }
 */
export async function POST(request: NextRequest) {
  try {
    const authResult = await requireWorkspace(request, 'admin')
    if (!authResult.ok) return authResult.response

    const tenantId = authResult.workspace.id

    const hasAccess = await isFeatureEnabled(tenantId, 'WHATSAPP_INBOX_API_KEY')
    if (!hasAccess) {
      return NextResponse.json(
        {
          error: 'WhatsApp API Key connection is not enabled for your workspace'
        },
        { status: 403 }
      )
    }

    const body = await request.json()
    const { accessToken, wabaId } = body

    if (!accessToken || typeof accessToken !== 'string') {
      return NextResponse.json(
        { error: 'Access token is required' },
        { status: 400 }
      )
    }

    if (!wabaId || typeof wabaId !== 'string') {
      return NextResponse.json(
        { error: 'WABA ID is required' },
        { status: 400 }
      )
    }

    if (!/^\d+$/.test(wabaId.trim())) {
      return NextResponse.json(
        { error: 'WABA ID must be a numeric string (e.g. "123456789012345")' },
        { status: 400 }
      )
    }

    const account = await connectApiKeyAccount({
      tenantId,
      accessToken: accessToken.trim(),
      wabaId: wabaId.trim(),
      phoneNumberId: body.phoneNumberId,
      userId: authResult.user.id
    })

    await trackActivity({
      action: 'channel.connected',
      userId: authResult.user.id,
      tenantId,
      detail: 'whatsapp'
    })

    const { accessToken: _token, ...safeAccount } = account
    return NextResponse.json(safeAccount, { status: 201 })
  } catch {
    return NextResponse.json(
      {
        error:
          'Connection failed. Check the account ID, Phone Number ID for multi-number accounts, token and provider permissions.'
      },
      { status: 422 }
    )
  }
}
