'use client'

import { useCallback, useMemo, useState, useSyncExternalStore } from 'react'
import { motion, AnimatePresence } from 'framer-motion'

import { type PublicAgent } from '@vibesboard/contracts'
import { AgentChat } from '@/components/agent-chat'
import { Button } from '@/components/ui/button'
import { IconCheck, IconClose } from '@/components/ui/icons'
import { GoogleReviewButton } from '@/components/google-review-button'
import { ThumbsUp, ThumbsDown } from 'lucide-react'

interface PublicAgentExperienceProps {
  agent: PublicAgent
  googleReviewPlaceId?: string | null
  embed?: boolean
  /** Tenant branding logo URL. Falls back to /logo_1.png if not set. */
  logoUrl?: string | null
  /** Proof of access for the widget, where cookies may be blocked. */
  accessToken?: string
}

const subscribeToNothing = () => () => {}

export function PublicAgentExperience({
  agent,
  googleReviewPlaceId,
  embed,
  logoUrl,
  accessToken
}: PublicAgentExperienceProps) {
  const [showThankYou, setShowThankYou] = useState(false)
  const [completedConversationId, setCompletedConversationId] = useState<
    string | null
  >(null)
  const [feedbackRating, setFeedbackRating] = useState<
    'positive' | 'negative' | null
  >(null)
  const [feedbackFailed, setFeedbackFailed] = useState(false)
  const [visitorToken, setVisitorToken] = useState<string>()
  const [chatNumber, setChatNumber] = useState(0)
  const [feedbackSubmitting, setFeedbackSubmitting] = useState(false)

  const requestHeaders = useMemo(
    () => ({
      ...(accessToken ? { 'x-access-token': accessToken } : {}),
      ...(visitorToken ? { 'x-visitor-token': visitorToken } : {})
    }),
    [accessToken, visitorToken]
  )

  const handleChatComplete = useCallback(
    (_messages?: unknown, conversationId?: string) => {
      if (conversationId) setCompletedConversationId(conversationId)
      setShowThankYou(true)
    },
    []
  )

  const handleFeedback = useCallback(
    async (rating: 'positive' | 'negative') => {
      if (!completedConversationId || feedbackRating) return
      setFeedbackSubmitting(true)
      setFeedbackFailed(false)
      try {
        const response = await fetch(
          `/api/public/agents/${agent.id}/conversations/${completedConversationId}/feedback`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', ...requestHeaders },
            body: JSON.stringify({ rating })
          }
        )
        if (!response.ok) throw new Error('Feedback was not saved')
        setFeedbackRating(rating)
      } catch {
        setFeedbackFailed(true)
      } finally {
        setFeedbackSubmitting(false)
      }
    },
    [agent.id, completedConversationId, feedbackRating, requestHeaders]
  )

  // Opened directly, a widget page has no website around it to close it.
  const canClose = useSyncExternalStore(
    subscribeToNothing,
    () => Boolean(embed) && window.parent !== window,
    () => false
  )

  const handleClose = useCallback(() => {
    // Wildcard origin is intentional — embed widget runs on unknown parent domains.
    // The receiving side (embed.js) validates e.origin before acting on the message.
    window.parent.postMessage({ type: 'vibeagent:close' }, '*') // nosemgrep: javascript.browser.security.wildcard-postmessage-configuration.wildcard-postmessage-configuration
  }, [])

  const handleStartAgain = useCallback(() => {
    setShowThankYou(false)
    setCompletedConversationId(null)
    setFeedbackRating(null)
    setFeedbackFailed(false)
    setChatNumber(n => n + 1)
  }, [])

  // Generate a consistent avatar gradient from agent name
  const avatarInitial = agent.name?.[0]?.toUpperCase() ?? 'A'
  const avatarColors = [
    'from-violet-400 to-purple-500',
    'from-blue-400 to-indigo-500',
    'from-emerald-400 to-teal-500',
    'from-rose-400 to-pink-500',
    'from-amber-400 to-orange-500'
  ]
  const colorIndex = (agent.name?.charCodeAt(0) ?? 0) % avatarColors.length
  const avatarGradient = avatarColors[colorIndex]

  return (
    <AnimatePresence mode="wait">
      {showThankYou ? (
        /* Thank-you screen — centered card */
        <motion.div
          key="thank-you"
          initial={{ opacity: 0, scale: 0.96, y: 8 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.96 }}
          transition={{ duration: 0.3, ease: [0.16, 1, 0.3, 1] }}
          className="flex flex-1 items-center justify-center bg-[#f7f7f5] p-6 dark:bg-[#222f30]"
        >
          <div className="mx-auto flex w-full max-w-md flex-col items-center gap-6 rounded-3xl border border-[#e4e3e3] bg-[#f5f8f7] p-10 text-center shadow-[0_8px_40px_rgba(0,0,0,0.10)] dark:border-[#344348] dark:bg-[#192425]">
            <motion.div
              initial={{ scale: 0 }}
              animate={{ scale: 1 }}
              transition={{
                delay: 0.15,
                type: 'spring',
                stiffness: 260,
                damping: 20
              }}
              className="flex size-20 items-center justify-center rounded-full bg-emerald-100 dark:bg-emerald-900/30"
            >
              <IconCheck className="size-10 text-emerald-600 dark:text-emerald-400" />
            </motion.div>
            <div className="space-y-2">
              <h2 className="font-sans text-2xl font-medium tracking-tight text-[#222f30] dark:text-[#f5f8f7]">
                Thank you!
              </h2>
              <p className="text-sm leading-relaxed text-[#445e5f] dark:text-[#6f7f80]">
                {agent.mode === 'collector'
                  ? "We've collected your responses."
                  : 'We hope you found what you were looking for!'}
              </p>
            </div>
            {/* Feedback */}
            {completedConversationId && (
              <div className="flex flex-col items-center gap-2">
                <p className="text-xs text-[#6f7f80]">
                  {feedbackRating
                    ? 'Thanks for your feedback!'
                    : feedbackFailed
                      ? 'That did not save. Please try again.'
                      : 'How was your experience?'}
                </p>
                {!feedbackRating && (
                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      aria-label="Rate this conversation positively"
                      onClick={() => handleFeedback('positive')}
                      disabled={feedbackSubmitting}
                      className="flex size-10 items-center justify-center rounded-full border border-[#e4e3e3] bg-white transition-colors hover:border-emerald-300 hover:bg-emerald-50 disabled:opacity-50 dark:border-[#344348] dark:bg-[#1a2425] dark:hover:border-emerald-600 dark:hover:bg-emerald-900/20"
                    >
                      <ThumbsUp className="size-4 text-[#445e5f] dark:text-[#c9cbbe]" />
                    </button>
                    <button
                      type="button"
                      aria-label="Rate this conversation negatively"
                      onClick={() => handleFeedback('negative')}
                      disabled={feedbackSubmitting}
                      className="flex size-10 items-center justify-center rounded-full border border-[#e4e3e3] bg-white transition-colors hover:border-red-300 hover:bg-red-50 disabled:opacity-50 dark:border-[#344348] dark:bg-[#1a2425] dark:hover:border-red-600 dark:hover:bg-red-900/20"
                    >
                      <ThumbsDown className="size-4 text-[#445e5f] dark:text-[#c9cbbe]" />
                    </button>
                  </div>
                )}
                {feedbackRating && (
                  <div className="flex size-8 items-center justify-center">
                    {feedbackRating === 'positive' ? (
                      <ThumbsUp className="size-5 text-emerald-500" />
                    ) : (
                      <ThumbsDown className="size-5 text-red-400" />
                    )}
                  </div>
                )}
              </div>
            )}

            <div className="mt-2 flex flex-col items-center gap-3">
              {!embed && googleReviewPlaceId && agent.mode === 'collector' && (
                <GoogleReviewButton placeId={googleReviewPlaceId} />
              )}
              <Button
                onClick={handleStartAgain}
                variant={embed ? 'outline' : 'default'}
                size="lg"
                className="rounded-full px-10"
              >
                Start a new chat
              </Button>
              {canClose && (
                <Button
                  onClick={handleClose}
                  size="lg"
                  className="rounded-full px-10"
                >
                  Close
                </Button>
              )}
            </div>
          </div>
        </motion.div>
      ) : (
        /* Chat — full-screen, Claude.ai style */
        <motion.div
          key="chat"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.2 }}
          className="flex min-h-0 flex-1 flex-col overflow-hidden bg-[#f7f7f5] dark:bg-[#222f30]"
        >
          {/* Agent header — full width, content centered */}
          <div className="shrink-0 border-b border-[#e4e3e3]/70 bg-[#f5f8f7]/80 backdrop-blur-sm dark:border-[#344348] dark:bg-[#192425]/80">
            <div className="mx-auto flex w-full max-w-[760px] items-center gap-3 px-4 py-3 sm:px-6">
              {/* Agent logo */}
              <div className="flex size-9 shrink-0 items-center justify-center overflow-hidden rounded-full border border-[#e4e3e3] bg-[#f5f8f7] shadow-[0_1px_4px_rgba(0,0,0,0.08)] dark:border-[#344348] dark:bg-[#192425]">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={logoUrl || '/logo_1.png'}
                  alt="agent"
                  className="size-6 object-contain"
                  onError={e => {
                    // Fall back to default logo if custom logo fails to load
                    e.currentTarget.src = '/logo_1.png'
                  }}
                />
              </div>

              {/* Agent name */}
              <div className="min-w-0 flex-1">
                <p className="truncate text-[15px] font-medium text-[#222f30] dark:text-[#f5f8f7]">
                  {agent.name}
                </p>
              </div>

              {/* Only the widget has something to close; a page has its tab. */}
              {canClose && (
                <Button
                  variant="ghost"
                  onClick={handleClose}
                  aria-label="Close chat"
                  className="h-8 gap-1.5 rounded-full px-3 text-[#6f7f80] hover:bg-[#e4e3e3]/60 hover:text-[#222f30] dark:hover:bg-[#344348]/60 dark:hover:text-[#f5f8f7]"
                >
                  <IconClose className="size-4" />
                  <span className="text-xs font-medium">Close chat</span>
                </Button>
              )}
            </div>
          </div>

          {/* Chat body — fills all remaining space */}
          <AgentChat
            key={chatNumber}
            agent={agent}
            endpoint={`/api/public/agents/${agent.id}/chat`}
            onChatComplete={handleChatComplete}
            agentAvatarGradient={avatarGradient}
            agentAvatarInitial={avatarInitial}
            agentLogoUrl={logoUrl}
            embed={embed}
            requestHeaders={requestHeaders}
            onVisitorToken={setVisitorToken}
          />
        </motion.div>
      )}
    </AnimatePresence>
  )
}
