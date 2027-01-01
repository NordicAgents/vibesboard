'use client'

import type { VibeAgent } from '@vibesboard/contracts'
import { ToolsFilesManager } from '@/components/agents/tools-files-manager'

interface AgentKnowledgeTabProps {
  agent: VibeAgent
  canEdit: boolean
  chatUrl: string
}

export function AgentKnowledgeTab({
  agent,
  canEdit,
  chatUrl
}: AgentKnowledgeTabProps) {
  return (
    <div className="space-y-5 pb-8">
      <ToolsFilesManager agent={agent} canEdit={canEdit} chatUrl={chatUrl} />
    </div>
  )
}
