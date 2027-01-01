'use client'

import {
  Bot,
  Check,
  ChevronDown,
  Globe,
  Plus as IconPlus,
  SlidersHorizontal,
  X as IconX
} from 'lucide-react'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Button } from '@/components/ui/button'
import { Switch } from '@/components/ui/switch'
import { AnonymousChatSwitch } from './anonymous-chat-switch'
import { draftReady } from '@/lib/creator-message'
import { cn } from '@vibesboard/utils'
import type {
  AgentToolType,
  AgentMode,
  AgentBookingConfig
} from '@vibesboard/contracts'

export interface AgentFormData {
  name?: string
  instructions?: string
  greetingText?: string
  allowAnonymous?: boolean
  tools?: AgentToolType[]
  fileKeys?: string[]
  sourceUrls?: string[]
  collectionFields?: import('@vibesboard/contracts').CollectionField[]
  retrievalStrategy?: import('@vibesboard/contracts').RetrievalStrategy
  mode?: AgentMode
  maxResponses?: number | null
  maxAgentResponses?: number | null
  quickSuggestionsMode?: 'off' | 'smart' | 'always'
  quickSuggestionsCount?: number
  bookingConfig?: AgentBookingConfig
}

interface AgentBuilderFormPreviewProps {
  formData: AgentFormData
  onFormChange: (data: AgentFormData) => void
  onCreateAgent: () => void
  isCreating?: boolean
  isUploading?: boolean
  userId?: string
  className?: string
  onClose?: () => void
}

function Choice<T extends string>({
  label,
  options,
  value,
  change
}: {
  label: string
  options: readonly (readonly [T, string])[]
  value: T
  change: (value: T) => void
}) {
  return (
    <fieldset className="space-y-2">
      <legend className="text-sm font-medium">{label}</legend>
      <div className="flex gap-1 rounded-xl bg-muted p-1">
        {options.map(([id, text]) => (
          <button
            key={id}
            type="button"
            aria-pressed={value === id}
            className={cn(
              'flex-1 rounded-lg px-1 py-2 text-sm font-medium focus-visible:ring-2 focus-visible:ring-[#82b95a]',
              value === id
                ? 'bg-[#284638] text-white shadow-sm dark:bg-[#a7e26e] dark:text-[#18261e]'
                : 'text-muted-foreground hover:text-foreground'
            )}
            onClick={() => change(id)}
          >
            {text}
          </button>
        ))}
      </div>
    </fieldset>
  )
}

export function AgentBuilderFormPreview({
  formData,
  onFormChange,
  onCreateAgent,
  isCreating,
  isUploading,
  className,
  onClose
}: AgentBuilderFormPreviewProps) {
  const update = (patch: Partial<AgentFormData>) =>
    onFormChange({ ...formData, ...patch })
  const ready = draftReady(formData)
  const mode = formData.quickSuggestionsMode ?? 'smart'
  const count = formData.quickSuggestionsCount ?? 4
  const links = formData.sourceUrls?.length ?? 0
  const summary =
    'flex min-h-11 cursor-pointer list-none items-center gap-2 text-sm font-medium [&::-webkit-details-marker]:hidden'
  return (
    <aside
      aria-label="Agent draft"
      className={cn(
        'flex h-full flex-col border-l border-border bg-[#fbfcfa] font-switzer text-foreground dark:bg-[#192425]',
        className
      )}
    >
      <header className="flex shrink-0 items-center gap-3 border-b border-border px-5 py-4">
        <h2 className="text-lg font-semibold">Your draft</h2>
        {ready && !isUploading && (
          <span className="flex items-center gap-1 rounded-full bg-[#e6f4da] px-2 py-1 text-xs text-[#325530] dark:bg-[#2b4034] dark:text-[#c2edad]">
            <Check className="size-3" />
            Ready
          </span>
        )}
        {onClose && (
          <Button
            variant="ghost"
            size="sm"
            className="ml-auto size-8 p-0"
            aria-label="Hide preview"
            onClick={onClose}
          >
            <IconX className="size-4" />
          </Button>
        )}
      </header>
      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-4">
        <div className="flex items-center gap-3">
          <span className="grid size-11 shrink-0 place-items-center rounded-2xl bg-[#e6f4da] text-[#426236] dark:bg-[#2b4034] dark:text-[#b5e98b]">
            <Bot className="size-6" />
          </span>
          <label className="min-w-0 flex-1 text-xs text-muted-foreground">
            Agent name
            <Input
              value={formData.name ?? ''}
              onChange={e => update({ name: e.target.value })}
              maxLength={120}
              placeholder="e.g., Support Assistant"
              className="h-8 rounded-md border-0 bg-transparent px-0 text-base font-semibold text-foreground shadow-none"
            />
          </label>
        </div>
        <label className="block space-y-1.5 text-sm font-medium">
          <span>
            {formData.mode === 'collector'
              ? 'Greeting and first question'
              : 'Greeting'}
          </span>
          <Textarea
            value={formData.greetingText ?? ''}
            onChange={e => update({ greetingText: e.target.value })}
            placeholder={
              formData.mode === 'collector'
                ? 'e.g., Welcome! What’s your name?'
                : 'e.g., Hi! How can I help you today?'
            }
            rows={2}
            className="[field-sizing:content] max-h-44 min-h-[64px] rounded-2xl rounded-tl-sm bg-[#ecf3eb] px-3 py-2.5 font-normal dark:bg-[#243632]"
          />
        </label>
        <label className="block space-y-1.5 text-sm font-medium">
          <span>Instructions</span>
          <Textarea
            value={formData.instructions ?? ''}
            onChange={e => update({ instructions: e.target.value })}
            maxLength={20000}
            placeholder="Describe how the agent should behave..."
            rows={4}
            className="[field-sizing:content] max-h-[42vh] min-h-[100px] rounded-xl px-3 py-2.5 font-normal"
          />
        </label>
        {formData.bookingConfig && (
          <p className="text-sm text-muted-foreground">
            Connect room calendars in Actions after creation.
          </p>
        )}
        {!!formData.fileKeys?.length && (
          <ul className="text-sm text-muted-foreground">
            {formData.fileKeys.map(key => (
              <li key={key} className="truncate">
                {key.split('/').pop()?.replace(/^\d+-/, '')}
              </li>
            ))}
          </ul>
        )}
        <div className="divide-y divide-border border-y border-border">
          <details className="group">
            <summary className={summary}>
              <Globe className="size-4" />
              Web
              <span className="ml-auto text-xs font-normal text-muted-foreground">
                {links ? links + ' / 5 links' : 'Add links'}
              </span>
              <ChevronDown className="size-4 group-open:rotate-180" />
            </summary>
            <div className="space-y-3 pb-3">
              <div className="space-y-1.5">
                {(formData.sourceUrls ?? []).map((url, idx) => (
                  <div
                    key={url}
                    className="flex items-center gap-2 rounded border bg-card px-2 py-1.5"
                  >
                    <span className="flex-1 truncate text-xs">{url}</span>
                    <button
                      type="button"
                      aria-label={`Remove ${url}`}
                      onClick={() => {
                        const next = (formData.sourceUrls ?? []).filter(
                          (_, i) => i !== idx
                        )
                        onFormChange({ ...formData, sourceUrls: next })
                      }}
                      className="shrink-0 text-muted-foreground hover:text-destructive"
                    >
                      <IconX className="size-3.5" />
                    </button>
                  </div>
                ))}
                {(formData.sourceUrls?.length ?? 0) < 5 && (
                  <form
                    onSubmit={e => {
                      e.preventDefault()
                      const input = e.currentTarget.elements.namedItem(
                        'newUrl'
                      ) as HTMLInputElement
                      const value = input?.value?.trim()
                      if (!value) return
                      try {
                        new URL(value)
                      } catch {
                        return
                      }
                      const current = formData.sourceUrls ?? []
                      if (current.includes(value) || current.length >= 5) return
                      onFormChange({
                        ...formData,
                        sourceUrls: [...current, value]
                      })
                      input.value = ''
                    }}
                    className="flex items-center gap-1.5"
                  >
                    <Input
                      name="newUrl"
                      type="url"
                      required
                      pattern="https?://.+"
                      aria-label="Website URL"
                      placeholder="https://example.com"
                      className="h-9 min-w-0 flex-1 font-switzer text-xs"
                    />
                    <Button
                      type="submit"
                      size="sm"
                      variant="ghost"
                      className="h-8 px-2"
                    >
                      Add link <IconPlus className="size-3.5" />
                    </Button>
                  </form>
                )}
              </div>

              <label className="flex items-center justify-between gap-2 text-sm">
                <span>
                  Web Search
                  <span className="block text-xs text-muted-foreground">
                    Read links visitors share.
                  </span>
                </span>
                <Switch
                  aria-label="Web Search"
                  checked={
                    formData.tools?.includes('builtin:web_fetch') ?? false
                  }
                  onCheckedChange={enabled =>
                    update({ tools: enabled ? ['builtin:web_fetch'] : [] })
                  }
                />
              </label>
            </div>
          </details>
          <details className="group">
            <summary className={summary}>
              <SlidersHorizontal className="size-4" />
              Advanced settings
              <ChevronDown className="ml-auto size-4 group-open:rotate-180" />
            </summary>
            <div className="space-y-4 pt-2 pb-4">
              <Choice
                label="Agent mode"
                value={formData.mode ?? 'provider'}
                options={
                  [
                    ['provider', 'Answer questions'],
                    ['collector', 'Collect info']
                  ] as const
                }
                change={mode => update({ mode })}
              />
              <div className="grid grid-cols-2 gap-3">
                {(['maxResponses', 'maxAgentResponses'] as const).map(
                  (field, i) => {
                    const max = i ? 100000 : 500
                    return (
                      <label
                        key={field}
                        className="text-xs text-muted-foreground"
                      >
                        Replies per {i ? 'agent' : 'session'}
                        <Input
                          type="number"
                          min={1}
                          max={max}
                          value={formData[field] ?? ''}
                          placeholder="Unlimited"
                          className="mt-1 h-9"
                          onChange={e =>
                            update({
                              [field]: e.target.value
                                ? Math.max(
                                    1,
                                    Math.min(
                                      max,
                                      Math.floor(Number(e.target.value))
                                    )
                                  )
                                : null
                            })
                          }
                        />
                      </label>
                    )
                  }
                )}
              </div>
              <Choice
                label="Quick suggestions"
                value={mode}
                options={
                  [
                    ['off', 'Off'],
                    ['smart', 'Smart'],
                    ['always', 'Always']
                  ] as const
                }
                change={quickSuggestionsMode =>
                  update({ quickSuggestionsMode })
                }
              />
              <div className="flex items-center justify-between gap-3 text-xs text-muted-foreground">
                <p>
                  {mode === 'off'
                    ? 'No suggested replies.'
                    : mode === 'always'
                      ? 'Suggest replies after each message.'
                      : 'Suggest replies when a choice helps.'}
                </p>
                {mode !== 'off' && (
                  <label className="flex items-center gap-2 whitespace-nowrap">
                    Up to
                    <select
                      aria-label="Suggestions count"
                      className="rounded-lg border border-border bg-card px-2 py-1.5 text-sm text-foreground"
                      value={count}
                      onChange={e =>
                        update({
                          quickSuggestionsCount: Number(e.target.value)
                        })
                      }
                    >
                      {[1, 2, 3, 4, 5].map(n => (
                        <option key={n}>{n}</option>
                      ))}
                    </select>
                  </label>
                )}
              </div>
            </div>
          </details>
        </div>
        <AnonymousChatSwitch
          checked={formData.allowAnonymous ?? true}
          onCheckedChange={allowAnonymous => update({ allowAnonymous })}
        />
      </div>
      <footer className="shrink-0 border-t border-border px-5 py-3">
        {!ready && (
          <p className="mb-2 text-center text-xs text-muted-foreground">
            {!formData.name && !formData.instructions && !formData.greetingText
              ? 'Start in chat or fill in the draft here.'
              : (formData.name?.trim().length ?? 0) < 2
                ? 'Enter a name with at least 2 characters.'
                : (formData.instructions?.trim().length ?? 0) < 10
                  ? 'Add at least 10 characters of instructions.'
                  : 'Add a greeting.'}
          </p>
        )}
        <Button
          onClick={onCreateAgent}
          disabled={!ready || isCreating || isUploading}
          className="w-full rounded-xl font-switzer"
          size="lg"
        >
          {isCreating ? 'Creating…' : 'Create Agent'}
        </Button>
      </footer>
    </aside>
  )
}
