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
import { Inbox, Instagram, Link as LinkIcon } from 'lucide-react'
import { cn } from '@vibesboard/utils'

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

      {(whatsappInboxEnabled || instagramInboxEnabled) && (
        <div className="px-2">
          <InboxNavLink href="/channels" icon={LinkIcon}>
            Channels
          </InboxNavLink>
        </div>
      )}
      {whatsappInboxEnabled && (
        <div className="space-y-2 border-t border-[#e4e3e3] py-4 dark:border-[#344348]">
          <div className="flex items-center justify-between px-4">
            <span className="text-[11px] font-medium tracking-[0.08em] text-[#6f7f80] uppercase">
              WhatsApp Inbox
            </span>
          </div>
          <div className="space-y-0.5 px-2">
            <InboxNavLink href="/whatsapp-inbox/conversations" icon={Inbox}>
              Inbox
            </InboxNavLink>
            <InboxNavLink href="/whatsapp-inbox/accounts" icon={LinkIcon}>
              Accounts
            </InboxNavLink>
          </div>
        </div>
      )}

      {instagramInboxEnabled && (
        <div className="space-y-2 border-t border-[#e4e3e3] py-4 dark:border-[#344348]">
          <div className="flex items-center justify-between px-4">
            <span className="text-[11px] font-medium tracking-[0.08em] text-[#6f7f80] uppercase">
              Instagram Inbox
            </span>
          </div>
          <div className="space-y-0.5 px-2">
            <InboxNavLink href="/instagram-inbox/conversations" icon={Inbox}>
              Inbox
            </InboxNavLink>
            <InboxNavLink href="/instagram-inbox/accounts" icon={LinkIcon}>
              Accounts
            </InboxNavLink>
          </div>
        </div>
      )}
    </div>
  )
}

function InboxNavLink({
  href,
  icon: Icon,
  children
}: {
  href: string
  icon: React.ElementType
  children: React.ReactNode
}) {
  return (
    <Link
      href={href}
      className={cn(
        'flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors duration-150',
        'text-[#222f30] hover:bg-[#e6ede6] dark:text-[#f5f8f7] dark:hover:bg-[#344348]'
      )}
    >
      <Icon className="size-4 text-[#6f7f80] transition-colors duration-150 group-hover:text-accent-orange" />
      {children}
    </Link>
  )
}
