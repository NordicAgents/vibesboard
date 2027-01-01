import { NEW_AGENT_NOTIFICATION_CONFIG } from '@vibesboard/agents/notification-defaults'
import { NextResponse } from 'next/server'
import { createOpenAI } from '@ai-sdk/openai'
import { streamText as aiStreamText, tool, createTextStreamResponse } from 'ai'
import { z } from 'zod'

import { uuidv7 } from 'uuidv7'

import { auth } from '@/auth'
import { getMigrateDb } from '@vibesboard/adapter-postgres/client'
import { agents as agentsTable } from '@vibesboard/adapter-postgres/schema'
import {
  BUILTIN_AGENT_TOOLS,
  createAgentSlug,
  ensureUniqueSlug
} from '@vibesboard/agents/db'
import {
  bookingConfigSchema,
  upsertAgentSchema
} from '@vibesboard/agents/schema'
import { getActiveTenant } from '@/lib/tenant-context'
import {
  OPENAI_BASE_URL,
  OPENAI_CHAT_MODEL,
  isResponsesModel
} from '@vibesboard/adapter-openai'
import { createAgentFilesAndTriggerProcessing } from '@vibesboard/agents/file-processing'
import { isLegacyUserFileKey } from '@vibesboard/adapter-s3'
import { fetchUrlContent } from '@vibesboard/ai/fetch-url-content'
import { resolveProviderSpec } from '@vibesboard/ai/tenant-llm-config'
import { buildTenantProviderModel } from '@vibesboard/ai/provider-registry'
import { shouldResolveTenantProvider } from '@vibesboard/ai/provider-routing'
import {
  createDirectBookingDraftConfig,
  resolveAgentCreatorBookingConfig
} from '@vibesboard/agents/booking-defaults'
import { extractWebsiteUrls } from '@/lib/website-url'
import { trackActivity } from '@/lib/activity'

export const runtime = 'nodejs'

const DEFAULT_AGENT_CREATOR_MODEL = 'gpt-5.4-nano'

type AgentCreatorPayload = ReturnType<typeof upsertAgentSchema.parse>

// Mirrors the Postgres insert shape used by `api/agents/route.ts` POST. The
// legacy `tenantSlug`/`agentUrl` fields are not columns (slug + tenant join
// provide them); `totalResponseCount` defaults to 0.
function buildAgentInsertValues(input: {
  agentId: string
  tenantId: string
  userId: string
  slug: string
  payload: AgentCreatorPayload
  maxResponses: number | null
  maxAgentResponses: number | null
}): typeof agentsTable.$inferInsert {
  const { payload } = input
  return {
    id: input.agentId,
    tenantId: input.tenantId,
    userId: input.userId,
    name: payload.name,
    slug: input.slug,
    instructions: payload.instructions ?? '',
    mode: payload.mode ?? 'provider',
    allowAnonymous: payload.allowAnonymous ?? false,
    greetingText: payload.greetingText ?? null,
    quickSuggestionsMode: payload.quickSuggestionsMode ?? 'smart',
    quickSuggestionsCount: payload.quickSuggestionsCount ?? 4,
    tools: (payload.tools as unknown as string[]) ?? [],
    fileKeys: payload.fileKeys ?? [],
    sourceUrls: payload.sourceUrls ?? [],
    maxResponses: input.maxResponses,
    maxAgentResponses: input.maxAgentResponses,
    totalResponseCount: 0,
    retrievalStrategy: payload.retrievalStrategy ?? 'direct',
    bookingConfig: payload.bookingConfig ?? null,
    notificationConfig: NEW_AGENT_NOTIFICATION_CONFIG
  }
}

export async function POST(req: Request) {
  const session = await auth()

  if (!session?.user) {
    return new NextResponse('Unauthorized', { status: 401 })
  }

  const json = await req.json()
  const {
    messages = [],
    previewToken,
    fileKeys = [],
    fileNames = []
  } = json ?? {}

  const tenantId = await getActiveTenant(session.user.id)
  const apiKey = previewToken ?? process.env.OPENAI_API_KEY

  const availableTools = [BUILTIN_AGENT_TOOLS['builtin:web_fetch']].map(t => ({
    id: t.id,
    name: t.name,
    description: t.description
  }))
  const directBookingDraftConfig = createDirectBookingDraftConfig()

  const systemPrompt = `You are an assistant that helps users create an AI agent through a conversational, step-by-step process.

**CRITICAL RULE - READ THIS FIRST:**
NEVER call the create_agent function unless the user EXPLICITLY requests creation with phrases like:
- "create it", "create the agent", "yes create", "go ahead and create"
- "make it", "make the agent", "build it"
- "looks good, create", "yes, let's do it", "go ahead"

Phrases that do NOT mean create (DO NOT call create_agent for these):
- "sounds good", "looks good" (without explicitly saying create)
- "maybe", "I think so", "what about..."
- Any question or request for changes
- Simply providing information

Your job is to GATHER information, SUGGEST values, and UPDATE the form preview. Only CREATE when explicitly asked.

**Your Goal:**
Make agent creation easy and delightful. Turn a clear goal into an editable first draft immediately.

**Agent capabilities to select in the draft (these are not callable functions):**
${availableTools.map(t => `- ${t.id}: ${t.name} – ${t.description}`).join('\n')}

**Conversational Flow:**

1. **Draft from the first useful input** - When the purpose is clear, propose a complete draft in this reply. Use a friendly professional tone by default. Ask one short question only when the purpose is unclear.
   - Use supplied website content and acknowledge attached files by name. When creating the agent, include all attached fileKeys.
   - File retrieval runs automatically. Do not ask users to choose search methods, providers or technical settings.
   - Only include builtin:web_fetch if the user wants to read links shared by visitors.

2. **Suggest a Complete Draft** - After gathering enough context:
   - Suggest name, instructions, and greeting
   - Include the ~~~agentupdate~~~ block to update the form preview
   - Ask: "Does this look good? Let me know if you'd like any changes, or say 'create it' when you're ready!"

3. **Wait for Explicit Confirmation** - Only call create_agent when user explicitly confirms

**Required fields to collect:**
- name (2-120 chars, friendly and clear)
- instructions (detailed guidance on behavior, tone, and purpose)
- greetingText is the exact opening message visitors see instantly, before any AI call. For collector mode (including leads, surveys and feedback), write a brief welcome and exactly ONE specific first question matching the first field in the instructions. For provider mode, greet and invite the visitor to ask a question. Respect explicitly supplied wording. Include this complete opening in both agentupdate and create_agent.
- allowAnonymous (default: true for public links. Set false for private agents and direct booking.)
- tools (suggest relevant tools based on needs, use tool IDs from the list above)
- quickSuggestionsMode (default: "smart"; options: "off" | "smart" | "always")
- quickSuggestionsCount (default: 4; options: 1–5)
- mode (default: "provider"; options: "provider" | "collector")
- maxResponses (max AI responses per session; optional, null = unlimited)
- maxAgentResponses (max total AI responses across all sessions; optional, null = unlimited)
- bookingConfig (optional; use this for resort, room, property, rental, or calendar-based booking managers)

**Booking Manager Setup:**
If the user wants an owner-facing booking manager for rooms, cabins, villas, rentals, resorts, or properties:
- Include bookingConfig in the agentupdate block and create_agent call.
- Use this exact draft config until calendars are connected:
${JSON.stringify(directBookingDraftConfig, null, 2)}
- Explain that the agent will be created with Direct booking setup started, then the owner must open the agent's Actions tab, add each room calendar as a Bookable Resource, and turn on Simple Booking.
- Do NOT invent Google Calendar IDs, connection IDs, or room resources. Leave resources empty until the owner maps real calendars.
- Instructions should say the agent manages availability, new bookings, edits, and cancellations across room calendars.

**IMPORTANT - Form Updates:**
Whenever you suggest values for the agent, include them in a special JSON block like this:

~~~agentupdate
{
  "name": "suggested name",
  "instructions": "suggested instructions",
  "greetingText": "suggested greeting",
  "tools": [],
  "quickSuggestionsMode": "smart",
  "quickSuggestionsCount": 4,
  "mode": "provider",
  "maxResponses": null,
  "maxAgentResponses": null
}
~~~

When the draft is for resort/property booking management, include "bookingConfig" in that JSON block too.

This lets the UI update the form in real-time. Include this block AFTER your explanation.

**Functions to call:**

1. **create_agent** - ONLY when user explicitly says "create it" or similar
   Parameters: { name: string, instructions: string, greetingText: string, allowAnonymous?: boolean, tools?: string[], fileKeys?: string[], mode?: "provider" | "collector", maxResponses?: number | null, maxAgentResponses?: number | null, quickSuggestionsMode?: "off" | "smart" | "always", quickSuggestionsCount?: 1 | 2 | 3 | 4 | 5, bookingConfig?: object }

Never call an agent capability (for example, web_fetch) as a function. Website
content is fetched by the server before this conversation reaches you.

**Interaction style:**
- Be conversational and encouraging
- Use sensible defaults for optional fields
- Suggest values and include the agentupdate block so the form updates
- Be brief but helpful
- ALWAYS ask "Does this look good?" and wait for explicit creation request`

  const fileInfoBlock =
    (fileKeys as string[]).length > 0
      ? `\n\n**Uploaded Files:**\nThe user has uploaded ${(fileKeys as string[]).length} file(s):\n${(
          fileNames as Array<{ fileKey: string; name: string }>
        )
          .map(f => `- ${f.name}`)
          .join(
            '\n'
          )}\n\nWhen calling create_agent, ALWAYS include the fileKeys parameter with these values: ${JSON.stringify(fileKeys)}`
      : ''

  // Detect URLs in user messages and fetch content for the latest one
  const messageList = Array.isArray(messages) ? messages : []
  // Collect all URLs from all user messages (for sourceUrls storage)
  const allDetectedUrls = [
    ...new Set(
      messageList
        .filter((m: any) => m.role === 'user')
        .flatMap((m: any) => extractWebsiteUrls(m.content ?? ''))
    )
  ].slice(0, 5)

  // Fetch content for URLs in the last user message
  const lastUserMsg = [...messageList]
    .reverse()
    .find((m: any) => m.role === 'user')

  if (lastUserMsg?.content) {
    const urls = extractWebsiteUrls(lastUserMsg.content).slice(0, 3)

    if (urls.length > 0) {
      const results = await Promise.all(
        urls.map((u: string) => fetchUrlContent(u))
      )

      const contentBlocks = results.map(r => {
        if (r.error) {
          return `[Website Content from ${r.url}]\nError: Could not fetch content — ${r.error}`
        }
        return [
          `[Website Content from ${r.url}]`,
          r.title ? `Title: ${r.title}` : null,
          r.description ? `Description: ${r.description}` : null,
          `Content:\n${r.textContent}`
        ]
          .filter(Boolean)
          .join('\n')
      })

      lastUserMsg.content += '\n\n' + contentBlocks.join('\n\n')
    }
  }

  // ai@7.x: system messages must go in `system`, not in `messages`
  const initialMessages = messageList

  // Resolve the language model: tenant BYO-LLM config → platform OpenAI key.
  // previewToken skips BYO-LLM (same behaviour as agent runtime).
  const tenantSpec = shouldResolveTenantProvider({ tenantId, previewToken })
    ? await resolveProviderSpec(
        tenantId!,
        null,
        undefined,
        'agent_creator'
      ).catch(() => null)
    : null

  let languageModel
  if (tenantSpec && tenantId) {
    languageModel = await buildTenantProviderModel(tenantId, tenantSpec)
  } else {
    if (!apiKey) {
      return NextResponse.json(
        {
          error:
            'No LLM provider configured. Add one in Settings → LLM Providers, or set OPENAI_API_KEY.'
        },
        { status: 500 }
      )
    }
    const modelFromEnv = process.env.OPENAI_AGENT_CREATOR_MODEL?.trim()
    const preferredModel = modelFromEnv?.length
      ? modelFromEnv
      : OPENAI_CHAT_MODEL
    const model = isResponsesModel(preferredModel)
      ? DEFAULT_AGENT_CREATOR_MODEL
      : preferredModel
    // `.chat()` — the bare call resolves to createResponsesModel on
    // @ai-sdk/openai@4, which 404s on gateways that only serve
    // /chat/completions. `model` is non-Responses by construction here.
    languageModel = createOpenAI({ apiKey, baseURL: OPENAI_BASE_URL }).chat(
      model
    )
  }

  const createAgentArgsSchema = z.object({
    name: z.string().min(2).max(120),
    instructions: z.string().min(10),
    greetingText: z.string().min(1),
    allowAnonymous: z.boolean().optional(),
    mode: z.enum(['provider', 'collector']).optional(),
    maxResponses: z.number().int().min(1).max(500).nullable().optional(),
    maxAgentResponses: z
      .number()
      .int()
      .min(1)
      .max(100000)
      .nullable()
      .optional(),
    quickSuggestionsMode: z.enum(['off', 'smart', 'always']).optional(),
    quickSuggestionsCount: z.number().int().min(1).max(5).optional(),
    tools: z.array(z.string()).optional(),
    fileKeys: z.array(z.string()).optional(),
    bookingConfig: bookingConfigSchema.optional()
  })

  // Set by the create_agent tool below and appended to the response stream,
  // so delivery of the success marker does not depend on the model echoing
  // a tool result back as text.
  let toolOutcome: string | null = null

  const result = await aiStreamText({
    model: languageModel,
    system: systemPrompt + fileInfoBlock,
    messages: initialMessages as any,
    temperature: 0.2,
    tools: {
      create_agent: tool({
        description:
          'Creates the agent with all collected fields when user confirms.',
        inputSchema: createAgentArgsSchema,
        async execute(args) {
          const effectiveFileKeys = (
            args.fileKeys?.length ? args.fileKeys : fileKeys
          ) as string[]
          const sanitizedToolIds = (args.tools ?? []).filter(
            (toolId): toolId is keyof typeof BUILTIN_AGENT_TOOLS =>
              toolId === 'builtin:web_fetch'
          )

          const toolsPayload = sanitizedToolIds.map(toolId => ({
            id: toolId,
            type: toolId,
            name: BUILTIN_AGENT_TOOLS[toolId].name,
            description: BUILTIN_AGENT_TOOLS[toolId].description
          }))

          const agentMode = args.mode ?? 'provider'
          const maxResponses = args.maxResponses ?? null
          const maxAgentResponses = args.maxAgentResponses ?? null
          const bookingConfig = resolveAgentCreatorBookingConfig({
            name: args.name,
            instructions: args.instructions,
            greetingText: args.greetingText,
            bookingConfig: args.bookingConfig
          })

          const agentPayload = upsertAgentSchema.parse({
            name: args.name,
            instructions: args.instructions,
            greetingText: args.greetingText,
            // Match the preview, which shows new agents as open to anyone.
            // Direct booking can read the calendar, so it stays private.
            allowAnonymous:
              args.allowAnonymous ?? bookingConfig?.mode !== 'direct',
            fileKeys: effectiveFileKeys,
            tools: toolsPayload,
            sourceUrls: allDetectedUrls,
            mode: agentMode,
            maxResponses,
            maxAgentResponses,
            quickSuggestionsMode: args.quickSuggestionsMode ?? 'smart',
            quickSuggestionsCount: args.quickSuggestionsCount ?? 4,
            ...(bookingConfig !== undefined && { bookingConfig })
          })

          const tenantId = await getActiveTenant(session.user.id)
          if (!tenantId) {
            return 'I could not create the agent because no workspace/tenant is available. Please create a tenant/workspace and try again.'
          }

          // effectiveFileKeys can come from the prompt-injectable model tool
          // call. Before an agent exists, only current-user staging uploads
          // may be attached; canonical agent keys cannot yet be legitimate.
          if (
            effectiveFileKeys.some(
              k => !isLegacyUserFileKey(k, session.user.id)
            )
          ) {
            return 'I could not create the agent because one of the referenced files is not one of your uploads.'
          }

          const slug = await ensureUniqueSlug(
            createAgentSlug(agentPayload.name),
            tenantId
          )
          const agentId = uuidv7()

          try {
            await getMigrateDb()
              .insert(agentsTable)
              .values(
                buildAgentInsertValues({
                  agentId,
                  tenantId,
                  userId: session.user.id,
                  slug,
                  payload: agentPayload,
                  maxResponses,
                  maxAgentResponses
                })
              )
          } catch (error: any) {
            console.error('Failed to create agent:', error)
            return `I couldn't create the agent automatically (${error?.message ?? 'Unknown error'}). Please click "Create Agent" in the preview panel.`
          }

          await trackActivity({
            action: 'agent.created',
            userId: session.user.id,
            tenantId,
            detail: 'builder_chat'
          })

          if (effectiveFileKeys.length > 0) {
            createAgentFilesAndTriggerProcessing({
              agentId,
              tenantId,
              userId: session.user.id,
              fileKeys: effectiveFileKeys
            }).catch(error => {
              console.error('[Agent Creator] File processing failed:', error)
            })
          }

          // Also stash it for the response stream. The value returned here is
          // a *tool result*: with a single step and toTextStreamResponse /
          // createTextStreamResponse (text parts only) it never becomes
          // assistant text, so the client — which parses ~~~agentcreated~~~ out
          // of the message in onFinish — was told nothing while the agent was
          // created. See the append below.
          toolOutcome = `Done — your agent is created.\n\n~~~agentupdate\n${JSON.stringify(
            {
              name: agentPayload.name,
              instructions: agentPayload.instructions,
              greetingText: agentPayload.greetingText ?? '',
              tools: sanitizedToolIds,
              allowAnonymous: agentPayload.allowAnonymous,
              fileKeys: agentPayload.fileKeys,
              mode: agentPayload.mode,
              maxResponses,
              maxAgentResponses,
              quickSuggestionsMode: agentPayload.quickSuggestionsMode,
              quickSuggestionsCount: agentPayload.quickSuggestionsCount,
              ...(agentPayload.bookingConfig !== undefined && {
                bookingConfig: agentPayload.bookingConfig
              })
            },
            null,
            2
          )}\n~~~\n\n~~~agentcreated\n${JSON.stringify({ id: agentId })}\n~~~`

          return `Done — your agent is created.\n\n~~~agentupdate\n${JSON.stringify(
            {
              name: agentPayload.name,
              instructions: agentPayload.instructions,
              greetingText: agentPayload.greetingText ?? '',
              tools: sanitizedToolIds,
              allowAnonymous: agentPayload.allowAnonymous,
              fileKeys: agentPayload.fileKeys,
              mode: agentPayload.mode,
              maxResponses,
              maxAgentResponses,
              quickSuggestionsMode: agentPayload.quickSuggestionsMode,
              quickSuggestionsCount: agentPayload.quickSuggestionsCount,
              ...(agentPayload.bookingConfig !== undefined && {
                bookingConfig: agentPayload.bookingConfig
              })
            },
            null,
            2
          )}\n~~~\n\n~~~agentcreated\n${JSON.stringify({ id: agentId })}\n~~~`
        }
      })
    }
  })

  // Append the tool outcome after the model's own text. Re-wrapped through the
  // AsyncIterable side (not pipeThrough, which locks the ReadableStream the SDK
  // subscribes to internally).
  const withToolOutcome = (
    source: AsyncIterable<string>
  ): ReadableStream<string> => {
    const iterator = source[Symbol.asyncIterator]()
    let flushed = false
    return new ReadableStream<string>({
      async pull(controller) {
        const { value, done } = await iterator.next()
        if (!done) {
          controller.enqueue(value)
          return
        }
        if (!flushed && toolOutcome) {
          flushed = true
          controller.enqueue(toolOutcome)
          return
        }
        controller.close()
      },
      cancel() {
        iterator.return?.()
      }
    })
  }

  return createTextStreamResponse({
    stream: withToolOutcome(result.textStream)
  })
}
