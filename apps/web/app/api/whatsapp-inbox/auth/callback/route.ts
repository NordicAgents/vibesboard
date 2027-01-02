import { NextRequest, NextResponse } from 'next/server'
import { requireAuth } from '@/lib/auth/route-handler'
import { isFeatureEnabled } from '@vibesboard/policy/features'
import { getActiveTenant } from '@/lib/tenant-context'
import { issueChoice, readChoice } from '@/lib/channel-choice'
import {
  connectOAuthAccount,
  discoverAccounts,
  type OAuthAsset
} from '@vibesboard/channel-whatsapp/accounts'
import { trackActivity } from '@/lib/activity'

export const runtime = 'nodejs'

/**
 * POST — Exchange OAuth authorization code for an access token
 * and connect the WhatsApp Business Account.
 *
 * Discover with { tenantId, code }, then confirm with { tenantId, ticket }.
 */
export async function POST(request: NextRequest) {
  try {
    const authResult = await requireAuth()
    if (!authResult.ok) return authResult.response

    const tenantId = await getActiveTenant(authResult.user.id)
    if (!tenantId) {
      return NextResponse.json({ error: 'No active tenant' }, { status: 400 })
    }

    const hasAccess = await isFeatureEnabled(tenantId, 'WHATSAPP_INBOX_OAUTH')
    if (!hasAccess) {
      return NextResponse.json(
        {
          error: 'WhatsApp OAuth connection is not enabled for your workspace'
        },
        { status: 403 }
      )
    }

    const body = await request.json()
    const owner = { tenantId, userId: authResult.user.id, channel: 'whatsapp' }
    if (body.tenantId !== tenantId)
      return NextResponse.json(
        { error: 'Workspace changed. Refresh and retry.' },
        { status: 400 }
      )
    if (typeof body.code === 'string' && body.code) {
      const options = await discoverAccounts(body.code)
      return NextResponse.json({
        choices: options.map(({ label, asset }) => ({
          label,
          ticket: issueChoice(owner, asset),
          needsPin:
            asset.phone.status === 'PENDING' && !asset.phone.is_on_biz_app
        }))
      })
    }
    const asset = readChoice<OAuthAsset>(body.ticket, owner)
    const account = await connectOAuthAccount({
      ...owner,
      asset,
      pin: body.pin
    })
    await trackActivity({
      action: 'channel.connected',
      userId: authResult.user.id,
      tenantId,
      detail: 'whatsapp'
    })

    const { accessToken, ...safeAccount } = account
    return NextResponse.json(safeAccount, { status: 201 })
  } catch (error: any) {
    console.error('OAuth callback error:', error)
    return NextResponse.json(
      { error: error.message || 'Failed to connect WhatsApp account' },
      { status: 500 }
    )
  }
}
