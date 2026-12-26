import { useState } from 'react'
import { ActivityIndicator, ScrollView, Text, View } from 'react-native'
import { useMutation, useQuery } from '@tanstack/react-query'
import { Button, Card, Feedback, Field, Heading, colors } from '../ui'
import {
  availableCode,
  invitation,
  json,
  type Agent,
  type Invite,
  type Scope
} from './model'
import { Back, confirm, styles as s } from './controls'

export function Access({
  scope: { api, tenantId },
  agent,
  back
}: {
  scope: Scope
  agent: Agent
  back: () => void
}) {
  const path = '/api/agents/' + encodeURIComponent(agent.id)
  const [password, setPassword] = useState('')
  const [hasPassword, setHasPassword] = useState(agent.hasAccessPassword)
  const [uses, setUses] = useState('1')
  const [days, setDays] = useState('7')
  const codes = useQuery({
    queryKey: ['management', tenantId, 'codes', agent.id],
    queryFn: ({ signal }) => api<Invite[]>(path + '/invite-codes', { signal }),
    gcTime: 0,
    staleTime: 0
  })
  const change = useMutation({
    gcTime: 0,
    mutationFn: async (action: 'save' | 'remove') => {
      await api(
        path + '/access-password',
        action === 'save' ? json('PUT', { password }) : { method: 'DELETE' }
      )
    },
    onSuccess: (_, action) => {
      setHasPassword(action === 'save')
      setPassword('')
    }
  })
  const invite = useMutation({
    gcTime: 0,
    mutationFn: async (id: string | null) => {
      if (id)
        await api(path + '/invite-codes/' + encodeURIComponent(id), {
          method: 'PATCH'
        })
      else
        await api(
          path + '/invite-codes',
          json('POST', invitation(uses, days, Date.now()))
        )
    },
    onSuccess: async () => {
      await codes.refetch()
    }
  })
  const active =
    codes.data?.filter(code => availableCode(code, Date.now())) ?? []
  return (
    <ScrollView
      contentContainerStyle={s.page}
      keyboardShouldPersistTaps="handled"
    >
      <Back label={agent.name} onPress={back} />
      <Heading>Guest access</Heading>
      <Text style={s.hint}>
        {agent.allowAnonymous
          ? 'Anonymous chat is on. Passwords and codes will only be required once you turn it off in Edit agent.'
          : 'Guests need the password or an invite code to use the agent link.'}
      </Text>
      <Card>
        <Text style={s.tag}>
          {hasPassword ? 'Password set' : 'No password'}
        </Text>
        <Field
          label="New access password"
          secureTextEntry
          maxLength={200}
          autoCapitalize="none"
          autoCorrect={false}
          value={password}
          onChangeText={setPassword}
        />
        <Button
          label={hasPassword ? 'Change password' : 'Save password'}
          disabled={!password.trim() || change.isPending}
          onPress={() => change.mutate('save')}
        />
        {hasPassword && (
          <Button
            label="Remove password"
            variant="secondary"
            disabled={change.isPending}
            onPress={() =>
              confirm(
                'Remove password?',
                'Guests with a valid code can still access this agent.',
                'Remove',
                () => change.mutate('remove'),
                true
              )
            }
          />
        )}
        {change.error && <Feedback message={change.error.message} />}
      </Card>
      <Card>
        <Text style={s.label}>Create an invite code</Text>
        <View style={s.row}>
          <View style={s.grow}>
            <Field
              label="Uses"
              value={uses}
              keyboardType="number-pad"
              onChangeText={setUses}
            />
          </View>
          <View style={s.grow}>
            <Field
              label="Days"
              value={days}
              keyboardType="number-pad"
              onChangeText={setDays}
            />
          </View>
        </View>
        <Button
          label="Generate code"
          busy={invite.isPending}
          onPress={() => invite.mutate(null)}
        />
        {invite.error && <Feedback message={invite.error.message} />}
      </Card>
      <Text style={s.tag}>Active codes</Text>
      {codes.isPending ? (
        <ActivityIndicator color={colors.accent} />
      ) : codes.isError ? (
        <Feedback
          message={codes.error.message}
          retry={() => void codes.refetch()}
        />
      ) : (
        !active.length && <Text style={s.hint}>No active invite codes.</Text>
      )}
      {active.map(code => (
        <Card key={code.id}>
          <Text style={s.label} selectable>
            {code.code}
          </Text>
          <Text style={s.hint}>
            Uses · {code.usedCount} of {code.maxUses ?? 'unlimited'}
          </Text>
          {code.expiresAt && (
            <Text style={s.hint}>
              Expires {new Date(code.expiresAt).toLocaleString()}
            </Text>
          )}
          <Button
            label="Revoke code"
            variant="secondary"
            disabled={invite.isPending}
            onPress={() =>
              confirm(
                'Revoke code?',
                'This prevents new guests from redeeming it.',
                'Revoke',
                () => invite.mutate(code.id),
                true
              )
            }
          />
        </Card>
      ))}
    </ScrollView>
  )
}
