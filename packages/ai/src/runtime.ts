import { createGoogleGenerativeAI } from '@ai-sdk/google'
import { createOpenAI } from '@ai-sdk/openai'
import { streamText as aiStreamText, stepCountIs, jsonSchema, tool, type ToolSet } from 'ai'
import { type Message } from '@vibesboard/contracts'

import { buildAgentSystemPrompt } from './prompts.ts'
import { buildAgentContext } from './context-builder.ts'
import { type VibeAgent } from '@vibesboard/contracts'
import { type ToolExecutionContext, type ToolKit } from './tools/index.ts'
import {
  OPENAI_CHAT_MODEL,
  OPENAI_BASE_URL,
  completeText,
  isResponsesModel,
  streamText,
  type ResponsesApiTool
} from '@vibesboard/adapter-openai'
import { resolveProviderSpec, resolveTenantNetworkOpts } from './tenant-llm-config.ts'
import { buildProviderModel, type ProviderNetworkOpts } from './provider-registry.ts'
import { shouldResolveTenantProvider } from './provider-routing.ts'

interface RunAgentStreamArgs {
  agent: VibeAgent
  messages: Message[]
  context?: string | null
  previewToken?: string | null
  temperature?: number
  onCompletion?: (
    completion: string,
    usage?: { promptTokens: number; completionTokens: number }
  ) => Promise<void> | void
  toolContext?: ToolExecutionContext
  handoffTargetNames?: Record<string, string>
  remainingResponses?: number | null
  /** The reader is a visitor on the public page or website widget. */
  webVisitor?: boolean
}

/**
 * Run an agent and stream its reply. Rejects when the model fails before
 * saying anything, so callers can answer with a real error instead of an
 * empty success.
 */
export async function runAgentStream(
  args: RunAgentStreamArgs
): Promise<ReadableStream<Uint8Array>> {
  return requireFirstChunk(await startAgentStream(args))
}

/** Wait for the first bytes, and treat a stream that ends without any as a failure. */
export async function requireFirstChunk(
  stream: ReadableStream<Uint8Array>
): Promise<ReadableStream<Uint8Array>> {
  const reader = stream.getReader()
  let first = await reader.read()
  while (!first.done && first.value.length === 0) first = await reader.read()
  if (first.done) throw new Error('The model returned an empty reply.')
  const firstChunk = first.value

  let started = false
  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      if (!started) {
        started = true
        controller.enqueue(firstChunk)
        return
      }
      try {
        const { value, done } = await reader.read()
        if (done) controller.close()
        else controller.enqueue(value)
      } catch (error) {
        controller.error(error)
      }
    },
    cancel(reason) {
      return reader.cancel(reason)
    }
  })
}

async function startAgentStream({
  agent,
  messages,
  context,
  previewToken,
  temperature = 0.1,
  onCompletion,
  toolContext,
  handoffTargetNames,
  remainingResponses,
  webVisitor
}: RunAgentStreamArgs) {
  // Check for tenant-scoped LLM config (agent-specific → tenant default → global).
  // previewToken bypasses tenant config so the agent preview always uses the platform key.
  let tenantSpec = null
  let networkOpts: ProviderNetworkOpts = {}

  if (
    shouldResolveTenantProvider({
      tenantId: agent.tenantId,
      previewToken,
    })
  ) {
    const [spec, netOpts] = await Promise.all([
      resolveProviderSpec(agent.tenantId, agent.llmConfigId, undefined, 'chat').catch((err) => {
        console.error('[runtime] Failed to resolve tenant LLM config — falling back to platform model:', err)
        return null
      }),
      resolveTenantNetworkOpts(agent.tenantId).catch(() => ({ allowPrivateHosts: false, hostAllowlist: [] as string[] })),
    ])
    tenantSpec = spec
    networkOpts = netOpts
  }

  if (tenantSpec) {
    return runAgentStreamWithSpec({
      agent,
      messages,
      context,
      temperature,
      onCompletion,
      toolContext,
      handoffTargetNames,
      remainingResponses,
      webVisitor,
      spec: tenantSpec,
      networkOpts,
    })
  }

  const model = OPENAI_CHAT_MODEL
  const isResponses = isResponsesModel(model)

  // Build context by pre-loading file content and source URLs.
  // NOTE: dispose() must be called after the stream completes — not before — so
  // that retriever-owned sandboxes (e.g. BashRetriever) remain live during tool execution.
  const question = [...messages].reverse().find(m => m.role === 'user')?.content
  const agentContext = await buildAgentContext(agent, toolContext, typeof question === 'string' ? question : '')
  const effectiveContext = agentContext.contextText || context || null
  const toolkit = agentContext.toolkit

  if (isResponses && toolkit.functions.length) {
    return runResponsesAgentWithTools({
      agent,
      messages,
      context: effectiveContext,
      toolkit,
      model,
      previewToken,
      onCompletion: async (completion, usage) => {
        await agentContext.dispose()
        if (onCompletion) await onCompletion(completion, usage)
      },
      toolContext,
      hasFileOverflow: agentContext.hasFileOverflow,
      handoffTargetNames,
      remainingResponses,
      webVisitor
    })
  }

  const systemPrompt = buildAgentSystemPrompt(agent, effectiveContext, {
    visitor: Boolean(toolContext?.visitor),
    hasFileOverflow: agentContext.hasFileOverflow,
    handoffTargetNames,
    remainingResponses,
    webVisitor
  })

  if (isResponses) {
    const conversation = formatConversation(messages)
    const prompt = `${systemPrompt}\n\n${
      conversation ? `Conversation so far:\n${conversation}` : ''
    }`

    const apiKey = previewToken ?? process.env.OPENAI_API_KEY ?? null
    const stream = await streamText({
      prompt,
      model,
      apiKey,
      async onDone(completion, usage) {
        await agentContext.dispose()
        if (onCompletion) {
          const mapped = usage
            ? {
                promptTokens: usage.inputTokens,
                completionTokens: usage.outputTokens
              }
            : undefined
          await onCompletion(completion, mapped)
        }
      }
    })

    return stream
  }

  // TODO: handoffTargetNames is not passed here — agents on the legacy Chat
  // Completions path will not have handoff instructions injected into their
  // system prompt. Low impact since OPENAI_CHAT_MODEL is a Responses API model
  // in all current deployments. Fix by passing handoffTargetNames when removing
  // or consolidating this legacy path.
  const systemPromptLegacy = buildAgentSystemPrompt(agent, effectiveContext, {
    webVisitor,
    visitor: Boolean(toolContext?.visitor),
    hasFileOverflow: agentContext.hasFileOverflow,
    remainingResponses
  })
  // ai@7.x: system messages must go in `system`, not in `messages`.
  // Normalize rather than cast: anything that is not an assistant turn becomes
  // a user turn, so a stray `system`/`tool` role can never reach the provider
  // with system authority even if it slipped past request validation.
  const payload = messages.map(message => ({
    role: message.role === 'assistant' ? ('assistant' as const) : ('user' as const),
    content: typeof message.content === 'string' ? message.content : ''
  }))

  const apiKey = previewToken ?? process.env.OPENAI_API_KEY ?? ''
  const openaiClient = createOpenAI({ apiKey, baseURL: OPENAI_BASE_URL })

  let disposed = false
  const safeDispose = async () => {
    if (disposed) return
    disposed = true
    await agentContext.dispose()
  }

  // The response is piped from result.textStream below. When that stream is
  // drained through its AsyncIterable side, onFinish's `text` comes back EMPTY
  // — the client receives the full reply while the persisted assistant message
  // is "". Accumulate what we actually hand to the client and prefer that, so
  // persistence can never disagree with what the user saw.
  let streamed = ''

  // `.chat()` — NOT `openaiClient(model)`. On @ai-sdk/openai@4 the bare call
  // resolves to createResponsesModel, so this branch hit /responses even though
  // it is by definition the "not a Responses model" branch (isResponsesModel is
  // false here). That 404s on OpenAI-compatible gateways such as Gemini's
  // (generativelanguage.googleapis.com/v1beta/openai), which serve
  // /chat/completions but not /responses.
  const tools: ToolSet = Object.fromEntries(toolkit.functions.flatMap(fn => {
    const execute = toolkit.executors[fn.name]
    if (!execute) return []
    return [[fn.name, tool({
      description: fn.description ?? fn.name,
      inputSchema: jsonSchema<Record<string, unknown>>(fn.parameters),
      execute: async args => {
        const error = validateToolArgs(fn.name, args, fn.parameters)
        if (error) return { error }
        return { result: await execute(args, { fileContext: toolContext?.fileContext ?? effectiveContext }) }
      }
    })]]
  }))
  // Google's compatibility endpoint drops tool call indexes. The native
  // adapter preserves Gemini's thought signatures across tool results.
  const nativeGoogle = Object.keys(tools).length > 0 &&
    OPENAI_BASE_URL === 'https://generativelanguage.googleapis.com/v1beta/openai'
  // Gemini may imitate an earlier confirmation from chat history without
  // invoking the calendar. Require an initial decision, with an explicit
  // non-mutating path for ordinary questions and incomplete requests.
  const routeAppointments = nativeGoogle && !!tools.book_appointment
  if (routeAppointments) {
    tools.no_action_needed = tool({
      description: 'For conversation, missing details or missing consent only. No calendar action is performed.',
      inputSchema: jsonSchema({ type: 'object', properties: {} }),
      execute: async () => ({ result: 'No action taken. Answer or ask for missing details. Never claim a change.' })
    })
  }
  const result = await aiStreamText({
    model: nativeGoogle ? createGoogleGenerativeAI({ apiKey })(model) : openaiClient.chat(model),
    ...(Object.keys(tools).length ? { tools, stopWhen: stepCountIs(5) } : {}),
    ...(routeAppointments ? {
      prepareStep: ({ stepNumber }: { stepNumber: number }) =>
        stepNumber === 0 ? { toolChoice: 'required' as const } : {}
    } : {}),
    system: systemPromptLegacy,
    messages: payload,
    temperature,
    async onFinish({ text, usage }) {
      await safeDispose()
      if (onCompletion) {
        const mapped = usage
          ? {
              promptTokens: usage.inputTokens ?? 0,
              completionTokens: usage.outputTokens ?? 0
            }
          : undefined
        const reply = text && text.length > 0 ? text : streamed
        if (reply.trim()) await onCompletion(reply, mapped)
      }
    }
  })

  return textStreamToReadable(
    textOrThrow(result.fullStream, safeDispose),
    () => safeDispose().catch(() => {}),
    chunk => {
      streamed += chunk
    }
  )
}

/**
 * The text of a model stream, failing when the model does. The SDK's own
 * `textStream` leaves errors out, so an expired key looked like a reply that
 * happened to be empty.
 */
export async function* textOrThrow(
  parts: AsyncIterable<{ type: string; text?: string; error?: unknown }>,
  onError?: () => Promise<void> | void
): AsyncGenerator<string> {
  for await (const part of parts) {
    if (part.type === 'text-delta' && part.text) yield part.text
    if (part.type === 'error') {
      await onError?.()
      throw part.error instanceof Error
        ? part.error
        : new Error('The model provider returned an error.')
    }
  }
}

/**
 * Convert an AsyncIterable<string> text stream → ReadableStream<Uint8Array>.
 *
 * In ai@7.x, result.textStream is AsyncIterableStream<string> = AsyncIterable<string>
 * & ReadableStream<string>. The SDK does NOT lock the AsyncIterable interface even
 * though it internally uses getReader() on the ReadableStream side for onFinish/onChunk.
 * Using [Symbol.asyncIterator]() works correctly — confirmed with direct tests.
 */
function textStreamToReadable(
  textStream: AsyncIterable<string>,
  onCancel?: () => void,
  onChunk?: (chunk: string) => void,
): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder()
  const iterator = textStream[Symbol.asyncIterator]()
  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      try {
        const { value, done } = await iterator.next()
        if (done) { controller.close(); return }
        onChunk?.(value)
        controller.enqueue(encoder.encode(value))
      } catch (err) {
        controller.error(err)
      }
    },
    cancel() {
      iterator.return?.()
      onCancel?.()
    },
  })
}

function formatConversation(messages: Message[]): string {
  return messages
    .map(
      message =>
        `${message.role === 'assistant' ? 'Assistant' : 'User'}: ${
          typeof message.content === 'string' ? message.content : ''
        }`
    )
    .join('\n\n')
}

interface ResponsesAgentWithToolsArgs {
  agent: VibeAgent
  messages: Message[]
  context?: string | null
  toolkit: ToolKit
  model: string
  previewToken?: string | null
  onCompletion?: (
    completion: string,
    usage?: { promptTokens: number; completionTokens: number }
  ) => Promise<void> | void
  toolContext?: ToolExecutionContext
  hasFileOverflow?: boolean
  handoffTargetNames?: Record<string, string>
  remainingResponses?: number | null
  webVisitor?: boolean
}

/**
 * Validate tool arguments against the tool's JSON schema parameters.
 * Checks that the args object is present, all required fields exist, and
 * present fields match their declared primitive type.
 * Returns an error string if invalid, null if valid.
 */
function validateToolArgs(
  toolName: string,
  args: Record<string, unknown>,
  schema:
    | { required?: string[]; properties?: Record<string, unknown> }
    | undefined
): string | null {
  if (!args || typeof args !== 'object' || Array.isArray(args)) {
    return `Tool "${toolName}" received invalid arguments (expected a JSON object).`
  }

  const properties = (schema?.properties ?? {}) as Record<
    string,
    { type?: string }
  >
  const required = schema?.required ?? []

  for (const field of required) {
    if (!(field in args)) {
      return `Tool "${toolName}" missing required argument: "${field}".`
    }
  }

  // Validate types for present fields with a declared primitive type.
  // Catches model hallucinations like duration_minutes: "thirty" when number is expected.
  const primitiveTypes: Record<string, string> = {
    string: 'string',
    number: 'number',
    boolean: 'boolean'
  }
  for (const [field, def] of Object.entries(properties)) {
    if (!(field in args)) continue
    const expectedType = def.type
    if (!expectedType || !(expectedType in primitiveTypes)) continue
    const actualType = typeof args[field]
    if (actualType !== primitiveTypes[expectedType]) {
      return `Tool "${toolName}" argument "${field}" must be a ${expectedType}, got ${actualType}.`
    }
  }

  return null
}

/**
 * Use native OpenAI Responses API tool calling.
 * 1. Call completeText() with tools — the API decides whether to call a tool.
 * 2. If a tool was called, execute it and build a follow-up prompt.
 * 3. Stream the final answer via streamText().
 */
/**
 * Run an agent stream using a tenant-supplied ProviderModelSpec (BYO-LLM path).
 * Uses the Vercel AI SDK chat-completions path so all providers share one interface.
 */
async function runAgentStreamWithSpec({
  agent,
  messages,
  context,
  temperature = 0.1,
  onCompletion,
  toolContext,
  handoffTargetNames,
  remainingResponses,
  webVisitor,
  spec,
  networkOpts = {},
}: Omit<RunAgentStreamArgs, 'previewToken'> & { spec: import('@vibesboard/contracts').ProviderModelSpec; networkOpts?: ProviderNetworkOpts }) {
  const question = [...messages].reverse().find(m => m.role === 'user')?.content
  const agentContext = await buildAgentContext(agent, toolContext, typeof question === 'string' ? question : '')
  const effectiveContext = agentContext.contextText || context || null
  const isGoogle = spec.kind === 'google'

  const systemPrompt = buildAgentSystemPrompt(agent, effectiveContext, {
    visitor: Boolean(toolContext?.visitor),
    hasFileOverflow: agentContext.hasFileOverflow,
    handoffTargetNames,
    remainingResponses,
    webVisitor,
  })

  // ai@7.x: system messages must go in `system`, not in `messages`.
  // Normalize rather than cast so a client-supplied system/tool role cannot
  // reach the provider with system authority on this BYO-LLM path.
  const payload = messages.map(m => ({
    role: m.role === 'assistant' ? ('assistant' as const) : ('user' as const),
    content: typeof m.content === 'string' ? m.content : '',
  }))

  // Chats open with the agent's greeting, but some providers insist that the
  // person speaks first.
  if (payload[0]?.role === 'assistant') {
    payload.unshift({ role: 'user', content: 'Hello' })
  }

  // For non-Google providers: pass toolkit as Vercel AI SDK tools so models
  // that support tool calling can use configured actions.
  const { tool: aiTool } = await import('ai')
  const { z } = await import('zod')

  const sdkTools: Record<string, any> = {}
  if (!isGoogle) {
    for (const fn of agentContext.toolkit.functions) {
      const executor = agentContext.toolkit.executors[fn.name]
      if (!executor) continue
      sdkTools[fn.name] = aiTool({
        description: fn.description ?? fn.name,
        // The tool's own schema, so the model knows which arguments to send.
        inputSchema: jsonSchema<Record<string, unknown>>(
          fn.parameters && Object.keys(fn.parameters).length
            ? (fn.parameters as Parameters<typeof jsonSchema>[0])
            : { type: 'object', properties: {} }
        ),
        execute: async (args) => {
          try {
            const result = await executor(args as Record<string, any>, { fileContext: toolContext?.fileContext ?? effectiveContext })
            return typeof result === 'string' ? { result } : result
          } catch (err: any) {
            return { error: err?.message ?? String(err) }
          }
        },
      })
    }
  }

  let disposed = false
  const safeDispose = async () => {
    if (disposed) return
    disposed = true
    await agentContext.dispose()
  }

  // Google provider: @ai-sdk/google@0.0.55 drops text when thinking models
  // (gemini-3.5-flash, gemini-2.5-*) emit thought tokens before text content.
  // Bypass the SDK and call the Gemini REST API directly so we control parsing.
  if (isGoogle) {
    const apiKey = (spec as Extract<import('@vibesboard/contracts').ProviderModelSpec, { kind: 'google' }>).apiKey
    const modelId = spec.modelId
    const geminiMessages = payload
      .map(m => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: m.content }] }))

    const body: Record<string, unknown> = {
      contents: geminiMessages,
      generationConfig: { temperature },
    }
    // systemPrompt is already extracted from the payload in ai@7.x (no system role in messages)
    if (systemPrompt) body.system_instruction = { parts: [{ text: systemPrompt }] }

    // Use streamGenerateContent so thinking models can think AND produce text.
    // generateContent sometimes produces 0 text when thinking is forced off
    // and the prompt is large (3k+ tokens).
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${modelId}:streamGenerateContent?alt=sse&key=${apiKey}`,
      { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }
    )

    if (!res.ok) {
      const err = await res.text()
      throw new Error(`Gemini API error (${res.status}): ${err}`)
    }

    // Accumulate full text from SSE stream (collect all chunks, then return as one)
    // Gemini thinking models (3.5-flash, 2.5-*) use a two-turn protocol:
    // Turn 1: model generates thought + thoughtSignature (no visible text)
    // Turn 2: echo thoughtSignature back → model generates the actual text response
    const sseReader = res.body!.getReader()
    const sseDecoder = new TextDecoder()

    // Collect turn 1: gather all parts including thoughtSignature
    let turn1Buf = ''
    const turn1Parts: any[] = []
    let promptTokens = 0
    let completionTokens = 0
    while (true) {
      const { done, value } = await sseReader.read()
      if (done) break
      turn1Buf += sseDecoder.decode(value, { stream: true })
      const lines = turn1Buf.split('\n')
      turn1Buf = lines.pop() ?? ''
      for (const line of lines) {
        if (!line.startsWith('data: ')) continue
        const json = line.slice(6).trim()
        if (!json) continue
        try {
          const chunk = JSON.parse(json)
          const parts = chunk.candidates?.[0]?.content?.parts ?? []
          turn1Parts.push(...parts)
          if (chunk.usageMetadata) {
            promptTokens = chunk.usageMetadata.promptTokenCount ?? 0
            completionTokens = chunk.usageMetadata.candidatesTokenCount ?? 0
          }
        } catch {}
      }
    }

    // Check if turn 1 had any real text
    const turn1Text = turn1Parts.filter((p: any) => p.text && !p.thought).map((p: any) => p.text).join('')
    const hasThoughtSig = turn1Parts.some((p: any) => (p as any).thoughtSignature)

    const textIterable = (async function* () {
      let fullText = ''

      if (turn1Text) {
        // Turn 1 already has text — no need for turn 2
        fullText = turn1Text
        yield turn1Text
      } else if (hasThoughtSig) {
        // Turn 2: echo the thought signature back so model produces actual text
        const turn2Body = {
          contents: [
            ...geminiMessages,
            { role: 'model', parts: turn1Parts },                          // model's thinking turn
            { role: 'user', parts: [{ text: '(continue your response)' }] } // nudge for text
          ],
          generationConfig: { temperature },
        }
        if (systemPrompt) (turn2Body as any).system_instruction = { parts: [{ text: systemPrompt }] }

        const res2 = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${modelId}:streamGenerateContent?alt=sse&key=${apiKey}`,
          { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(turn2Body) }
        )

        if (res2.ok) {
          const reader2 = res2.body!.getReader()
          const dec2 = new TextDecoder()
          let buf2 = ''
          while (true) {
            const { done, value } = await reader2.read()
            if (done) break
            buf2 += dec2.decode(value, { stream: true })
            const lines = buf2.split('\n')
            buf2 = lines.pop() ?? ''
            for (const line of lines) {
              if (!line.startsWith('data: ')) continue
              const json = line.slice(6).trim()
              if (!json) continue
              try {
                const chunk = JSON.parse(json)
                for (const p of (chunk.candidates?.[0]?.content?.parts ?? [])) {
                  if (p.text && !(p as any).thought) { fullText += p.text; yield p.text as string }
                }
              } catch {}
            }
          }
        }
      }

      if (!fullText) {
        // The owner needs to know, but a customer should not be told to change
        // the workspace's settings.
        await safeDispose()
        throw new Error('The Gemini model returned no text. Try another model.')
      }
      await safeDispose()
      if (onCompletion) await onCompletion(fullText, { promptTokens, completionTokens })
    })()
    return textStreamToReadable(textIterable, () => safeDispose().catch(() => {}))
  }

  let streamed = ''
  const result = await aiStreamText({
    model: buildProviderModel(spec, {}, networkOpts),
    system: systemPrompt,
    messages: payload,
    temperature,
    tools: Object.keys(sdkTools).length > 0 ? sdkTools : undefined,
    stopWhen: Object.keys(sdkTools).length > 0 ? stepCountIs(5) : undefined,
    async onFinish({ text, usage }) {
      await safeDispose()
      // `text` is only the last step; a reply that used a tool has more.
      const reply = streamed.trim() ? streamed : text
      if (onCompletion && reply.trim()) {
        await onCompletion(reply, usage ? { promptTokens: usage.inputTokens ?? 0, completionTokens: usage.outputTokens ?? 0 } : undefined)
      }
    },
  })

  return textStreamToReadable(
    textOrThrow(result.fullStream, safeDispose),
    () => safeDispose().catch(() => {}),
    chunk => {
      streamed += chunk
    }
  )
}

const runResponsesAgentWithTools = async ({
  agent,
  messages,
  context,
  toolkit,
  model,
  previewToken,
  onCompletion,
  toolContext,
  hasFileOverflow,
  handoffTargetNames,
  remainingResponses,
  webVisitor
}: ResponsesAgentWithToolsArgs) => {
  const apiKey = previewToken ?? process.env.OPENAI_API_KEY ?? null
  const systemPrompt = buildAgentSystemPrompt(agent, context, {
    visitor: Boolean(toolContext?.visitor),
    hasFileOverflow,
    handoffTargetNames,
    remainingResponses,
    webVisitor
  })
  const conversation = formatConversation(messages)

  // Convert toolkit functions to Responses API tool format
  const tools: ResponsesApiTool[] = toolkit.functions.map(fn => ({
    type: 'function' as const,
    name: fn.name,
    description: fn.description ?? 'No description.',
    parameters:
      fn.parameters && Object.keys(fn.parameters).length
        ? fn.parameters
        : { type: 'object', properties: {} }
  }))

  const prompt =
    `${systemPrompt}\n\n` +
    `Conversation so far:\n` +
    (conversation || '(no prior messages).')

  // Step 1: Call with native tools — model decides whether to use a tool
  const decision = await completeText({
    prompt,
    model,
    apiKey,
    tools
  })

  // Track cumulative token usage across decision + final stream
  let totalPromptTokens = decision.usage?.inputTokens ?? 0
  let totalCompletionTokens = decision.usage?.outputTokens ?? 0

  // Step 2: If model chose a tool, execute it
  let toolResult: string | null = null
  let chosenTool: string | null = null
  let toolArgs: Record<string, any> = {}

  if (decision.toolCalls.length > 0) {
    const call = decision.toolCalls[0]
    chosenTool = call.name
    toolArgs = call.arguments ?? {}
    const executor = toolkit.executors[chosenTool]

    if (executor) {
      // Validate args against the tool's JSON schema before execution.
      // Guards against hallucinated or malformed args from the model.
      const toolSchema = tools.find(t => t.name === chosenTool)
      const validationError = validateToolArgs(
        chosenTool,
        toolArgs,
        toolSchema?.parameters
      )
      if (validationError) {
        toolResult = validationError
      } else {
        try {
          toolResult = await executor(toolArgs, {
            fileContext: toolContext?.fileContext ?? context
          })
        } catch (error) {
          toolResult = `Tool ${chosenTool} failed: ${error}`
        }
      }
    }
  }

  // Step 3: Build final prompt and stream the answer
  const finalPromptParts: string[] = [
    systemPrompt,
    '',
    'Conversation so far:',
    conversation || '(no prior messages).'
  ]

  if (chosenTool && toolResult !== null) {
    finalPromptParts.push(
      '',
      `Tool used: ${chosenTool}`,
      `Tool arguments (JSON): ${JSON.stringify(toolArgs)}`,
      'Tool result:',
      toolResult,
      '',
      'Now answer the user based on the tool result. Do not mention internal tool details.'
    )
  } else {
    finalPromptParts.push(
      '',
      'Answer the user directly based on the conversation.'
    )
  }

  const finalPrompt = finalPromptParts.join('\n')

  const stream = await streamText({
    prompt: finalPrompt,
    model,
    apiKey,
    async onDone(completion, usage) {
      totalPromptTokens += usage?.inputTokens ?? 0
      totalCompletionTokens += usage?.outputTokens ?? 0
      if (onCompletion) {
        await onCompletion(completion, {
          promptTokens: totalPromptTokens,
          completionTokens: totalCompletionTokens
        })
      }
    }
  })

  return stream
}
