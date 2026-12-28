import { beforeEach, expect, it, vi } from 'vitest'

const appendRow = vi.fn(async () => ({}))
vi.mock('@vibesboard/data/providers', () => ({
  createDataProvider: () => ({ appendRow })
}))
vi.mock('@vibesboard/data/connections', () => ({
  getDataConnection: async () => ({
    id: 'c',
    status: 'active',
    provider: 'custom_webhook'
  }),
  getValidDataAccessToken: async () => 'token'
}))
vi.mock('@vibesboard/data/action-logs', () => ({ recordDataActionLog: vi.fn() }))

const { buildDataTools } = await import('./tools.ts')

async function submitTool() {
  const tools = await buildDataTools({
    agent: {
      id: 'a',
      tenantId: 't',
      collectionFields: [
        { id: 'f1', label: 'Name', required: true },
        { id: 'f2', label: 'Phone', required: true },
        { id: 'f3', label: 'Notes', required: false }
      ]
    },
    action: {
      connectionId: 'c',
      config: {
        fieldMappings: [{ collectionFieldId: 'f2', targetColumn: 'Tel' }]
      }
    }
  } as never)
  return tools.find(t => t.function.name === 'submit_data')!
}

beforeEach(() => {
  appendRow.mockClear()
})

it('does not send a row while a required answer is missing', async () => {
  const tool = await submitTool()
  const reply = await tool.execute({ data: { name: 'Anna', Tel: ' ' } }, {} as never)
  expect(reply).toContain('Ask the user for: Phone')
  expect(appendRow).not.toHaveBeenCalled()
})

it('sends a complete row once, even if asked twice', async () => {
  const tool = await submitTool()
  const data = { name: 'Anna', Tel: '070' }
  expect(await tool.execute({ data }, {} as never)).toContain('submitted successfully')
  expect(await tool.execute({ data }, {} as never)).toContain('Already submitted')
  expect(appendRow).toHaveBeenCalledTimes(1)
})
