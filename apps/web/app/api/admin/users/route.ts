import { NextResponse } from 'next/server'
import { requireSuperAdmin } from '@/lib/auth/route-handler'
import { getMigrateDb } from '@vibesboard/adapter-postgres/client'
import { listUsers } from '@vibesboard/tenants'

export const runtime = 'nodejs'

/** GET /api/admin/users?search&page — accounts on this platform. */
export async function GET(req: Request) {
  const auth = await requireSuperAdmin()
  if (!auth.ok) return auth.response

  const { searchParams } = new URL(req.url)
  const page = Math.max(1, Number.parseInt(searchParams.get('page') ?? '') || 1)
  const search = searchParams.get('search') || undefined

  return NextResponse.json(await listUsers(getMigrateDb(), { search, page }))
}
