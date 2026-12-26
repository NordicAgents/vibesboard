import { ApiError } from '../api'
import { Access } from './Access'
import { Collection, AgentAlerts } from './Configuration'
import { useState } from 'react'
import {
  ActivityIndicator,
  FlatList,
  ScrollView,
  Share,
  Text,
  View
} from 'react-native'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Button, Card, Field, Feedback, Heading, colors } from '../ui'
import {
  agentForm,
  agentPayload,
  canManage,
  isAdmin,
  json,
  type Agent,
  type Scope
} from './model'
import { Back, Chip, confirm, NavRow, styles as s, Toggle } from './controls'
import { Knowledge } from './Knowledge'
import { Scheduling } from './Scheduling'

type Props = Scope & { onChat: (id: string) => void }
type Summary = Pick<Agent, 'id' | 'name' | 'totalResponseCount'> &
  Partial<Pick<Agent, 'userId' | 'mode' | 'allowAnonymous'>>
type AgentList = { agents: Summary[] }
type Section = 'access' | 'overview' | 'edit' | 'files' | 'schedule'

export function AgentsScreen(props: Props) {
  const { api, tenantId } = props
  const [selected, setSelected] = useState<Summary | 'create'>()
  const [search, setSearch] = useState('')
  const client = useQueryClient()
  const list = useQuery({
    queryKey: ['directory', tenantId],
    queryFn: ({ signal }) =>
      api<AgentList>(
        '/api/mobile/v1/agents?tenant_id=' + encodeURIComponent(tenantId),
        { signal }
      )
  })
  function refresh() {
    void client.invalidateQueries({ queryKey: ['directory', tenantId] })
  }
  if (selected === 'create')
    return (
      <EditAgent
        scope={props}
        back={() => setSelected(undefined)}
        saved={agent => {
          refresh()
          setSelected(agent)
        }}
      />
    )
  if (selected)
    return (
      <AgentDetail
        {...props}
        selected={selected}
        back={() => setSelected(undefined)}
        refresh={refresh}
      />
    )
  const rows =
    list.data?.agents.filter(a =>
      a.name.toLocaleLowerCase().includes(search.toLocaleLowerCase().trim())
    ) ?? []
  return (
    <FlatList
      data={rows}
      keyExtractor={row => row.id}
      contentContainerStyle={s.page}
      keyboardShouldPersistTaps="handled"
      onRefresh={() => void list.refetch()}
      refreshing={list.isRefetching}
      ListHeaderComponent={
        <View style={s.stack}>
          <View style={s.row}>
            <View style={s.grow}>
              <Heading>Agents</Heading>
            </View>
            <Button label="New agent" onPress={() => setSelected('create')} />
          </View>
          <Field
            label="Find an agent"
            value={search}
            onChangeText={setSearch}
            placeholder="Search by name"
            autoCorrect={false}
          />
          {list.isError && (
            <Feedback
              message={list.error.message}
              retry={() => void list.refetch()}
            />
          )}
        </View>
      }
      ListEmptyComponent={
        list.isPending ? (
          <ActivityIndicator color={colors.accent} />
        ) : list.isError ? undefined : (
          <Card>
            <Text style={s.hint}>
              {search
                ? 'No matching agents.'
                : 'Create an agent to start answering questions.'}
            </Text>
          </Card>
        )
      }
      renderItem={({ item: a }) => (
        <Card style={s.stack}>
          <NavRow
            icon="sparkles-outline"
            title={a.name}
            hint={
              !a.mode
                ? (a.totalResponseCount ?? 0).toLocaleString() + ' replies'
                : a.mode === 'collector'
                  ? 'Collect information'
                  : 'Answer questions'
            }
            onPress={() => setSelected(a)}
          />
          {a.mode && (
            <View style={s.row}>
              {a.allowAnonymous !== undefined && (
                <Text style={[s.tag, s.grow]}>
                  {a.allowAnonymous ? 'Public access' : 'Restricted'}
                </Text>
              )}
              <Text style={s.hint}>
                {(a.totalResponseCount ?? 0).toLocaleString()} replies
              </Text>
            </View>
          )}
        </Card>
      )}
    />
  )
}
function AgentDetail(
  props: Props & { selected: Summary; back: () => void; refresh: () => void }
) {
  const { selected, back, api, role, userId, tenantId, onChat, refresh } = props
  const [section, setSection] = useState<Section>('overview')
  const endpoint = '/api/agents/' + encodeURIComponent(selected.id)
  const editable =
    selected.userId === undefined || canManage(role, userId, selected.userId)
  const detail = useQuery({
    queryKey: ['management', tenantId, 'agent', selected.id],
    queryFn: ({ signal }) => api<{ agent: Agent }>(endpoint, { signal }),
    enabled: editable
  })
  const agent = detail.data?.agent
  const remove = useMutation({
    mutationFn: () => api(endpoint, { method: 'DELETE' }),
    onSuccess: () => {
      refresh()
      back()
    }
  })
  const share = useMutation({
    mutationFn: async () => {
      const { url } = await api<{ url: string }>(endpoint + '/share')
      if (new URL(url).protocol !== 'https:')
        throw new Error('Use an HTTPS share link.')
      await Share.share({ message: url })
    }
  })
  if (editable && detail.isPending)
    return (
      <View style={s.page}>
        <Back label="Agents" onPress={back} />
        <ActivityIndicator color={colors.accent} />
      </View>
    )
  if (
    !editable ||
    (detail.error instanceof ApiError && detail.error.status === 403)
  ) {
    return (
      <View style={s.page}>
        <Back label="Agents" onPress={back} />
        <Heading>{selected.name}</Heading>
        <Text style={s.hint}>
          The owner and workspace admins can manage this agent.
        </Text>
      </View>
    )
  }
  if (
    detail.isError ||
    !agent ||
    agent.tenantId !== tenantId ||
    agent.id !== selected.id
  )
    return (
      <View style={s.page}>
        <Back label="Agents" onPress={back} />
        <Feedback
          message={
            detail.error?.message ?? 'This agent is no longer available.'
          }
          retry={() => void detail.refetch()}
        />
      </View>
    )
  const overview = () => setSection('overview')
  const updated = () => {
    refresh()
    void detail.refetch()
    overview()
  }
  if (section === 'access')
    return <Access scope={props} agent={agent} back={updated} />
  if (section === 'edit')
    return (
      <EditAgent scope={props} agent={agent} back={overview} saved={updated} />
    )
  if (section === 'files')
    return <Knowledge scope={props} agent={agent} back={updated} />
  if (section === 'schedule')
    return (
      <Scheduling scope={props} agent={agent} back={overview} saved={updated} />
    )
  return (
    <ScrollView contentContainerStyle={s.page}>
      <Back label="Agents" onPress={back} />
      <Text style={s.tag}>
        {agent.mode === 'collector' ? 'Collector' : 'Assistant'} ·{' '}
        {agent.allowAnonymous ? 'Public access' : 'Restricted'}
      </Text>
      <Heading>{agent.name}</Heading>
      <Card style={s.stack}>
        <View style={s.row}>
          <View style={s.grow}>
            <Text style={s.stat}>
              {(agent.totalResponseCount ?? 0).toLocaleString()}
            </Text>
            <Text style={s.hint}>Replies</Text>
          </View>
          <View style={s.grow}>
            <Text style={s.stat}>{agent.fileKeys.length}</Text>
            <Text style={s.hint}>Files</Text>
          </View>
        </View>
        {!!agent.greetingText && (
          <Text style={s.text}>{agent.greetingText}</Text>
        )}
        <Button label="Chat with agent" onPress={() => onChat(agent.id)} />
      </Card>

      <Card style={s.stack}>
        <NavRow
          icon="options-outline"
          title="Edit agent"
          hint="Instructions, access and limits"
          onPress={() => setSection('edit')}
        />
        <NavRow
          icon="documents-outline"
          title="Knowledge"
          hint="Add and manage reference files"
          onPress={() => setSection('files')}
        />
        {isAdmin(role) && (
          <NavRow
            icon="calendar-outline"
            title="Scheduling"
            hint={
              agent.schedulingConfig?.enabled || agent.bookingConfig?.enabled
                ? 'Enabled'
                : 'Off'
            }
            onPress={() => setSection('schedule')}
          />
        )}
        <NavRow
          icon="lock-closed-outline"
          title="Guest access"
          hint="Password and invite codes"
          onPress={() => setSection('access')}
        />
        <Button
          label="Share agent link"
          variant="secondary"
          busy={share.isPending}
          onPress={() => share.mutate()}
        />
        {share.error && <Feedback message={share.error.message} />}
      </Card>
      <Button
        label="Delete agent"
        variant="danger"
        busy={remove.isPending}
        onPress={() =>
          confirm(
            'Delete ' + agent.name + '?',
            'This permanently deletes the agent, its files and conversation history.',
            'Delete',
            () => remove.mutate(),
            true
          )
        }
      />
      {remove.error && <Feedback message={remove.error.message} />}
    </ScrollView>
  )
}
function EditAgent({
  agent,
  scope,
  back,
  saved
}: {
  agent?: Agent
  scope: Scope
  back: () => void
  saved: (agent: Agent) => void
}) {
  const [initial] = useState(() => agentForm(agent))
  const [form, setForm] = useState(initial)
  const set = (change: Partial<typeof form>) =>
    setForm(previous => ({ ...previous, ...change }))
  const unchanged = JSON.stringify(form) === JSON.stringify(initial)
  const save = useMutation({
    mutationFn: () => {
      const payload = agentPayload(form, agent ? initial : undefined)
      const url = agent
        ? '/api/agents/' + encodeURIComponent(agent.id)
        : '/api/agents?tenant_id=' + encodeURIComponent(scope.tenantId)
      return scope.api<{ agent: Agent }>(
        url,
        json(agent ? 'PATCH' : 'POST', payload)
      )
    },
    onSuccess: response => saved(response.agent)
  })
  function submit() {
    if (form.allowAnonymous && !initial.allowAnonymous) {
      confirm(
        'Allow public access?',
        'Anyone with the link will be able to chat without a password or invite code.',
        'Allow and save',
        () => save.mutate()
      )
    } else save.mutate()
  }
  const leave = () => {
    if (!save.isPending) {
      if (unchanged) back()
      else
        confirm(
          'Discard edits?',
          'Unsaved changes will be lost.',
          'Discard',
          back,
          true
        )
    }
  }
  return (
    <ScrollView
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={s.page}
    >
      <Back label={agent?.name ?? 'Agents'} onPress={leave} />
      <Heading>{agent ? 'Edit agent' : 'New agent'}</Heading>
      <Card style={s.stack}>
        <Field
          label="Name"
          maxLength={120}
          value={form.name}
          onChangeText={name => set({ name })}
          placeholder="Customer support"
        />
        <Field
          label="Instructions"
          maxLength={20000}
          value={form.instructions}
          onChangeText={instructions => set({ instructions })}
          multiline
          style={{ minHeight: 164, textAlignVertical: 'top' }}
          placeholder="Describe the agent’s role, tasks and boundaries."
        />
        <Field
          label="Greeting"
          multiline
          value={form.greetingText}
          onChangeText={greetingText => set({ greetingText })}
          placeholder="How can I help?"
        />
        {agent && (
          <Toggle
            label="Agent memory"
            hint="Let the agent recall information from earlier conversations."
            value={form.memoryEnabled}
            onChange={memoryEnabled => set({ memoryEnabled })}
          />
        )}
        <Toggle
          label="Allow anonymous chat"
          hint="Bypass passwords and invite codes."
          value={form.allowAnonymous}
          onChange={allowAnonymous => set({ allowAnonymous })}
        />
      </Card>

      <Collection
        mode={form.mode}
        fields={form.collectionFields}
        mappings={agent?.dataConfig?.fieldMappings}
        onMode={mode => set({ mode })}
        onChange={collectionFields => set({ collectionFields })}
      />
      <AgentAlerts
        value={form.notificationConfig}
        onChange={notificationConfig => set({ notificationConfig })}
      />
      <Card style={s.stack}>
        {' '}
        <Text style={s.label}>Suggested replies</Text>
        <View style={s.wrap}>
          {(['off', 'smart', 'always'] as const).map(mode => (
            <Chip
              key={mode}
              label={mode[0].toUpperCase() + mode.slice(1)}
              active={mode === form.quickSuggestionsMode}
              onPress={() => set({ quickSuggestionsMode: mode })}
            />
          ))}
        </View>
        <Text style={s.label}>Knowledge retrieval</Text>
        <View style={s.wrap}>
          <Chip
            label="Direct"
            active={form.retrievalStrategy === 'direct'}
            onPress={() => set({ retrievalStrategy: 'direct' })}
          />
          <Chip
            label="Retrieval (RAG)"
            active={form.retrievalStrategy === 'rag'}
            onPress={() => set({ retrievalStrategy: 'rag' })}
          />
          {initial.retrievalStrategy === 'bash' && (
            <Chip
              label="Bash"
              active={form.retrievalStrategy === 'bash'}
              onPress={() => set({ retrievalStrategy: 'bash' })}
            />
          )}
        </View>
        <Field
          label="Replies per conversation"
          placeholder="Unlimited"
          value={form.maxResponses}
          keyboardType="number-pad"
          onChangeText={maxResponses => set({ maxResponses })}
        />
        <Field
          label="Total reply limit"
          placeholder="Unlimited"
          value={form.maxAgentResponses}
          keyboardType="number-pad"
          onChangeText={maxAgentResponses => set({ maxAgentResponses })}
        />
      </Card>
      {save.error && <Feedback message={save.error.message} />}
      <Button
        label={agent ? 'Save changes' : 'Create agent'}
        disabled={unchanged}
        busy={save.isPending}
        onPress={submit}
      />
    </ScrollView>
  )
}
