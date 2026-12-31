'use client'

import Link from 'next/link'
import { ChevronRight, Code2, Instagram, MessageSquare } from 'lucide-react'

import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle
} from '@/components/ui/card'
import { useTenantFeatures } from '@/hooks/use-tenant-features'

/** Every other place the agent can be put, listed next to the link and QR. */
export function AgentChannelLinks({
  agentId,
  tenantId
}: {
  agentId: string
  tenantId: string | null
}) {
  const { isEnabled, loading } = useTenantFeatures(tenantId)

  const channels = [
    {
      name: 'Your website',
      icon: Code2,
      href: `/agents/${agentId}?tab=integrations`,
      enabled: true
    },
    {
      name: 'WhatsApp',
      icon: MessageSquare,
      href: '/whatsapp-inbox/accounts',
      enabled: isEnabled('WHATSAPP_INBOX')
    },
    {
      name: 'Instagram',
      icon: Instagram,
      href: '/instagram-inbox/accounts',
      enabled: isEnabled('INSTAGRAM_INBOX')
    }
  ]

  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="text-base">Add it to a channel</CardTitle>
        <CardDescription>
          Put the same agent where your customers already are.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-2">
        {channels.map(({ name, icon: Icon, href, enabled }) => {
          // Say how to turn a channel on rather than hiding that it exists.
          const off = !enabled && !loading
          return (
            <Link
              key={name}
              href={off ? '/settings/tenant' : href}
              className="flex items-center gap-3 rounded-md border p-3 text-sm transition-colors hover:bg-muted/50"
            >
              <Icon className="size-4 shrink-0" />
              <span className="flex-1 font-medium">{name}</span>
              {off && (
                <span className="text-xs text-muted-foreground">
                  Turn on in workspace settings
                </span>
              )}
              <ChevronRight className="size-4 text-muted-foreground" />
            </Link>
          )
        })}
      </CardContent>
    </Card>
  )
}
