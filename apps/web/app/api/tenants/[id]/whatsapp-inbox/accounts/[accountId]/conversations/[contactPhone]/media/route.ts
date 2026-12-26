import { handleInboxMedia } from '@/lib/inbox-media-route'

export const runtime = 'nodejs'

type RouteParams = {
  params: Promise<{ id: string; accountId: string; contactPhone: string }>
}

async function handle(request: Request, { params }: RouteParams) {
  const { id, accountId, contactPhone } = await params
  return handleInboxMedia(request, {
    tenantId: id,
    accountId,
    contactId: contactPhone,
    channel: 'whatsapp'
  })
}

export const GET = handle
export const POST = handle
