'use client'

import { useConfirmation } from '@/components/ui/confirmation'
import type { VibeAgent, AgentSharePayload } from '@vibesboard/contracts'
import { useAgentForm } from '@/lib/hooks/use-agent-form'
import { FocusForm } from '@/components/agents/focus-form'

interface AgentFocusViewProps {
  agent: VibeAgent
  share: AgentSharePayload
  canEdit: boolean
  onSwitchToAdvanced: (tab?: 'setup' | 'knowledge') => void
}

export function AgentFocusView({
  agent,
  share,
  canEdit,
  onSwitchToAdvanced
}: AgentFocusViewProps) {
  const askConfirmation = useConfirmation()
  const form = useAgentForm(agent)

  const handleSwitchToAdvanced = async (
    tab: 'setup' | 'knowledge' = 'setup'
  ) => {
    if (form.hasChanges) {
      const proceed = await askConfirmation({
        title: `Discard changes?`,
        description: `Switching editors will discard your unsaved changes.`,
        action: 'Discard changes'
      })
      if (!proceed) return
    }
    onSwitchToAdvanced(tab)
  }

  return (
    <div className="flex h-full">
      {/* Left: Form */}
      <div className="flex-1 overflow-y-auto p-6">
        <div className="mb-4">
          <p className="text-xs text-[#6f7f80] uppercase">Agent</p>
          <h2 className="font-sans text-lg font-semibold text-[#222f30] dark:text-[#f5f8f7]">
            {agent.name}
          </h2>
        </div>
        <FocusForm
          agent={agent}
          share={share}
          form={form}
          onSwitchToAdvanced={() => handleSwitchToAdvanced()}
          onKnowledge={() => handleSwitchToAdvanced('knowledge')}
        />
      </div>
    </div>
  )
}
