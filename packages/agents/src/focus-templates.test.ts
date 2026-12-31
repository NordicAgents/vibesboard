import { describe, expect, it } from 'vitest'

import { AGENT_TEMPLATES, getTemplateDefaults } from './focus-templates.ts'
import { collectionFieldSchema, upsertAgentSchema } from './schema.ts'

describe('agent templates', () => {
  it('each template is enough to create an agent', () => {
    for (const template of AGENT_TEMPLATES) {
      const defaults = getTemplateDefaults(template.id)!
      const parsed = upsertAgentSchema.safeParse({
        name: template.name,
        instructions: defaults.instructions,
        greetingText: defaults.greetingText,
        mode: defaults.mode
      })
      expect(parsed.success, template.id).toBe(true)
      for (const field of defaults.collectionFields ?? []) {
        expect(collectionFieldSchema.safeParse(field).success).toBe(true)
      }
    }
  })

  it('collector templates say what to collect', () => {
    for (const template of AGENT_TEMPLATES) {
      if (template.defaults.mode !== 'collector') continue
      expect(template.defaults.collectionFields?.length).toBeGreaterThan(0)
    }
  })
})
