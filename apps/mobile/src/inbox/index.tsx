import { Insights } from './AskConversations'
import { useState } from 'react'
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View
} from 'react-native'
import Ionicons from '@expo/vector-icons/Ionicons'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { Api } from '../api'
import { colors, Button, Feedback, Heading } from '../ui'
import {
  accountUpdate,
  accountsPath,
  activeAccounts,
  labels,
  listThreads,
  type Account,
  type Agent,
  type ConnectedAccount,
  type Filter,
  type Source,
  type Thread
} from './model'
import { Conversation, type Selection } from './Conversation'

interface Props {
  api: Api
  tenantId: string
  agents: Agent[]
  initialAgentId?: string
  initialConversationId?: string
}

const filters: Record<Filter, string> = {
  all: 'All',
  open: 'Open',
  handoff: 'Human',
  snoozed: 'Snoozed',
  resolved: 'Resolved'
}
const channels = [
  { id: 'whatsapp', icon: 'logo-whatsapp' },
  { id: 'instagram', icon: 'logo-instagram' },
  { id: 'agent', icon: 'sparkles-outline' }
] as const

function ThreadRow({ item, open }: { item: Thread; open: () => void }) {
  const date = new Date(item.updated)
  const stamp =
    date.toDateString() === new Date().toDateString()
      ? date.toLocaleTimeString(undefined, {
          hour: 'numeric',
          minute: '2-digit'
        })
      : date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
  return (
    <Pressable
      accessibilityRole="button"
      onPress={open}
      style={({ pressed }) => [styles.row, pressed && styles.pressed]}
    >
      <View style={styles.avatar}>
        <Text style={styles.initial}>
          {Array.from(item.title.trim())[0]?.toUpperCase() || '#'}
        </Text>
      </View>
      <View style={styles.description}>
        <View style={styles.inline}>
          <Text numberOfLines={1} style={[styles.flex, styles.name]}>
            {item.title}
          </Text>
          <Text style={styles.meta}>{stamp}</Text>
        </View>
        <View style={styles.inline}>
          <Text numberOfLines={1} style={[styles.flex, styles.preview]}>
            {item.preview || 'No text preview'}
          </Text>
          {item.unread > 0 && <Text style={styles.count}>{item.unread}</Text>}
        </View>
        {(item.paused || item.status !== 'open') && (
          <Text style={styles.tag}>
            {[
              item.paused && 'Human',
              item.status !== 'open' && filters[item.status]
            ]
              .filter(Boolean)
              .join(' · ')}
          </Text>
        )}
      </View>
      <Ionicons name="chevron-forward" color={colors.muted} size={16} />
    </Pressable>
  )
}

function Pill({
  label,
  selected,
  select
}: {
  label: string
  selected: boolean
  select: () => void
}) {
  return (
    <Pressable
      onPress={select}
      accessibilityRole="button"
      accessibilityState={{ selected }}
      style={[styles.pill, selected && styles.selected]}
    >
      <Text style={[styles.label, selected && styles.activeLabel]}>
        {label}
      </Text>
    </Pressable>
  )
}

function AutoReply({
  api,
  tenantId,
  account,
  agents
}: Pick<Props, 'api' | 'tenantId' | 'agents'> & { account: Account }) {
  const [expanded, setExpanded] = useState(false)
  const client = useQueryClient()
  const current = agents.find(a => a.id === account.agentId)
  const save = useMutation({
    mutationFn: (id: string | null) =>
      api(
        accountsPath(tenantId, account.kind) +
          '/' +
          encodeURIComponent(account.id),
        { method: 'PATCH', body: JSON.stringify(accountUpdate(id)) }
      ),
    retry: false,
    onSuccess: async () => {
      setExpanded(false)
      await client.invalidateQueries({ queryKey: ['inbox', tenantId] })
    }
  })
  const confirm = (agent?: Agent) =>
    Alert.alert(
      agent ? 'Enable automatic replies?' : 'Turn off automatic replies?',
      (agent
        ? agent.name + ' will reply to new messages on '
        : 'Remove the default agent for ') +
        account.name +
        '. Conversation overrides are unchanged.',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Confirm', onPress: () => save.mutate(agent?.id ?? null) }
      ]
    )
  return (
    <View>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded }}
        style={[styles.inline, { minHeight: 44 }]}
        onPress={() => setExpanded(value => !value)}
      >
        <Ionicons name="sparkles-outline" size={18} color={colors.accent} />
        <Text
          numberOfLines={1}
          style={[styles.label, styles.flex, styles.activeText]}
        >
          Auto-reply · {current?.name ?? (account.agentId ? 'Enabled' : 'Off')}
        </Text>
        {save.isPending ? (
          <ActivityIndicator color={colors.accent} />
        ) : (
          <Ionicons
            name={expanded ? 'chevron-up' : 'chevron-down'}
            color={colors.muted}
            size={18}
          />
        )}
      </Pressable>
      {expanded && !save.isPending && (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.inline}
        >
          <Pill
            label="Off"
            selected={!account.agentId}
            select={() => {
              if (account.agentId) confirm()
            }}
          />
          {agents.map(a => (
            <Pill
              label={a.name}
              key={a.id}
              selected={a.id === account.agentId}
              select={() => {
                if (a.id !== account.agentId) confirm(a)
              }}
            />
          ))}
        </ScrollView>
      )}
      {save.isError && <Feedback message={save.error.message} />}
    </View>
  )
}

// Remount on a workspace or notification change, including any open draft.
export function Inbox(props: Props) {
  return (
    <WorkspaceInbox
      {...props}
      key={JSON.stringify([
        props.tenantId,
        props.initialAgentId,
        props.initialConversationId
      ])}
    />
  )
}

function WorkspaceInbox({
  tenantId,
  agents,
  api,
  initialAgentId,
  initialConversationId
}: Props) {
  const [kind, setKind] = useState<Source['kind']>(
    initialAgentId ? 'agent' : 'whatsapp'
  )
  const [sourceId, setSourceId] = useState(initialAgentId)
  const [filter, setFilter] = useState<Filter>('all')
  const [search, setSearch] = useState('')
  const [selected, setSelected] = useState<Selection>()
  const [intent, setIntent] = useState(!!initialAgentId)
  const accounts = useQuery({
    queryKey: ['inbox', tenantId, 'accounts', kind],
    enabled: kind !== 'agent',
    retry: false,
    queryFn: async () => {
      if (kind === 'agent') return []
      return activeAccounts(
        tenantId,
        kind,
        await api<ConnectedAccount[]>(accountsPath(tenantId, kind))
      )
    }
  })
  const sources: Source[] =
    kind === 'agent'
      ? agents.map(a => ({ kind, id: a.id, name: a.name }))
      : (accounts.data ?? [])
  const requested = sources.find(s => s.id === sourceId)
  const source = requested ?? sources[0]
  // Only follow a notification for an agent returned for the current workspace.
  const selection =
    intent && requested
      ? { source: requested, id: initialConversationId }
      : selected
  const threads = useQuery({
    queryKey: ['inbox', tenantId, 'list', kind, source?.id, filter],
    enabled: !!source && !selection,
    queryFn: () => listThreads(api, tenantId, source, filter),
    refetchInterval: kind === 'agent' ? false : 20000,
    retry: false
  })
  const term = search.trim().toLowerCase()
  const items = (threads.data ?? []).filter(t =>
    [t.title, t.id, t.preview].some(s => s?.toLowerCase().includes(term))
  )
  const refresh = () => {
    if (kind !== 'agent') void accounts.refetch()
    if (source) void threads.refetch()
  }
  const choose = (channel: Source['kind'], id?: string) => {
    setIntent(false)
    setSourceId(id)
    setKind(channel)
    setFilter('all')
    setSearch('')
  }
  const error =
    kind !== 'agent' && accounts.error ? accounts.error : threads.error
  const loading = (kind !== 'agent' && accounts.isLoading) || threads.isLoading

  return (
    <View style={styles.root}>
      <View style={styles.header}>
        <Heading>Inbox</Heading>
        {source?.kind === 'agent' && (
          <Button
            variant="secondary"
            label="Test chat"
            onPress={() => {
              setIntent(false)
              setSelected({ source })
            }}
          />
        )}
      </View>
      <View style={styles.tabs}>
        {channels.map(({ id, icon }) => (
          <Pressable
            key={id}
            style={[styles.tab, id === kind && styles.activeTab]}
            accessibilityRole="tab"
            accessibilityState={{ selected: id === kind }}
            onPress={() => choose(id)}
          >
            <Ionicons
              name={icon}
              size={18}
              color={kind === id ? colors.accent : colors.muted}
            />
            <Text style={[styles.label, id === kind && styles.activeText]}>
              {labels[id]}
            </Text>
          </Pressable>
        ))}
      </View>
      <FlatList
        key={JSON.stringify([kind, source?.id, filter])}
        data={error ? [] : items}
        keyExtractor={item => item.id}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        refreshing={!loading && (accounts.isFetching || threads.isFetching)}
        onRefresh={refresh}
        contentContainerStyle={styles.list}
        ListHeaderComponent={
          <View style={styles.controls}>
            {sources.length > 1 && (
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.inline}
              >
                {sources.map(s => (
                  <Pill
                    key={s.id}
                    label={s.name}
                    selected={s.id === source?.id}
                    select={() => choose(kind, s.id)}
                  />
                ))}
              </ScrollView>
            )}
            {sources.length === 1 && (
              <Text style={styles.name}>{source.name}</Text>
            )}
            {source?.kind === 'agent' && (
              <Insights key={source.id} api={api} agent={source} />
            )}
            {source &&
              source.kind !== 'agent' &&
              (agents.length > 0 || !!source.agentId) && (
                <AutoReply
                  key={source.id}
                  api={api}
                  tenantId={tenantId}
                  account={source}
                  agents={agents}
                />
              )}
            {source && (
              <>
                <View style={styles.search}>
                  <Ionicons name="search" size={18} color={colors.muted} />
                  <TextInput
                    accessibilityLabel="Search conversations"
                    style={styles.input}
                    value={search}
                    placeholder="Search names and previews"
                    placeholderTextColor={colors.muted}
                    autoCorrect={false}
                    autoCapitalize="none"
                    onChangeText={setSearch}
                  />
                  {!!search && (
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel="Clear search"
                      hitSlop={10}
                      onPress={() => setSearch('')}
                    >
                      <Ionicons
                        name="close-circle"
                        size={20}
                        color={colors.muted}
                      />
                    </Pressable>
                  )}
                </View>
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={styles.inline}
                >
                  {(Object.keys(filters) as Filter[]).map(f =>
                    f === 'snoozed' && kind === 'agent' ? null : (
                      <Pill
                        key={f}
                        label={filters[f]}
                        selected={filter === f}
                        select={() => setFilter(f)}
                      />
                    )
                  )}
                </ScrollView>
              </>
            )}
            {intent && !requested && (
              <Feedback message="The requested agent is unavailable in this workspace." />
            )}
          </View>
        }
        renderItem={({ item }) => (
          <ThreadRow
            item={item}
            open={() => {
              setIntent(false)
              setSelected({ source, id: item.id })
            }}
          />
        )}
        ListEmptyComponent={
          loading ? (
            <ActivityIndicator color={colors.accent} />
          ) : error ? (
            <Feedback message={error.message} retry={refresh} />
          ) : (
            <View style={styles.empty}>
              <Ionicons
                name="chatbubbles-outline"
                color={colors.accent}
                size={36}
              />
              <Text style={styles.name}>
                {source
                  ? 'No conversations found'
                  : kind === 'agent'
                    ? 'No agents available'
                    : 'No active ' + labels[kind] + ' accounts'}
              </Text>
              <Text style={styles.hint}>
                {source
                  ? term || filter !== 'all'
                    ? 'Try a different search or filter.'
                    : 'New conversations will appear here.'
                  : kind === 'agent'
                    ? 'Create an agent in the Agents tab.'
                    : 'Connect an account in Vibesboard on the web, then pull down to refresh.'}
              </Text>
            </View>
          )
        }
        ListFooterComponent={
          !error && kind !== 'agent' && items.length === 100 ? (
            <Text style={styles.hint}>
              Showing the 100 most recent conversations.
            </Text>
          ) : undefined
        }
      />
      {selection && (
        <Conversation
          api={api}
          tenantId={tenantId}
          selection={selection}
          close={() => {
            setIntent(false)
            setSelected(undefined)
          }}
        />
      )}
    </View>
  )
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  root: { flex: 1, paddingHorizontal: 16, gap: 12 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 10
  },
  tabs: {
    flexDirection: 'row',
    padding: 4,
    borderRadius: 16,
    backgroundColor: colors.border
  },
  tab: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    paddingVertical: 8,
    borderRadius: 12
  },
  activeTab: { backgroundColor: colors.surface },
  activeText: { color: colors.accent },
  controls: { gap: 10, paddingBottom: 12 },
  inline: { flexDirection: 'row', gap: 8, alignItems: 'center' },
  search: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: colors.surface,
    paddingHorizontal: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.border
  },
  input: { flex: 1, color: colors.ink, minHeight: 46, fontSize: 16 },
  pill: {
    minHeight: 44,
    paddingHorizontal: 15,
    justifyContent: 'center',
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 24
  },
  selected: { backgroundColor: colors.ink, borderColor: colors.ink },
  label: { fontWeight: '600', fontSize: 13, color: colors.muted },
  activeLabel: { color: colors.surface },
  list: { paddingBottom: 28, flexGrow: 1 },
  row: {
    padding: 14,
    backgroundColor: colors.surface,
    borderBottomColor: colors.border,
    borderBottomWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12
  },
  pressed: { opacity: 0.65 },
  avatar: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: colors.soft,
    alignItems: 'center',
    justifyContent: 'center'
  },
  initial: { fontWeight: '700', fontSize: 18, color: colors.accent },
  description: { flex: 1, gap: 5 },
  name: { color: colors.ink, fontWeight: '600', fontSize: 16 },
  meta: { color: colors.muted, fontSize: 12 },
  preview: { color: colors.muted, fontSize: 14 },
  count: {
    color: colors.surface,
    fontWeight: '700',
    backgroundColor: colors.accent,
    borderRadius: 12,
    paddingHorizontal: 7,
    paddingVertical: 2,
    fontSize: 12,
    overflow: 'hidden'
  },
  tag: { color: colors.accent, fontWeight: '600', fontSize: 12 },
  empty: {
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 18,
    paddingTop: 40
  },
  hint: {
    color: colors.muted,
    fontSize: 14,
    lineHeight: 21,
    textAlign: 'center',
    paddingVertical: 8
  }
})
