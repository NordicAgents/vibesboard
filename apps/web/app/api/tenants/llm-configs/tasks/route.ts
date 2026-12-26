import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { requireModelAdmin } from '@/lib/auth/model-admin'
import {
  listTaskAssignments,
  setTaskAssignment,
  clearTaskAssignment
} from '@vibesboard/ai/tenant-llm-config'

export const runtime = 'nodejs'

const VALID_TASKS = ['chat', 'embed', 'agent_creator', '*'] as const

const setSchema = z.object({
  task: z.enum(VALID_TASKS),
  configId: z.string().uuid().nullable() // null = clear the assignment
})


/**
 * GET /api/tenants/llm-configs/tasks
 * List all task→config assignments for the active tenant.
 */
export async function GET(request: NextRequest) {
  const g = await requireModelAdmin(request)
  if (!g.ok) return g.response
  const assignments = await listTaskAssignments(g.tenantId)
  return NextResponse.json({ assignments })
}

/**
 * PUT /api/tenants/llm-configs/tasks
 * Assign or clear a task→config mapping.
 * Body: { task, configId }  — configId: null clears the assignment.
 */
export async function PUT(request: NextRequest) {
  const g = await requireModelAdmin(request)
  if (!g.ok) return g.response

  const body = await request.json().catch(() => null)
  const parsed = setSchema.safeParse(body)
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Invalid input', issues: parsed.error.issues },
      { status: 400 }
    )
  }

  const { task, configId } = parsed.data
  if (configId === null) {
    await clearTaskAssignment(g.tenantId, task)
  } else {
    await setTaskAssignment(g.tenantId, task, configId)
  }

  return NextResponse.json({ ok: true })
}
