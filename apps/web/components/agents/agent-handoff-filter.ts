export interface AgentOption {
  id: string
  name: string
  mode: string
}

export type HandoffAgentModeFilter = 'all' | 'provider' | 'collector'

export const PAGE_SIZE = 5
export function handoffOffset(page: number, total: number) {
  return (
    Math.min(page, Math.max(0, Math.ceil(total / PAGE_SIZE) - 1)) * PAGE_SIZE
  )
}
