import test from 'node:test'
import assert from 'node:assert/strict'
import { createApi } from '../api.ts'
import { connectChannel } from '../settings/onboarding.ts'
import {
  accountsPath,
  activeAccounts,
  listThreads,
  detailPath,
  loadMessages,
  reply,
  toggleBot
} from './model.ts'
import { json } from '../management/model.ts'

for (const kind of ['whatsapp', 'instagram'] as const) {
  test(
    kind +
      ' connection, inbox, takeover, reply and resume stay in one workspace',
    async () => {
      const root = '/api/tenants/team/' + kind + '-inbox/accounts'
      const list = root + '/acc/conversations'
      const detail = list + (kind === 'whatsapp' ? '/%2B123' : '/456')
      const conversation = {
        accountId: 'acc',
        contactPhone: '+123',
        contactIgsid: '456',
        status: 'open',
        windowExpiresAt: '2030-01-02T00:00:00Z'
      }
      const steps: [string, string, unknown, unknown][] = [
        [
          'POST',
          '/api/' + kind + '-inbox/auth/api-key?tenant_id=team',
          {
            [kind === 'whatsapp' ? 'wabaId' : 'pageId']: '100',
            accessToken: 'provider'
          },
          {}
        ],
        [
          'GET',
          root,
          null,
          [
            {
              id: 'acc',
              status: 'active',
              tenantId: 'team',
              assignedAgentId: 'bot'
            }
          ]
        ],
        ['GET', list + '?status=open', null, [conversation]],
        [
          'GET',
          detail + '/messages?limit=50',
          null,
          [{ id: 'm', direction: 'inbound', type: 'text', text: 'Hello' }]
        ],
        ['PATCH', detail, { agentPaused: true }, {}],
        ['POST', detail + '/messages', { text: 'Hi' }, {}],
        ['GET', list, null, [{ ...conversation, agentPaused: true }]],
        ['PATCH', detail, { agentPaused: false, agentHandedOff: false }, {}]
      ]
      const api = createApi(
        'https://workspace.test',
        'member',
        () => assert.fail(),
        async (url, init) => {
          const step = steps.shift()
          assert.ok(step)
          const [method, path, body, result] = step
          assert.equal(url, 'https://workspace.test' + path)
          assert.equal(init.method ?? 'GET', method)
          assert.equal(
            new Headers(init.headers).get('authorization'),
            'Bearer member'
          )
          assert.deepEqual(
            init.body ? JSON.parse(String(init.body)) : null,
            body
          )
          return Response.json(result)
        }
      )
      await connectChannel(api, 'team', kind, false, {
        account: '100',
        accessToken: 'provider'
      })
      const [source] = activeAccounts(
        'team',
        kind,
        await api(accountsPath('team', kind))
      )
      const [thread] = await listThreads(api, 'team', source, 'open')
      const path = detailPath('team', source, thread.id)
      assert.equal((await loadMessages(api, path))[0].text, 'Hello')
      await api(path, json('PATCH', toggleBot(thread)))
      const message = reply(thread, ' Hi ', Date.parse('2030-01-01T00:00:00Z'))
      await api(path + message.suffix, json('POST', message.body))
      const [paused] = await listThreads(api, 'team', source, 'handoff')
      await api(path, json('PATCH', toggleBot(paused)))
      assert.throws(() =>
        reply(thread, 'Late', Date.parse(conversation.windowExpiresAt))
      )
      assert.equal(steps.length, 0)
    }
  )
}
