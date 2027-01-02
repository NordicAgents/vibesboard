import { NextRequest, NextResponse } from 'next/server'
import { randomUUID } from 'node:crypto'
import { requireAuth } from '@/lib/auth/route-handler'
import { getActiveTenant } from '@/lib/tenant-context'
import { isFeatureEnabled } from '@vibesboard/policy/features'
import { connectDirectInstagram } from '@vibesboard/channel-instagram/accounts'
import { issueChoice, readChoice } from '@/lib/channel-choice'
import { trackActivity } from '@/lib/activity'

const cookie = 'instagram-login'
export async function GET(request: NextRequest) {
  const auth = await requireAuth()
  if (!auth.ok) return auth.response
  const userId = auth.user.id
  const tenantId = await getActiveTenant(userId)
  if (!tenantId || !(await isFeatureEnabled(tenantId, 'INSTAGRAM_INBOX_OAUTH')))
    return new NextResponse('Access denied', { status: 403 })
  const owner = { userId, tenantId, channel: 'instagram-direct' }
  const client_id = process.env.NEXT_PUBLIC_INSTAGRAM_APP_ID
  const url = process.env.NEXT_PUBLIC_APP_URL
  if (!url || !client_id || !process.env.INSTAGRAM_APP_SECRET)
    return new NextResponse(
      'Instagram Login is unavailable. Contact your workspace administrator.',
      { status: 503 }
    )
  const redirectUri = new URL('/api/instagram-inbox/auth/direct', url).href
  const q = request.nextUrl.searchParams
  if (q.get('start') === '1' && q.get('tenant') === tenantId) {
    const state = randomUUID()
    const params = new URLSearchParams({
      client_id,
      redirect_uri: redirectUri,
      response_type: 'code',
      scope: 'instagram_business_basic,instagram_business_manage_messages',
      state,
      force_authentication: '1'
    })
    const res = NextResponse.redirect(
      'https://www.instagram.com/oauth/authorize?' + params
    )
    res.cookies.set(cookie, issueChoice(owner, state), {
      httpOnly: true,
      secure: redirectUri.startsWith('https:'),
      sameSite: 'lax',
      maxAge: 600,
      path: '/api/instagram-inbox/auth/direct'
    })
    return res
  }
  const dest = new URL('/instagram-inbox/accounts', url)
  try {
    const code = q.get('code')
    if (
      !code ||
      readChoice<string>(request.cookies.get(cookie)?.value || '', owner) !==
        q.get('state')
    )
      throw new Error('Invalid login')
    const account = await connectDirectInstagram({
      tenantId,
      userId,
      redirectUri,
      code
    })
    dest.searchParams.set('setup', account.id)
    await trackActivity({
      tenantId,
      userId,
      action: 'channel.connected',
      detail: 'instagram'
    })
  } catch {
    dest.searchParams.set('login', 'failed')
  }
  const res = NextResponse.redirect(dest)
  res.cookies.set(cookie, '', {
    maxAge: 0,
    path: '/api/instagram-inbox/auth/direct'
  })
  return res
}
