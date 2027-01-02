'use client'

import { useTenantFeatures } from '@/hooks/use-tenant-features'
import { motion } from 'framer-motion'
import { useRouter } from 'next/navigation'
import { Button } from '@/components/ui/button'
import { IconCheck } from '@/components/ui/icons'
import { AgentTestButton } from '@/components/agents/agent-test-button'
import { Share2, Settings2, BookOpen } from 'lucide-react'

interface AgentCreationSuccessProps {
  tenantId: string | null
  agentId: string
  chatUrl?: string
  setup?: 'booking' | 'scheduling'
  agentName: string
}

export function AgentCreationSuccess({
  tenantId,
  agentId,
  chatUrl,
  agentName,
  setup
}: AgentCreationSuccessProps) {
  const router = useRouter()
  const { loading, isEnabled } = useTenantFeatures(setup ? tenantId : null)
  const blocked = !!tenantId && !loading && !isEnabled('AGENT_ACTIONS')

  const navigate = (path: string) => {
    router.push(path)
    router.refresh()
  }

  return (
    <div className="flex flex-1 items-center justify-center bg-[#f7f7f5] p-6 dark:bg-[#222f30]">
      <div className="mx-auto flex w-full max-w-md flex-col items-center gap-6 rounded-3xl border border-[#e4e3e3] bg-[#f5f8f7] p-10 text-center shadow-[0_8px_40px_rgba(0,0,0,0.10)] dark:border-[#344348] dark:bg-[#192425]">
        <motion.div
          initial={{ scale: 0 }}
          animate={{ scale: 1 }}
          transition={{
            delay: 0.1,
            type: 'spring',
            stiffness: 260,
            damping: 20
          }}
          className="flex size-20 items-center justify-center rounded-full bg-emerald-100 dark:bg-emerald-900/30"
        >
          <IconCheck className="size-10 text-emerald-600 dark:text-emerald-400" />
        </motion.div>

        <motion.div
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.2, duration: 0.4 }}
          className="space-y-2"
        >
          <h2 className="font-sans text-2xl font-medium tracking-tight text-[#222f30] dark:text-[#f5f8f7]">
            Agent created
          </h2>
          <p className="text-sm text-[#445e5f] dark:text-[#6f7f80]">
            <span className="font-medium text-[#222f30] dark:text-[#f5f8f7]">
              {agentName}
            </span>{' '}
            {setup && blocked
              ? 'cannot take bookings yet. Ask your platform administrator to enable Agent Actions for this workspace.'
              : setup
                ? 'needs calendar setup before taking bookings.'
                : 'is saved. Test it before sharing.'}
          </p>
        </motion.div>

        <motion.div
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.35, duration: 0.4 }}
          className="flex w-full flex-col gap-2.5"
        >
          <AgentTestButton agentId={agentId} className="w-full" />
          {setup && !loading && !blocked && (
            <Button
              onClick={() =>
                navigate(`/agents/${agentId}?tab=actions&capability=${setup}`)
              }
            >
              {setup === 'booking'
                ? 'Set up room calendars'
                : 'Set up appointments'}
            </Button>
          )}
          <Button
            variant={setup || chatUrl ? 'secondary' : 'default'}
            onClick={() => navigate(`/agents/${agentId}?tab=knowledge`)}
            className="gap-2"
          >
            <BookOpen className="size-4" />
            Add knowledge
          </Button>
          <div className="flex flex-wrap gap-2">
            <Button
              variant="secondary"
              onClick={() => navigate(`/agents/${agentId}?tab=share`)}
              className="flex-1 gap-2"
            >
              <Share2 className="size-4" />
              Share Link
            </Button>
            <Button
              variant="secondary"
              onClick={() => navigate(`/agents/${agentId}?edit=1`)}
              className="flex-1 gap-2"
            >
              <Settings2 className="size-4" />
              Edit
            </Button>
          </div>
        </motion.div>
      </div>
    </div>
  )
}
