import Link from 'next/link'
import { isMultiTenant } from '@/lib/platform-mode'

import { getAgentsForTenant } from '@vibesboard/agents/server'
import { listAgentConversations } from '@vibesboard/agents/conversations'
import { canEditAgent } from '@vibesboard/agents/permissions'
import { SidebarAgentGroup } from '@/components/sidebar-agent-group'
import { TenantSwitcher } from '@/components/tenants'
import { Button } from '@/components/ui/button'
import { IconPlus } from '@/components/ui/icons'
import {
  getActiveTenant,
  getUserTenants,
  enrichTenantsWithMembers
} from '@/lib/tenant-context'
import { isFeatureEnabled } from '@vibesboard/policy/features'
import { ChannelNavigation } from '@/components/channel-navigation'

export interface SidebarListProps {
  userId?: string
}

export async function SidebarList({ userId }: SidebarListProps) {
  const currentTenantId = userId ? await getActiveTenant(userId) : null
  const rawTenants = userId ? await getUserTenants(userId) : []
  const tenants =
    rawTenants.length > 0 ? await enrichTenantsWithMembers(rawTenants) : []

  const agents = currentTenantId
    ? await getAgentsForTenant(currentTenantId, undefined, 8)
    : []
  const conversations = (
    await Promise.all(
      agents.map(async agent => {
        if (
          !currentTenantId ||
          !userId ||
          !(await canEditAgent({
            sessionUserId: userId,
            tenantId: currentTenantId,
            agentOwnerId: agent.userId
          }))
        )
          return []
        return listAgentConversations(currentTenantId, agent.id, {
          visitors: true,
          limit: 10
        })
      })
    )
  ).flat()

  const conversationsByAgent = conversations.reduce(
    (acc, convo) => {
      if (!acc[convo.agentId]) acc[convo.agentId] = []
      acc[convo.agentId].push(convo)
      return acc
    },
    {} as Record<string, typeof conversations>
  )

  // Check if inbox features are enabled for this tenant
  const whatsappInboxEnabled = currentTenantId
    ? await isFeatureEnabled(currentTenantId, 'WHATSAPP_INBOX')
    : false

  const instagramInboxEnabled = currentTenantId
    ? await isFeatureEnabled(currentTenantId, 'INSTAGRAM_INBOX')
    : false

  return (
    <div className="flex-1 space-y-4 overflow-hidden">
      <div className="px-2">
        <TenantSwitcher
          tenants={tenants}
          currentTenantId={currentTenantId}
          className="w-full"
          allowCreate={isMultiTenant()}
        />
      </div>
      <div className="px-3">
        <Button
          asChild
          className="h-10 w-full justify-start border-0 bg-[#222f30] px-4 text-white shadow-none hover:bg-[#344348] dark:bg-[#f5f8f7] dark:text-[#111918] dark:hover:bg-[#e6ede6]"
        >
          <Link href="/agents/create-chat">
            <IconPlus className="mr-2 size-4" />
            <span>New Agent</span>
          </Link>
        </Button>
      </div>
      <div className="space-y-2 pb-4">
        <div className="flex items-center justify-between px-4">
          <span className="text-[11px] font-medium tracking-[0.08em] text-[#6f7f80] uppercase">
            Recent agents
          </span>
          <Link href="/agents" className="text-xs hover:underline">
            All agents
          </Link>
        </div>
        {agents?.length ? (
          <div className="space-y-0.5 px-2">
            {agents.map(agent => (
              <SidebarAgentGroup
                key={agent.id}
                agent={agent}
                conversations={conversationsByAgent[agent.id] ?? []}
              />
            ))}
          </div>
        ) : (
          <p className="px-4 text-sm text-[#6f7f80]">
            No agents yet. Create one!
          </p>
        )}
      </div>

      {(whatsappInboxEnabled || instagramInboxEnabled) && <ChannelNavigation />}
    </div>
  )
}
