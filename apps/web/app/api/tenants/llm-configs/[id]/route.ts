import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { requireModelAdmin } from '@/lib/auth/model-admin'
import {
  getLlmConfig,
  updateLlmConfig,
  deleteLlmConfig,
  resolveTenantNetworkOpts
} from '@vibesboard/ai/tenant-llm-config'
import { validateProviderBaseUrl } from '@vibesboard/ai/provider-ssrf-guard'

export const runtime = 'nodejs'

const updateSchema = z
  .object({
    label: z.string().min(1).max(100).optional(),
    kind: z
      .enum(['openai', 'anthropic', 'openai_compatible', 'google', 'nvidia'])
      .optional(),
    modelId: z.string().min(1).optional(),
    apiKey: z.string().min(1).optional(),
    baseUrl: z.string().url().optional(),
    isEnabled: z.boolean().optional(),
    isDefault: z.boolean().optional()
  })
  .superRefine((v, ctx) => {
    if (v.kind === 'openai_compatible' && v.baseUrl === undefined) {
      ctx.addIssue({
        code: 'custom',
        path: ['baseUrl'],
        message: 'baseUrl is required when changing kind to openai_compatible'
      })
    }
  })

type Params = { params: Promise<{ id: string }> }


/**
 * GET /api/tenants/llm-configs/[id]
 * Requires TENANT_ADMIN + BYO_LLM flag.
 */
export async function GET(request: NextRequest, { params }: Params) {
  const guard = await requireModelAdmin(request)
  if (!guard.ok) return guard.response

  const { id } = await params
  const config = await getLlmConfig(id, guard.tenantId)
  if (!config) return NextResponse.json({ error: 'Not found' }, { status: 404 })

  return NextResponse.json({ config })
}

/**
 * PATCH /api/tenants/llm-configs/[id]
 * Requires TENANT_ADMIN + BYO_LLM flag.
 */
export async function PATCH(request: NextRequest, { params }: Params) {
  const guard = await requireModelAdmin(request)
  if (!guard.ok) return guard.response

  const body = await request.json().catch(() => null)
  const parsed = updateSchema.safeParse(body)
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Invalid input', issues: parsed.error.issues },
      { status: 400 }
    )
  }

  // SSRF check with per-tenant network settings
  if (parsed.data.baseUrl) {
    const row = await resolveTenantNetworkOpts(guard.tenantId)
    const check = validateProviderBaseUrl(parsed.data.baseUrl, {
      allowPrivateHosts: row.allowPrivateHosts,
      hostAllowlist: row.hostAllowlist
    })
    if (!check.ok)
      return NextResponse.json({ error: check.error }, { status: 400 })
  }

  const { id } = await params
  const config = await updateLlmConfig(id, guard.tenantId, parsed.data)
  if (!config) return NextResponse.json({ error: 'Not found' }, { status: 404 })

  return NextResponse.json({ config })
}

/**
 * DELETE /api/tenants/llm-configs/[id]
 * Requires TENANT_ADMIN + BYO_LLM flag.
 */
export async function DELETE(request: NextRequest, { params }: Params) {
  const guard = await requireModelAdmin(request)
  if (!guard.ok) return guard.response

  const { id } = await params
  const deleted = await deleteLlmConfig(id, guard.tenantId)
  if (!deleted)
    return NextResponse.json({ error: 'Not found' }, { status: 404 })

  return new NextResponse(null, { status: 204 })
}
