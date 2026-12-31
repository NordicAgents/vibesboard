'use client'

import { useState } from 'react'
import { PublicAgentExperience } from '@/components/agents/public-agent-experience'
import { AccessGateForm } from '@/components/agents/access-gate-form'
import type { PublicAgent } from '@vibesboard/contracts'

interface GatedWidgetPageProps {
  agent: PublicAgent
  hasExistingAccess: boolean
}

export function GatedWidgetPage({
  agent,
  hasExistingAccess
}: GatedWidgetPageProps) {
  const [verified, setVerified] = useState(hasExistingAccess)
  const [accessToken, setAccessToken] = useState<string>()

  if (verified) {
    return (
      <PublicAgentExperience agent={agent} embed accessToken={accessToken} />
    )
  }

  return (
    <AccessGateForm
      agentId={agent.id}
      agentName={agent.name}
      embed
      onVerified={token => {
        setAccessToken(token)
        setVerified(true)
      }}
    />
  )
}
