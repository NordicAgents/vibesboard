import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { requireModelAdmin } from '@/lib/auth/model-admin'
import {
  listLlmConfigs,
  createLlmConfig,
  resolveTenantNetworkOpts
} from '@vibesboard/ai/tenant-llm-config'
import { validateProviderBaseUrl } from '@vibesboard/ai/provider-ssrf-guard'

export const runtime = 'nodejs'

const createSchema = z
  .object({
    label: z.string().min(1).max(100),
    kind: z.enum([
      'openai',
      'anthropic',
      'openai_compatible',
      'google',
      'nvidia'
    ]),
    modelId: z.string().min(1),
    apiKey: z.string().min(1),
    baseUrl: z.string().url().optional(),
    isDefault: z.boolean().optional()
  })
  .superRefine((v, ctx) => {
    if (v.kind === 'openai_compatible' && !v.baseUrl) {
      ctx.addIssue({
        code: 'custom',
        path: ['baseUrl'],
        message: 'baseUrl is required for openai_compatible providers'
      })
    }
  })


async function loadNetworkSettings(tenantId: string) {
  const row = await resolveTenantNetworkOpts(tenantId)
  return {
    allowPrivateHosts: row.allowPrivateHosts,
    hostAllowlist: row.hostAllowlist
  }
}

/**
 * GET /api/tenants/llm-configs
 * List LLM provider configs. Requires TENANT_ADMIN + BYO_LLM flag.
 */
export async function GET(request: NextRequest) {
  const guard = await requireModelAdmin(request)
  if (!guard.ok) return guard.response

  const configs = await listLlmConfigs(guard.tenantId)
  return NextResponse.json({ configs })
}

/**
 * POST /api/tenants/llm-configs
 * Create a new LLM provider config. Requires TENANT_ADMIN + BYO_LLM flag.
 */
export async function POST(request: NextRequest) {
  const guard = await requireModelAdmin(request)
  if (!guard.ok) return guard.response

  const body = await request.json().catch(() => null)
  const parsed = createSchema.safeParse(body)
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Invalid input', issues: parsed.error.issues },
      { status: 400 }
    )
  }

  // SSRF check — respect per-tenant network access settings
  if (parsed.data.baseUrl) {
    const net = await loadNetworkSettings(guard.tenantId)
    const check = validateProviderBaseUrl(parsed.data.baseUrl, net)
    if (!check.ok) {
      return NextResponse.json({ error: check.error }, { status: 400 })
    }
  }

  const config = await createLlmConfig(guard.tenantId, parsed.data)
  return NextResponse.json({ config }, { status: 201 })
}
