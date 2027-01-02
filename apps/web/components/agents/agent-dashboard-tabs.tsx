'use client'

import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem
} from '@/components/ui/dropdown-menu'
import {
  SquarePen,
  Bell,
  Star,
  Plug,
  History,
  Brain,
  Inbox,
  ChevronDown,
  Check
} from 'lucide-react'
const menuIcons: Record<string, typeof Bell> = {
  notifications: Bell,
  reviews: Star,
  integrations: Plug,
  history: History,
  memory: Brain,
  'booking-enquiries': Inbox
}
import { useRouter, useSearchParams } from 'next/navigation'
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs'
import { Button } from '@/components/ui/button'
import { AgentSetupTab } from '@/components/agents/agent-setup-tab'
import { AgentTestButton } from '@/components/agents/agent-test-button'
import { AgentKnowledgeTab } from '@/components/agents/agent-knowledge-tab'
import { AgentNotificationSettings } from '@/components/agents/agent-notification-settings'
import { AgentReviewsTab } from '@/components/agents/agent-reviews-tab'
import { AgentShareTab } from '@/components/agents/agent-share-tab'
import { AgentIntegrationsTab } from '@/components/agents/agent-integrations-tab'
import { AgentHandoffSettings } from '@/components/agents/agent-handoff-settings'
import { AgentBookingEnquiries } from '@/components/agents/agent-booking-enquiries'
import { AgentActionsFlow } from '@/components/agents/agent-actions-flow'
import { AgentVersionHistoryTab } from '@/components/agents/agent-version-history-tab'
import { AgentMemoryTab } from '@/components/agents/agent-memory-tab'
import { FeatureGate } from '@/components/tenants/feature-gate-client'
import { useAgentForm } from '@/lib/hooks/use-agent-form'
import { useTenantFeatures } from '@/hooks/use-tenant-features'
import { isKnownAgentDashboardTab } from '@/lib/agent-dashboard-tabs'
import type {
  AgentSharePayload,
  VibeAgent,
  VibeAgentConversation
} from '@vibesboard/contracts'
import { AgentConversations } from './agent-responses'
import { Share2, Settings2 } from 'lucide-react'
import type { ActionCapability } from '@vibesboard/agents/action-config'

interface AgentDashboardTabsProps {
  newChat: () => void
  ask: React.ReactNode
  agent: VibeAgent
  share: AgentSharePayload
  canEdit: boolean

  onOpenConversation: (session: VibeAgentConversation) => void
  defaultTab?: string
  onSwitchToFocus?: () => void
}

const SAVEABLE_TABS = ['setup', 'notifications', 'reviews', 'actions']

export function AgentDashboardTabs({
  agent,
  share,
  canEdit,

  ask,
  newChat,
  onOpenConversation,
  defaultTab = 'overview',
  onSwitchToFocus
}: AgentDashboardTabsProps) {
  const router = useRouter()
  const searchParams = useSearchParams()

  // Resolve legacy tab values
  const resolvedDefault =
    defaultTab === 'configure'
      ? 'setup'
      : defaultTab === 'scheduling' || defaultTab === 'data'
        ? 'actions'
        : defaultTab === 'booking-enquiries'
          ? 'booking-enquiries'
          : defaultTab
  const activeTab = ['overview', 'responses'].includes(resolvedDefault)
    ? 'conversations'
    : resolvedDefault
  const requested = searchParams.get('capability') ?? defaultTab
  const initialActionCapability: ActionCapability | undefined =
    requested === 'scheduling' ||
    requested === 'booking' ||
    requested === 'availability_only' ||
    requested === 'data'
      ? requested
      : undefined
  // Hide tabs whose feature is disabled for the tenant — there's nothing to
  // configure, so the tab would otherwise render an empty panel.
  const { isEnabled: isTenantFeatureEnabled, loading: featuresLoading } =
    useTenantFeatures(agent.tenantId ?? null)
  const actionsEnabled =
    !!agent.tenantId && isTenantFeatureEnabled('AGENT_ACTIONS')

  const form = useAgentForm(agent)
  const {
    fields,
    setters,
    hasChanges,
    saving,
    isDeleting,
    handleSaveAll,
    handleDelete
  } = form

  // ── Tab navigation ──
  const handleTabChange = (value: string) => {
    const params = new URLSearchParams(searchParams.toString())
    params.delete('session')
    params.delete('capability')
    params.set('tab', value)
    router.push(`/agents/${agent.id}?${params.toString()}`)
  }

  // A tab is only renderable if its content exists. The Actions tab depends on
  // the async AGENT_ACTIONS feature (off by default now); Enquiries depends on
  // bookingConfig. If the active tab has no content — e.g. a deep-linked
  // ?tab=actions, or a legacy scheduling/data link that resolves to actions, on
  // a tenant where actions are disabled — clamp to Setup so we never render a
  // blank panel with an orphaned save bar. Don't clamp the Actions tab while
  // features are still loading, so a valid actions deep-link isn't bounced on
  // first paint.
  const isTabAvailable = (tab: string): boolean => {
    if (!isKnownAgentDashboardTab(tab)) return false

    if (tab === 'actions') return actionsEnabled
    if (tab === 'booking-enquiries') return !!agent.bookingConfig?.enabled
    if (tab === 'memory') return fields.memoryEnabled
    return true
  }
  const effectiveTab =
    isTabAvailable(activeTab) || (activeTab === 'actions' && featuresLoading)
      ? activeTab
      : 'setup'

  const showSaveBar = SAVEABLE_TABS.includes(effectiveTab)

  const extraTabs = [
    ['notifications', 'Notifications'],
    ['reviews', 'Reviews'],
    ['integrations', 'Integrations'],
    ['history', 'Version history'],
    ['memory', 'Memory'],
    ['booking-enquiries', 'Enquiries']
  ].filter(([tab]) => isTabAvailable(tab))
  const sections = [
    ['setup', 'General'],
    ['knowledge', 'Knowledge'],
    ...(actionsEnabled ? [['actions', 'Actions']] : [])
  ]
  const configuration = [...sections, ...extraTabs]
  const configuring = configuration.some(([key]) => key === effectiveTab)
  const extraActive = extraTabs.some(([tab]) => tab === effectiveTab)
  return (
    <div
      className={
        'mx-auto w-full max-w-6xl min-w-0 font-switzer ' +
        (effectiveTab === 'ask' ? 'flex h-full flex-col' : '')
      }
    >
      <header className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="mb-1 text-xs font-medium text-muted-foreground">
            {agent.mode === 'collector' ? 'Info collector' : 'Info provider'} ·{' '}
            {agent.allowAnonymous ? 'Public link' : 'Restricted'}
          </p>
          <h1 className="truncate text-2xl font-semibold tracking-tight">
            {agent.name}
          </h1>
        </div>
        <div className="flex items-center gap-2">
          <AgentTestButton agentId={agent.id} variant="outline" />
          <Button
            aria-pressed={effectiveTab === 'share'}
            className="gap-2"
            onClick={() => handleTabChange('share')}
          >
            <Share2 className="size-4" />
            Share
          </Button>
        </div>
      </header>
      <Tabs
        className={
          effectiveTab === 'ask' ? 'flex min-h-0 flex-1 flex-col' : undefined
        }
        value={effectiveTab}
        onValueChange={handleTabChange}
      >
        <div className="flex shrink-0 flex-wrap items-center gap-1 border-b border-border">
          <select
            aria-label="Dashboard section"
            value={configuring ? 'setup' : effectiveTab}
            onChange={event => handleTabChange(event.target.value)}
            className="mb-2 min-w-0 flex-1 rounded-xl border border-border bg-card pl-3 font-medium md:hidden"
          >
            <option value="conversations">Conversations</option>
            <option value="ask">Ask AI</option>

            <option value="setup">Configure</option>
            {effectiveTab === 'share' && <option value="share">Share</option>}
          </select>
          <TabsList className="hidden flex-wrap justify-start gap-1 rounded-none bg-transparent p-0 md:flex [&>button]:rounded-none [&>button]:border-b-2 [&>button]:border-transparent [&>button]:px-2 [&>button]:font-switzer [&>button]:text-sm [&>button]:tracking-normal [&>button]:normal-case [&>button[data-state=active]]:border-foreground [&>button[data-state=active]]:bg-transparent [&>button[data-state=active]]:shadow-none">
            <TabsTrigger value="conversations">Conversations</TabsTrigger>
            <TabsTrigger value="ask">Ask AI</TabsTrigger>

            <TabsTrigger value={configuring ? effectiveTab : 'setup'}>
              Configure
            </TabsTrigger>
          </TabsList>
          {effectiveTab === 'ask' && (
            <button
              type="button"
              onClick={newChat}
              className="ml-auto flex items-center gap-2 rounded-full px-3 py-2 font-switzer text-sm hover:bg-muted"
            >
              <SquarePen className="size-4" />
              New chat
            </button>
          )}
        </div>
        {configuring && (
          <nav
            aria-label="Configure agent"
            className="my-5 flex items-center gap-1"
          >
            <select
              aria-label="Configuration section"
              className="w-full rounded-xl border border-border bg-card pl-3 md:hidden"
              value={effectiveTab}
              onChange={event => handleTabChange(event.target.value)}
            >
              {configuration.map(([key, label]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </select>
            {sections.map(([key, label]) => (
              <button
                type="button"
                key={key}
                aria-current={effectiveTab === key ? 'page' : undefined}
                className="hidden rounded-full px-4 py-2 font-switzer text-sm font-medium text-muted-foreground hover:bg-muted aria-[current=page]:bg-foreground aria-[current=page]:text-background md:block"
                onClick={() => handleTabChange(key)}
              >
                {label}
              </button>
            ))}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button
                  type="button"
                  aria-label="More agent settings"
                  className="group hidden items-center gap-2 rounded-xl px-3 py-2 text-sm hover:bg-muted data-[state=open]:bg-muted md:flex"
                >
                  {extraActive
                    ? extraTabs.find(([key]) => key === effectiveTab)?.[1]
                    : 'More'}
                  <ChevronDown className="size-4 transition-transform group-data-[state=open]:rotate-180" />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent
                align="end"
                sideOffset={6}
                className="w-56 rounded-2xl border-border bg-card p-1.5 shadow-lg"
              >
                {extraTabs.map(([value, label]) => {
                  const Icon = menuIcons[value]
                  return (
                    <DropdownMenuItem
                      key={value}
                      onSelect={() => handleTabChange(value)}
                      className="cursor-pointer gap-3 rounded-xl p-3 font-switzer focus:bg-muted"
                    >
                      <Icon className="size-4 text-muted-foreground" />
                      {label}
                      {effectiveTab === value && (
                        <Check className="ml-auto size-4" />
                      )}
                    </DropdownMenuItem>
                  )
                })}
              </DropdownMenuContent>
            </DropdownMenu>
          </nav>
        )}
        <TabsContent
          className="mt-0 flex min-h-0 flex-1 flex-col data-[state=inactive]:hidden"
          value="ask"
        >
          <div className="flex min-h-0 flex-1 flex-col">{ask}</div>
        </TabsContent>
        <TabsContent value="conversations">
          <AgentConversations
            key={agent.id}
            agent={agent}
            open={onOpenConversation}
          />
        </TabsContent>
        <TabsContent value="setup">
          {activeTab === 'actions' && !featuresLoading && !actionsEnabled && (
            <p role="status" className="rounded-xl border p-4 text-sm">
              Booking is off for this workspace. Ask your platform administrator
              to enable Agent Actions before connecting a calendar.
            </p>
          )}
          {onSwitchToFocus && (
            <Button variant="ghost" className="gap-2" onClick={onSwitchToFocus}>
              <Settings2 className="size-4" />
              Simple editor
            </Button>
          )}
          <AgentSetupTab
            name={fields.name}
            onNameChange={setters.setName}
            instructions={fields.instructions}
            onInstructionsChange={setters.setInstructions}
            greetingText={fields.greetingText}
            onGreetingTextChange={setters.setGreetingText}
            allowAnonymous={fields.allowAnonymous}
            onAllowAnonymousChange={setters.setAllowAnonymous}
            mode={fields.mode}
            onModeChange={setters.setMode}
            maxResponses={fields.maxResponses}
            onMaxResponsesChange={setters.setMaxResponses}
            maxAgentResponses={fields.maxAgentResponses}
            onMaxAgentResponsesChange={setters.setMaxAgentResponses}
            totalResponseCount={agent.totalResponseCount}
            quickSuggestionsMode={fields.quickSuggestionsMode}
            onQuickSuggestionsModeChange={setters.setQuickSuggestionsMode}
            quickSuggestionsCount={fields.quickSuggestionsCount}
            onQuickSuggestionsCountChange={setters.setQuickSuggestionsCount}
            collectionFields={fields.collectionFields}
            onCollectionFieldsChange={setters.setCollectionFields}
            tenantSlug={agent.tenantSlug}
            agentUrl={agent.agentUrl}
            saving={saving}
            canEdit={canEdit}
            agentId={agent.id}
            hasAccessPassword={!!agent.hasAccessPassword}
            llmConfigId={fields.llmConfigId}
            onLlmConfigIdChange={setters.setLlmConfigId}
            tenantId={agent.tenantId}
            memoryEnabled={fields.memoryEnabled}
            onMemoryEnabledChange={setters.setMemoryEnabled}
          />
          {agent.tenantId && (
            <FeatureGate feature="AGENT_HANDOFF" tenantId={agent.tenantId}>
              <div className="mt-5">
                <AgentHandoffSettings
                  agentId={agent.id}
                  handoffTargets={fields.handoffTargets}
                  onChange={setters.setHandoffTargets}
                  disabled={saving || !canEdit}
                />
              </div>
            </FeatureGate>
          )}
        </TabsContent>

        <TabsContent value="knowledge">
          <AgentKnowledgeTab
            agent={agent}
            canEdit={canEdit}
            chatUrl={share.url}
          />
        </TabsContent>

        <TabsContent value="notifications">
          <div className="space-y-5 pb-8">
            {agent.tenantId ? (
              <FeatureGate
                feature="AGENT_NOTIFICATIONS"
                tenantId={agent.tenantId}
              >
                <AgentNotificationSettings
                  config={fields.notificationConfig}
                  onChange={setters.setNotificationConfig}
                  disabled={saving || !canEdit}
                  tenantId={agent.tenantId}
                />
              </FeatureGate>
            ) : (
              <p className="py-8 text-center text-sm text-muted-foreground">
                Notifications require a tenant. Assign this agent to a tenant
                first.
              </p>
            )}
          </div>
        </TabsContent>

        <TabsContent value="reviews">
          <AgentReviewsTab
            googleReviewEnabled={fields.googleReviewEnabled}
            onGoogleReviewEnabledChange={setters.setGoogleReviewEnabled}
            googlePlaceId={fields.googlePlaceId}
            onGooglePlaceIdChange={setters.setGooglePlaceId}
            saving={saving}
            canEdit={canEdit}
          />
        </TabsContent>

        {actionsEnabled && agent.tenantId && (
          <TabsContent value="actions">
            <AgentActionsFlow
              schedulingConfig={fields.schedulingConfig}
              onSchedulingConfigChange={setters.setSchedulingConfig}
              dataConfig={fields.dataConfig}
              onDataConfigChange={setters.setDataConfig}
              calendarAvailabilityConfig={fields.calendarAvailabilityConfig}
              onCalendarAvailabilityConfigChange={
                setters.setCalendarAvailabilityConfig
              }
              bookingConfig={fields.bookingConfig}
              onBookingConfigChange={setters.setBookingConfig}
              disabled={saving || !canEdit}
              tenantId={agent.tenantId}
              collectionFields={fields.collectionFields}
              initialCapability={initialActionCapability}
              hasChanges={hasChanges}
              testUrl={share.url}
              allowAnonymous={fields.allowAnonymous}
              onGoToSetup={() => handleTabChange('setup')}
            />
          </TabsContent>
        )}

        <TabsContent value="share">
          <AgentShareTab
            agent={agent}
            share={share}
            canEdit={canEdit}
            isDeleting={isDeleting}
            onDelete={handleDelete}
          />
        </TabsContent>

        <TabsContent value="integrations">
          <AgentIntegrationsTab agent={agent} canEdit={canEdit} />
        </TabsContent>

        {agent.bookingConfig?.enabled && (
          <TabsContent value="booking-enquiries">
            <AgentBookingEnquiries agentId={agent.id} />
          </TabsContent>
        )}

        <TabsContent value="history">
          <AgentVersionHistoryTab agentId={agent.id} canEdit={canEdit} />
        </TabsContent>

        <TabsContent value="memory">
          <AgentMemoryTab
            agentId={agent.id}
            memoryEnabled={fields.memoryEnabled}
            canEdit={canEdit}
          />
        </TabsContent>
        {showSaveBar && (hasChanges || saving) && canEdit && (
          <div className="sticky bottom-2 z-20 mx-auto mt-4 flex w-fit max-w-full items-center gap-4 rounded-full border border-border bg-card py-2 pr-2 pl-4 shadow-lg">
            <span role="status" className="flex items-center gap-2 text-sm">
              <span className="size-2 rounded-full bg-amber-500" />
              {saving ? 'Saving…' : 'Unsaved changes'}
            </span>
            <Button
              size="sm"
              onClick={handleSaveAll}
              disabled={saving}
              className="rounded-full bg-foreground font-switzer text-sm tracking-normal text-background normal-case hover:bg-foreground/90"
            >
              Save changes
            </Button>
          </div>
        )}
      </Tabs>
    </div>
  )
}
