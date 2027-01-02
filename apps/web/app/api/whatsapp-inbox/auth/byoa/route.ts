import { NextRequest, NextResponse } from 'next/server'
import { requireWorkspace } from '@/lib/auth/workspace'
import { isFeatureEnabled } from '@vibesboard/policy/features'
import { connectByoaAccount } from '@vibesboard/channel-whatsapp/accounts'
import { trackActivity } from '@/lib/activity'

export const runtime = 'nodejs'

/**
 * POST — Connect a WhatsApp Business Account using BYOA (Bring Your Own App).
 *
 * Body: { metaAppId, metaAppSecret, accessToken, webhookVerifyToken, wabaId }
 */
export async function POST(request: NextRequest) {
  try {
    const authResult = await requireWorkspace(request, 'admin')
    if (!authResult.ok) return authResult.response

    const tenantId = authResult.workspace.id

    const hasAccess = await isFeatureEnabled(tenantId, 'WHATSAPP_INBOX_BYOA')
    if (!hasAccess) {
      return NextResponse.json(
        { error: 'WhatsApp BYOA feature is not enabled for your workspace' },
        { status: 403 }
      )
    }

    const body = await request.json()
    const {
      metaAppId,
      metaAppSecret,
      accessToken,
      webhookVerifyToken,
      wabaId
    } = body

    // Validate required fields
    if (!metaAppId || typeof metaAppId !== 'string') {
      return NextResponse.json(
        { error: 'Meta App ID is required' },
        { status: 400 }
      )
    }

    if (!/^\d+$/.test(metaAppId.trim())) {
      return NextResponse.json(
        { error: 'Meta App ID must be a numeric string' },
        { status: 400 }
      )
    }

    if (!metaAppSecret || typeof metaAppSecret !== 'string') {
      return NextResponse.json(
        { error: 'Meta App Secret is required' },
        { status: 400 }
      )
    }

    if (!accessToken || typeof accessToken !== 'string') {
      return NextResponse.json(
        { error: 'Access token is required' },
        { status: 400 }
      )
    }

    if (!webhookVerifyToken || typeof webhookVerifyToken !== 'string') {
      return NextResponse.json(
        { error: 'Webhook verify token is required' },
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

    const account = await connectByoaAccount({
      tenantId,
      metaAppId: metaAppId.trim(),
      metaAppSecret: metaAppSecret.trim(),
      accessToken: accessToken.trim(),
      webhookVerifyToken: webhookVerifyToken.trim(),
      wabaId: wabaId.trim(),
      phoneNumberId: body.phoneNumberId,
      userId: authResult.user.id
    })

    // Return account without encrypted secrets
    await trackActivity({
      action: 'channel.connected',
      userId: authResult.user.id,
      tenantId,
      detail: 'whatsapp'
    })

    const {
      accessToken: _token,
      metaAppSecret: _secret,
      webhookVerifyToken: _vt,
      ...safeAccount
    } = account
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
