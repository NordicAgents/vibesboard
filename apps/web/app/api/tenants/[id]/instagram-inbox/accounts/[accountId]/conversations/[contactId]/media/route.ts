import { handleInboxMedia } from '@/lib/inbox-media-route'

export const runtime = 'nodejs'

type RouteParams = {
  params: Promise<{ id: string; accountId: string; contactId: string }>
}

async function handle(request: Request, { params }: RouteParams) {
  const { id, accountId, contactId } = await params
  return handleInboxMedia(request, {
    tenantId: id,
    accountId,
    contactId,
    channel: 'instagram'
  })
}

export const GET = handle
export const POST = handle
