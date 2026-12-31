import Link from 'next/link'
import { MessageCircle } from 'lucide-react'

import { Button, type ButtonProps } from '@/components/ui/button'

/** Opens a private chat with the agent, so the owner can try it. */
export function AgentTestButton({
  agentId,
  ...props
}: { agentId: string } & ButtonProps) {
  return (
    <Button asChild {...props}>
      <Link href={`/agents/${agentId}/conversations/new`}>
        <MessageCircle className="mr-2 size-4" />
        Test my agent
      </Link>
    </Button>
  )
}
