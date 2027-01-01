'use client'

import * as React from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import { type AgentMode } from '@vibesboard/contracts'
import { MAX_CHAT_MESSAGE_LENGTH } from '@vibesboard/agents/chat-history'
import { PromptForm } from '@/components/prompt-form'
import { QuickSuggestions } from '@/components/quick-suggestions'

type AnyFn = (...args: any[]) => any

export interface ChatPanelProps {
  append: AnyFn
  isLoading: boolean
  reload: AnyFn

  messages: any[]
  stop: AnyFn
  input: string

  setInput: (v: any) => void
  sessionLimitReached?: boolean
  isAgentDisabled?: boolean
  quickSuggestions?: string[]
}

// A model finishing a task is not a request from the visitor to close.
export function shouldShowChatCompletion({
  isAgentDisabled,
  sessionLimitReached,
  isLoading
}: Pick<
  ChatPanelProps,
  'sessionLimitReached' | 'isAgentDisabled' | 'isLoading'
> & {
  agentMode?: AgentMode
  isChatComplete?: boolean
}) {
  return !isLoading && Boolean(isAgentDisabled || sessionLimitReached)
}

export function ChatPanel({
  isLoading,
  stop,
  append,
  reload,
  input,
  setInput,
  messages,
  sessionLimitReached,
  isAgentDisabled,
  quickSuggestions = []
}: ChatPanelProps) {
  const canRegenerate = React.useMemo(() => {
    if (isLoading) return false
    const hasUser = messages?.some(m => m.role === 'user')
    const hasAssistant = messages?.some(m => m.role === 'assistant')
    return Boolean(hasUser && hasAssistant)
  }, [isLoading, messages])

  return (
    /* Full-width background, content centered in same column as messages */
    <div className="relative shrink-0 bg-[#f7f7f5] dark:bg-[#222f30]">
      {/* Gradient fade — full width, bleeds upward into the scroll area */}
      <div
        className="pointer-events-none absolute inset-x-0 -top-12 h-12 bg-gradient-to-b from-transparent to-[#f7f7f5] dark:to-[#222f30]"
        aria-hidden="true"
      />

      {/* Centered content column — matches message column width */}
      <div className="mx-auto w-full max-w-full px-3 pt-2 pb-5 sm:max-w-[760px] sm:px-6">
        <AnimatePresence mode="wait">
          {shouldShowChatCompletion({
            sessionLimitReached,
            isAgentDisabled,
            isLoading
          }) ? (
            <motion.div
              key="complete"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.25, ease: [0.16, 1, 0.3, 1] }}
            >
              <p
                role="status"
                className="rounded-xl bg-muted px-4 py-3 text-center text-sm text-muted-foreground"
              >
                {isAgentDisabled
                  ? 'This agent has reached its reply limit.'
                  : 'This chat has reached its reply limit.'}
              </p>
            </motion.div>
          ) : (
            <motion.div
              key="input"
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
              className="space-y-2"
            >
              {/* Quick suggestions */}
              <AnimatePresence>
                {quickSuggestions.length > 0 && (
                  <motion.div
                    initial={{ opacity: 0, height: 0 }}
                    animate={{ opacity: 1, height: 'auto' }}
                    exit={{ opacity: 0, height: 0 }}
                    transition={{ duration: 0.2 }}
                  >
                    <QuickSuggestions
                      suggestions={quickSuggestions}
                      disabled={isLoading}
                      onSelect={async value => {
                        const trimmed = value.trim()
                        if (!trimmed) return
                        setInput('')
                        await append({
                          content: trimmed,
                          role: 'user'
                        })
                      }}
                    />
                  </motion.div>
                )}
              </AnimatePresence>

              {/* Input form */}
              <PromptForm
                onSubmit={async value => {
                  await append({
                    content: value,
                    role: 'user'
                  })
                }}
                input={input}
                setInput={setInput}
                isLoading={isLoading}
                maxLength={MAX_CHAT_MESSAGE_LENGTH}
                onStop={() => stop()}
                canRegenerate={canRegenerate}
                onRegenerate={() => reload()}
              />
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </div>
  )
}
