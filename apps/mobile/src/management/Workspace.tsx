import { useState } from 'react'
import { ActivityIndicator, Text, View } from 'react-native'
import { useMutation, useQuery } from '@tanstack/react-query'
import { Button, Card, Field, Feedback, colors } from '../ui'
import { isAdmin, json, type Scope } from './model'
import { Back, Chip, confirm, NavRow, styles as s, Toggle } from './controls'

type Feature = {
  id: string
  name: string
  description: string
  isEnabled: boolean
  isDisabledByParent: boolean
}
type Member = {
  user_id: string
  role: string
  email: string | null
  name: string | null
}
type Rollup = {
  totalMessages: number
  totalInputTokens: number
  totalOutputTokens: number
  bySource: Record<string, number>
}
type Section = 'usage' | 'team' | 'features'

function tenant(scope: Scope) {
  return '/api/tenants/' + encodeURIComponent(scope.tenantId)
}
function display(key: string) {
  return key
    .toLowerCase()
    .split('_')
    .map(part => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ')
}
function badge(role: string) {
  return role === 'TENANT_ADMIN' ? 'Admin' : display(role)
}

export function WorkspaceScreen(props: Scope) {
  const [section, setSection] = useState<Section>()
  const admin = isAdmin(props.role)
  const features = useQuery({
    enabled: admin && !!section && section !== 'usage',
    queryKey: ['management', props.tenantId, 'features'],
    queryFn: ({ signal }) =>
      props.api<{ features: Feature[] }>(tenant(props) + '/features', {
        signal
      })
  })
  const teamEnabled =
    admin &&
    !props.isPersonal &&
    (props.role === 'SUPER_ADMIN' ||
      features.data?.features.some(
        f => f.name === 'TEAM_COLLABORATION' && f.isEnabled
      ) === true)
  if (!section)
    return (
      <Card>
        <Text style={s.tag}>Workspace</Text>
        <NavRow
          title="Usage"
          icon="bar-chart-outline"
          hint="Monthly messages and tokens"
          onPress={() => setSection('usage')}
        />
        {!props.isPersonal && (
          <NavRow
            title="Team"
            icon="people-outline"
            hint="Members and roles"
            onPress={() => setSection('team')}
          />
        )}
        {admin && (
          <NavRow
            title="Features"
            icon="options-outline"
            hint="Workspace capabilities"
            onPress={() => setSection('features')}
          />
        )}
      </Card>
    )
  return (
    <View style={s.stack}>
      <Back label="Workspace" onPress={() => setSection(undefined)} />
      {section === 'usage' ? (
        <Usage {...props} />
      ) : (
        <>
          {features.error && (
            <Feedback
              message={features.error.message}
              retry={() => void features.refetch()}
            />
          )}
          {section === 'team' ? (
            <Team {...props} manage={teamEnabled} />
          ) : features.data ? (
            <Features
              scope={props}
              features={features.data.features}
              refresh={() => void features.refetch()}
            />
          ) : (
            features.isPending && <ActivityIndicator color={colors.accent} />
          )}
        </>
      )}
    </View>
  )
}

function Usage(scope: Scope) {
  const query = useQuery({
    queryKey: ['management', scope.tenantId, 'usage'],
    queryFn: ({ signal }) =>
      scope.api<{ billingCycleId: string; rollup: Rollup }>(
        tenant(scope) + '/usage',
        { signal }
      )
  })
  if (query.isPending) return <ActivityIndicator color={colors.accent} />
  if (query.isError)
    return (
      <Feedback
        message={query.error.message}
        retry={() => void query.refetch()}
      />
    )
  const { billingCycleId, rollup } = query.data
  return (
    <Card>
      <Text style={s.tag}>Usage · {billingCycleId}</Text>
      <Text style={s.stat}>
        {rollup.totalMessages.toLocaleString()} messages
      </Text>
      <View style={s.row}>
        <View style={s.grow}>
          <Text style={s.label}>
            {rollup.totalInputTokens.toLocaleString()}
          </Text>
          <Text style={s.hint}>Input tokens</Text>
        </View>
        <View style={s.grow}>
          <Text style={s.label}>
            {rollup.totalOutputTokens.toLocaleString()}
          </Text>
          <Text style={s.hint}>Output tokens</Text>
        </View>
      </View>
      {Object.entries(rollup.bySource)
        .sort((a, b) => b[1] - a[1])
        .map(([name, count]) => (
          <View key={name} style={s.row}>
            <Text style={[s.text, s.grow]}>{display(name)}</Text>
            <Text style={s.label}>{count.toLocaleString()}</Text>
          </View>
        ))}
      <Button
        label="Refresh usage"
        variant="secondary"
        busy={query.isRefetching}
        onPress={() => void query.refetch()}
      />
    </Card>
  )
}

function Features({
  scope,
  features,
  refresh
}: {
  scope: Scope
  features: Feature[]
  refresh: () => void
}) {
  const update = useMutation({
    mutationFn: (feature: Feature) =>
      scope.api(
        tenant(scope) + '/features',
        json('PUT', {
          feature_flag_id: feature.id,
          is_enabled: !feature.isEnabled
        })
      ),
    onSuccess: refresh
  })
  const lock = scope.isPersonal && scope.role !== 'SUPER_ADMIN'
  return (
    <Card>
      <Text style={s.tag}>Features</Text>
      {lock && (
        <Text style={s.hint}>
          Features in personal workspaces are managed by your platform
          administrator.
        </Text>
      )}
      {features.map(feature => (
        <View key={feature.id}>
          <Toggle
            label={display(feature.name)}
            hint={
              feature.isDisabledByParent
                ? 'Disabled by parent feature'
                : feature.description
            }
            value={feature.isEnabled}
            disabled={lock || feature.isDisabledByParent || update.isPending}
            onChange={value =>
              confirm(
                (value ? 'Enable ' : 'Disable ') + display(feature.name) + '?',
                'This affects everyone in this workspace.',
                value ? 'Enable' : 'Disable',
                () => update.mutate(feature),
                !value
              )
            }
          />
          {update.error && update.variables?.id === feature.id && (
            <Feedback message={update.error.message} />
          )}
        </View>
      ))}
    </Card>
  )
}

function Team(scope: Scope & { manage: boolean }) {
  const [email, setEmail] = useState('')
  const [role, setRole] = useState('MEMBER')
  const [member, setMember] = useState<string>()
  const endpoint = tenant(scope)
  const query = useQuery({
    queryKey: ['management', scope.tenantId, 'team'],
    queryFn: ({ signal }) =>
      scope.api<{ users: Member[] }>(endpoint + '/users', { signal })
  })
  const invites = useQuery({
    enabled: scope.manage,
    queryKey: ['management', scope.tenantId, 'invites'],
    queryFn: ({ signal }) =>
      scope.api<{
        invitations: Array<{
          id: string
          email: string
          status: string
          role: string
        }>
      }>(endpoint + '/invitations', { signal })
  })
  const invite = useMutation({
    mutationFn: async () => {
      if (!/^\S+@\S+\.\S+$/.test(email.trim()))
        throw new Error('Enter a valid email address.')
      // The server sends the invitation. Keep the token out of the mutation cache.
      await scope.api(
        endpoint + '/invitations',
        json('POST', { email: email.trim(), role })
      )
    },
    onSuccess: () => {
      setEmail('')
      setRole('MEMBER')
      void invites.refetch()
    }
  })
  const change = useMutation({
    mutationFn: ({ id, newRole }: { id: string; newRole?: string }) =>
      scope.api(
        endpoint + '/users/' + encodeURIComponent(id) + '/role',
        newRole ? json('PUT', { role: newRole }) : { method: 'DELETE' }
      ),
    onSuccess: () => {
      setMember(undefined)
      void query.refetch()
    }
  })
  return (
    <View style={s.stack}>
      {scope.manage && (
        <Card>
          <Text style={s.tag}>Invite a teammate</Text>
          <Field
            label="Email"
            value={email}
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="email-address"
            onChangeText={value => {
              setEmail(value)
              if (!invite.isPending) invite.reset()
            }}
          />
          <View style={s.wrap}>
            {['MEMBER', 'TENANT_ADMIN'].map(r => (
              <Chip
                key={r}
                active={r === role}
                label={badge(r)}
                onPress={() => setRole(r)}
              />
            ))}
          </View>
          <Button
            label="Send invitation"
            disabled={!email.trim()}
            busy={invite.isPending}
            onPress={() =>
              confirm(
                'Invite ' + email.trim() + '?',
                'They will receive an email invitation to join as ' +
                  badge(role) +
                  '.',
                'Send',
                () => invite.mutate()
              )
            }
          />
          {invite.error && <Feedback message={invite.error.message} />}
          {invite.isSuccess && <Text style={s.label}>Invitation created.</Text>}
          {invites.error && (
            <Feedback
              message={invites.error.message}
              retry={() => void invites.refetch()}
            />
          )}
          {invites.data?.invitations
            .filter(i => i.status === 'pending')
            .map(i => (
              <Text key={i.id} style={s.hint}>
                Pending · {i.email} · {badge(i.role)}
              </Text>
            ))}
        </Card>
      )}
      <Card>
        <Text style={s.tag}>Team members</Text>
        {query.isPending && <ActivityIndicator color={colors.accent} />}
        {query.error && (
          <Feedback
            message={query.error.message}
            retry={() => void query.refetch()}
          />
        )}
        {query.data?.users.map(user => {
          const id = user.user_id
          const name = user.name || user.email || 'Member'
          const newRole = user.role === 'MEMBER' ? 'TENANT_ADMIN' : 'MEMBER'
          const hint = [user.name && user.email, badge(user.role)]
            .filter(Boolean)
            .join(' · ')
          if (
            !scope.manage ||
            scope.userId === id ||
            user.role === 'SUPER_ADMIN'
          )
            return (
              <View key={id}>
                <Text style={s.label}>{name}</Text>
                <Text style={s.hint}>{hint}</Text>
              </View>
            )
          return (
            <View key={id} style={s.stack}>
              <NavRow
                title={name}
                hint={hint}
                icon="person-outline"
                onPress={() => setMember(member === id ? undefined : id)}
              />
              {member === id && (
                <>
                  <Button
                    label={'Make ' + badge(newRole)}
                    variant="secondary"
                    disabled={change.isPending}
                    onPress={() =>
                      confirm(
                        'Change role?',
                        name + ' will become ' + badge(newRole) + '.',
                        'Change role',
                        () => change.mutate({ id, newRole })
                      )
                    }
                  />
                  <Button
                    label="Remove member"
                    variant="danger"
                    disabled={change.isPending}
                    onPress={() =>
                      confirm(
                        'Remove ' + name + '?',
                        'They will lose workspace access.',
                        'Remove',
                        () => change.mutate({ id }),
                        true
                      )
                    }
                  />
                  {change.error && change.variables.id === id && (
                    <Feedback message={change.error.message} />
                  )}
                </>
              )}
            </View>
          )
        })}
      </Card>
    </View>
  )
}
