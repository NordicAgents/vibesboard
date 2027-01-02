import { refreshInstagramLogins } from '@vibesboard/channel-instagram/accounts'
export const maxDuration = 300
export async function POST(request: Request) {
  const secret = request.headers.get('x-cron-secret')
  if (!secret || secret !== process.env.CRON_SECRET)
    return new Response(null, { status: 401 })
  const result = await refreshInstagramLogins()
  return Response.json(result, { status: result.failed ? 502 : 200 })
}
