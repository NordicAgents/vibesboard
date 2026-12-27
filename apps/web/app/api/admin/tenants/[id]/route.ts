import { NextResponse } from 'next/server'
import { requireSuperAdmin } from '@/lib/auth/route-handler'
import { getMigrateDb } from '@vibesboard/adapter-postgres/client'
import {
  getTenantDetail,
  updateTenant,
  deleteTenant,
  getTenantBranding
} from '@vibesboard/tenants'
import { validateTenantSlug } from '@/lib/validations'

export const runtime = 'nodejs'

type RouteParams = { params: Promise<{ id: string }> }

export async function GET(req: Request, { params }: RouteParams) {
  const auth = await requireSuperAdmin()
  if (!auth.ok) return auth.response

  const { id } = await params
  const db = getMigrateDb()
  const detail = await getTenantDetail(db, id)
  if (!detail) {
    return NextResponse.json({ error: 'Tenant not found' }, { status: 404 })
  }
  const branding = await getTenantBranding(db, id)

  return NextResponse.json({
    tenant: detail.tenant,
    branding,
    user_count: detail.user_count
  })
}

export async function PUT(req: Request, { params }: RouteParams) {
  const auth = await requireSuperAdmin()
  if (!auth.ok) return auth.response

  const { id } = await params
  const body = await req.json()
  const { name, slug, status } = body

  if (
    name === undefined &&
    slug === undefined &&
    !(status !== undefined && ['active', 'trial', 'suspended'].includes(status))
  ) {
    return NextResponse.json(
      { error: 'No valid fields to update' },
      { status: 400 }
    )
  }

  // Only what changes is checked, so an older name or address never stops an
  // operator from suspending a workspace.
  const current = await getTenantDetail(getMigrateDb(), id)
  if (!current) {
    return NextResponse.json({ error: 'Tenant not found' }, { status: 404 })
  }
  if (
    name !== undefined &&
    name !== current.tenant.name &&
    (typeof name !== 'string' || name.trim().length < 2 || name.length > 100)
  ) {
    return NextResponse.json(
      { error: 'Name must be 2-100 characters' },
      { status: 400 }
    )
  }
  if (
    slug !== undefined &&
    slug !== current.tenant.slug &&
    (typeof slug !== 'string' || !validateTenantSlug(slug))
  ) {
    return NextResponse.json(
      {
        error:
          'Address must be 3-50 lowercase letters, numbers or hyphens, and not a name the app already uses'
      },
      { status: 400 }
    )
  }

  let tenant
  try {
    tenant = await updateTenant(getMigrateDb(), id, { name, slug, status })
  } catch (error) {
    const code =
      (error as { code?: string }).code ??
      (error as { cause?: { code?: string } }).cause?.code
    if (code !== '23505') throw error
    return NextResponse.json(
      { error: 'Another workspace already uses that address' },
      { status: 409 }
    )
  }
  if (!tenant) {
    return NextResponse.json({ error: 'Tenant not found' }, { status: 404 })
  }
  return NextResponse.json({ tenant })
}

export async function DELETE(req: Request, { params }: RouteParams) {
  const auth = await requireSuperAdmin()
  if (!auth.ok) return auth.response

  const { id } = await params
  const deleted = await deleteTenant(getMigrateDb(), id)
  if (!deleted) {
    return NextResponse.json({ error: 'Tenant not found' }, { status: 404 })
  }
  return NextResponse.json({ success: true })
}
