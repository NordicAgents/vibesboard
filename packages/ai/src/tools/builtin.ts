import { fetchUrlContent } from '@vibesboard/ai/fetch-url-content'
import {
  type ToolFactory,
  registerBuiltinTool,
  resolveToolDescription,
  resolveToolName
} from './base.ts'

const sanitizeText = (input: string, max = 2000) =>
  input.replace(/\s+/g, ' ').trim().slice(0, max)

const truncate = (input: string, max: number) => {
  const text = sanitizeText(input, max + 1)
  return text.length > max ? `${text.slice(0, Math.max(0, max - 1))}…` : text
}

const webFetchFactory: ToolFactory = ({ tool }) => {
  const name = resolveToolName(tool, 'web_fetch')
  return {
    function: {
      name,
      description: resolveToolDescription(tool),
      parameters: {
        type: 'object',
        properties: {
          url: {
            type: 'string',
            description: 'The absolute URL (including protocol) to fetch.',
            format: 'uri'
          }
        },
        required: ['url']
      }
    },
    execute: async (args: Record<string, any>) => {
      const url = String(args?.url ?? '').trim()
      if (!url) return 'No URL provided.'
      try {
        const result = await fetchUrlContent(url)
        if (result.error) {
          return `Error fetching ${url}: ${result.error}`
        }

        const lines: string[] = [`URL: ${result.url}`]
        if (result.title) {
          lines.push(`Title: ${truncate(result.title, 200)}`)
        }
        if (result.description) {
          lines.push(`Description: ${truncate(result.description, 300)}`)
        }
        lines.push('Content:')
        lines.push(result.textContent)
        return lines.join('\n')
      } catch (error) {
        return `Error fetching ${url}: ${error}`
      }
    }
  }
}

registerBuiltinTool('builtin:web_fetch', webFetchFactory)
