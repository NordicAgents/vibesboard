import { NextRequest, NextResponse } from 'next/server'

import { requireAuth } from '@/lib/auth/route-handler'
import { getAgentById } from '@vibesboard/agents/server'
import { isPermittedAgentFileKey } from '@vibesboard/adapter-s3'
import { ingestFileForAgent } from '@vibesboard/ai/file-search'
import {
  getFileByKey,
  insertFiles,
  setFileStatus
} from '@vibesboard/ai/files-store'
import { canEditAgent } from '@vibesboard/agents/permissions'

export const runtime = 'nodejs'

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params
  const authResult = await requireAuth()
  if (!authResult.ok) return authResult.response

  const body = await req.json().catch(() => ({}))
  const fileKey = String(body?.fileKey ?? '').trim()
  const fileName =
    typeof body?.fileName === 'string' ? body.fileName : undefined
  const mimeType =
    typeof body?.mimeType === 'string' ? body.mimeType : undefined
  const fileSize = typeof body?.fileSize === 'number' ? body.fileSize : 0

  if (!fileKey) {
    return NextResponse.json(
      { error: 'fileKey is required for ingestion' },
      { status: 400 }
    )
  }

  const agent = await getAgentById(id)
  if (!agent) return new NextResponse('Not found', { status: 404 })

  const canEdit = await canEditAgent({
    sessionUserId: authResult.user.id,
    agentOwnerId: agent.userId,
    tenantId: agent.tenantId
  })
  if (!canEdit) return new NextResponse('Forbidden', { status: 403 })

  const fileKeys = agent.fileKeys ?? []
  if (!fileKeys.includes(fileKey)) {
    return NextResponse.json(
      { error: 'fileKey is not attached to this agent' },
      { status: 400 }
    )
  }
  // The fileKeys array is caller-writable, so only ingest objects bound to the
  // exact agent (or its owner-scoped legacy staging namespace).
  if (
    !isPermittedAgentFileKey(fileKey, agent.tenantId, agent.id, agent.userId)
  ) {
    return new NextResponse('Forbidden', { status: 403 })
  }

  // Upsert the file record — the upload-url route only creates a presigned URL,
  // so a DB row may not exist yet for newly uploaded files.
  let fileRecord = await getFileByKey(id, fileKey)
  if (!fileRecord) {
    const resolvedName = fileName ?? fileKey.split('/').pop() ?? fileKey
    const resolvedMime = mimeType ?? 'application/octet-stream'
    const created = await insertFiles([
      {
        tenantId: agent.tenantId,
        agentId: id,
        userId: authResult.user.id,
        fileKey,
        fileName: resolvedName,
        mimeType: resolvedMime,
        fileSize
      }
    ])
    fileRecord = created[0]
  }

  try {
    await setFileStatus(fileRecord.id, 'processing', { error: null })
    const result = await ingestFileForAgent({
      tenantId: agent.tenantId,
      agentId: id,
      fileId: fileRecord.id,
      fileKey,
      fileName: fileName ?? fileRecord.fileName,
      mimeType: mimeType ?? fileRecord.mimeType
    })

    if (result.chunksInserted === 0) {
      const reason =
        result.message || 'Ingestion produced no searchable chunks.'
      await setFileStatus(fileRecord.id, 'failed', { error: reason })
      return NextResponse.json(
        { error: reason, chunksInserted: 0 },
        { status: 422 }
      )
    }

    return NextResponse.json({ ok: true, ...result })
  } catch (error) {
    console.error('[file-ingest] Unexpected ingestion failure', {
      error: error instanceof Error ? error.name : 'UnknownError'
    })
    const message = 'File ingestion failed. Please try again.'
    await setFileStatus(fileRecord.id, 'failed', { error: message }).catch(
      () => undefined
    )
    return NextResponse.json({ error: message }, { status: 500 })
  }
}
