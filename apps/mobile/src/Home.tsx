import { useState } from 'react'
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View
} from 'react-native'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import Ionicons from '@expo/vector-icons/Ionicons'
import { Button, Card, colors, Feedback, Heading } from './ui'
import type { Api } from './api'
import {
  dailyBrief,
  getActivity,
  markRead,
  rankAgents,
  targetAgent,
  type AgentSummary,
  type Notice
} from './dashboard'

interface Props {
  api: Api
  tenantId: string
  agents: AgentSummary[]
  open: (tab: 'Inbox' | 'Agents' | 'Bookings' | 'Activity') => void
  chat: (agentId: string) => void
  conversation: (agentId: string, conversationId: string) => void
  activityOnly: boolean
}

type Usage = {
  rollup: {
    tenantId: string
    totalMessages: number
    totalInputTokens: number
    totalOutputTokens: number
    byAgent: Record<string, number>
  }
}
type Enquiry = {
  id: string
  tenantId: string
  guestName: string
  resourceName: string
  createdAt: string
}

const events = {
  handoff: { title: 'Human help requested', icon: 'hand-left-outline' },
  completed: {
    title: 'Conversation completed',
    icon: 'checkmark-circle-outline'
  },
  agent_handoff: {
    title: 'Transferred to another agent',
    icon: 'repeat-outline'
  }
} as const
const shortcuts = [
  ['Inbox', 'chatbubbles-outline'],
  ['Agents', 'sparkles-outline'],
  ['Bookings', 'calendar-outline']
] as const

function timestamp(date: string) {
  return new Date(date).toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit'
  })
}

function Section({ title, seeAll }: { title: string; seeAll: () => void }) {
  return (
    <View style={s.line}>
      <Text accessibilityRole="header" style={[s.section, s.flex]}>
        {title}
      </Text>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={'See all ' + title}
        onPress={seeAll}
        style={s.tap}
      >
        <Text style={s.link}>See all</Text>
      </Pressable>
    </View>
  )
}

function ActivityRow({
  notice,
  agents,
  conversation,
  read,
  busy
}: Pick<Props, 'agents' | 'conversation'> & {
  notice: Notice
  read?: () => void
  busy: boolean
}) {
  const info = events[notice.event]
  const agent = agents.find(a => a.id === notice.agentId)
  const target = targetAgent(agents, notice)
  const conversationId = notice.conversationId
  const jump =
    target && conversationId
      ? () => conversation(target.id, conversationId)
      : undefined
  return (
    <View style={s.notice}>
      <Pressable
        disabled={!jump}
        accessibilityRole={jump ? 'button' : undefined}
        accessibilityHint={jump ? 'Opens the conversation' : undefined}
        onPress={jump}
        style={({ pressed }) => [s.topLine, pressed && s.dim]}
      >
        <View style={s.icon}>
          <Ionicons
            name={info?.icon ?? 'notifications-outline'}
            color={colors.accent}
            size={21}
          />
        </View>
        <View style={[s.flex, s.smallGap]}>
          <View style={s.line}>
            <Text style={[s.label, s.flex]}>
              {info?.title ?? 'Agent activity'}
            </Text>
            {!notice.read && <Text style={s.badge}>Unread</Text>}
          </View>
          <Text style={s.hint}>
            {agent?.name || 'Agent'} · {timestamp(notice.createdAt)}
          </Text>
          {!!notice.summary && (
            <Text numberOfLines={read ? undefined : 2} style={s.detail}>
              {notice.summary}
            </Text>
          )}
        </View>
        {!!jump && (
          <Ionicons name="chevron-forward" color={colors.muted} size={17} />
        )}
      </Pressable>
      {read && !notice.read && (
        <Pressable
          accessibilityRole="button"
          style={s.read}
          disabled={busy}
          accessibilityState={{ disabled: busy }}
          onPress={read}
        >
          <Ionicons name="checkmark-done" color={colors.accent} size={18} />
          <Text style={s.link}>Mark as read</Text>
        </Pressable>
      )}
    </View>
  )
}

function Brief({
  rows,
  enquiries,
  open
}: {
  rows: Notice[]
  enquiries?: Enquiry[]
  open: Props['open']
}) {
  const today = new Date()
  const summary = dailyBrief(rows, enquiries, today)
  const handoffs = summary.handoffs
  const headline = handoffs
    ? handoffs + (handoffs === 1 ? ' request for help' : ' requests for help')
    : summary.completed
      ? summary.completed +
        (summary.completed === 1
          ? ' conversation completed'
          : ' conversations completed')
      : summary.enquiries
        ? summary.enquiries +
          (summary.enquiries === 1 ? ' new enquiry' : ' new enquiries')
        : summary.transfers
          ? summary.transfers +
            (summary.transfers === 1 ? ' agent transfer' : ' agent transfers')
          : 'No new notifications'
  const details = [
    handoffs > 0 && summary.completed + ' completed',
    (handoffs || summary.completed || summary.enquiries) && summary.transfers
      ? summary.transfers +
        (summary.transfers === 1 ? ' transfer' : ' transfers')
      : '',
    (handoffs || summary.completed) && summary.enquiries !== undefined
      ? summary.enquiries +
        (summary.enquiries === 1 ? ' enquiry' : ' enquiries')
      : ''
  ]
    .filter(Boolean)
    .join(' · ')
  const bookings = !handoffs && !summary.completed && !!summary.enquiries
  return (
    <Pressable
      accessibilityRole="button"
      onPress={() => open(bookings ? 'Bookings' : 'Activity')}
      style={({ pressed }) => [s.hero, pressed && s.dim]}
    >
      <View style={s.line}>
        <Text style={[s.kicker, s.flex]}>
          Today ·{' '}
          {today.toLocaleDateString(undefined, {
            weekday: 'short',
            month: 'short',
            day: 'numeric'
          })}
        </Text>
        <Ionicons name="arrow-forward" color={colors.surface} size={23} />
      </View>
      <Text style={s.headline}>{headline}</Text>
      {!!details && <Text style={s.caption}>{details}</Text>}
      {summary.limited && (
        <Text style={s.caption}>
          Showing recent activity only. Today's totals may be higher.
        </Text>
      )}
    </Pressable>
  )
}

export function Home({
  api,
  tenantId,
  agents,
  chat,
  conversation,
  open,
  activityOnly
}: Props) {
  const client = useQueryClient()
  const [unread, setUnread] = useState(false)
  const [refreshing, setRefreshing] = useState(false)
  const onlyUnread = activityOnly && unread
  const activity = useQuery({
    queryKey: ['alerts', tenantId, 'list', onlyUnread],
    queryFn: ({ signal }) => getActivity(api, tenantId, onlyUnread, signal),
    refetchInterval: 60000
  })
  const update = useMutation({
    mutationFn: (rows: Notice[]) => markRead(api, tenantId, rows),
    onSuccess: () =>
      client.invalidateQueries({ queryKey: ['alerts', tenantId] })
  })
  const usage = useQuery({
    queryKey: ['management', tenantId, 'usage'],
    enabled: !activityOnly,
    queryFn: ({ signal }) =>
      api<Usage>('/api/tenants/' + encodeURIComponent(tenantId) + '/usage', {
        signal
      })
  })
  const bookings = useQuery({
    queryKey: ['management', tenantId, 'bookings'],
    enabled: !activityOnly,
    queryFn: ({ signal }) =>
      api<{ enquiries: Enquiry[] }>(
        '/api/booking-enquiries?tenant_id=' + encodeURIComponent(tenantId),
        { signal }
      )
  })
  const refresh = async () => {
    setRefreshing(true)
    try {
      const keys = [
        ['alerts', tenantId],
        ['directory', tenantId]
      ]
      if (!activityOnly)
        keys.push(
          ['management', tenantId, 'usage'],
          ['management', tenantId, 'bookings']
        )
      await Promise.all(
        keys.map(queryKey => client.invalidateQueries({ queryKey }))
      )
    } finally {
      setRefreshing(false)
    }
  }
  const rows = activity.isError ? [] : (activity.data ?? [])
  const pending = rows.filter(item => !item.read)
  const empty = activity.isPending ? (
    <ActivityIndicator color={colors.accent} />
  ) : activity.isError ? (
    <Feedback
      message={activity.error.message}
      retry={() => void activity.refetch()}
    />
  ) : (
    <Text style={s.hint}>
      {onlyUnread
        ? 'No unread notifications.'
        : 'Agent notifications will appear here.'}
    </Text>
  )

  if (activityOnly)
    return (
      <FlatList
        key={String(onlyUnread)}
        data={rows}
        contentContainerStyle={s.page}
        keyExtractor={item => item.id}
        refreshing={refreshing}
        onRefresh={() => void refresh()}
        ListHeaderComponent={
          <View style={s.stack}>
            <Heading>Activity</Heading>
            <View style={s.line}>
              {['Recent', 'Unread'].map((label, i) => (
                <Pressable
                  key={label}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: onlyUnread === !!i }}
                  style={[s.filter, onlyUnread === !!i && s.selected]}
                  onPress={() => setUnread(!!i)}
                >
                  <Text style={[s.label, onlyUnread === !!i && s.white]}>
                    {label}
                  </Text>
                </Pressable>
              ))}
            </View>
            {!!pending.length && (
              <>
                <Text style={s.hint}>
                  Read status is shared across the workspace.
                </Text>
                <Button
                  label={'Mark visible as read (' + pending.length + ')'}
                  busy={update.isPending}
                  onPress={() => update.mutate(pending)}
                  variant="secondary"
                />
              </>
            )}
            {update.isError && <Feedback message={update.error.message} />}
          </View>
        }
        ListEmptyComponent={empty}
        ListFooterComponent={
          rows.length === 50 ? (
            <Text style={s.hint}>
              Showing the latest 50 {onlyUnread ? 'unread ' : ''}notifications.
            </Text>
          ) : undefined
        }
        renderItem={({ item }) => (
          <Card>
            <ActivityRow
              notice={item}
              agents={agents}
              conversation={conversation}
              busy={update.isPending}
              read={() => update.mutate([item])}
            />
          </Card>
        )}
      />
    )

  const rollup =
    !usage.isError && usage.data?.rollup?.tenantId === tenantId
      ? usage.data.rollup
      : undefined
  const enquiries = bookings.isError
    ? undefined
    : bookings.data?.enquiries.filter(row => row.tenantId === tenantId)
  const top = rankAgents(agents, rollup?.byAgent).slice(0, 3)
  const latest = enquiries?.[0]
  return (
    <ScrollView
      contentContainerStyle={s.page}
      refreshControl={
        <RefreshControl
          tintColor={colors.accent}
          refreshing={refreshing}
          onRefresh={() => void refresh()}
        />
      }
    >
      {activity.isSuccess ? (
        <Brief rows={rows} enquiries={enquiries} open={open} />
      ) : (
        <Heading>Today</Heading>
      )}
      <View style={s.line}>
        {shortcuts.map(([tab, icon]) => (
          <Pressable
            key={tab}
            accessibilityRole="button"
            onPress={() => open(tab)}
            style={({ pressed }) => [s.shortcut, pressed && s.dim]}
          >
            <Ionicons name={icon} size={22} color={colors.accent} />
            <Text style={s.label}>{tab}</Text>
          </Pressable>
        ))}
      </View>
      <View>
        <Section title="Latest activity" seeAll={() => open('Activity')} />
        <Card>
          {!rows.length
            ? empty
            : rows
                .slice(0, 3)
                .map(n => (
                  <ActivityRow
                    key={n.id}
                    notice={n}
                    agents={agents}
                    conversation={conversation}
                    busy={false}
                  />
                ))}
        </Card>
      </View>
      <View>
        <Section title="Booking enquiries" seeAll={() => open('Bookings')} />
        <Card>
          {bookings.isPending ? (
            <ActivityIndicator color={colors.accent} />
          ) : bookings.isError ? (
            <Feedback
              message={bookings.error.message}
              retry={() => void bookings.refetch()}
            />
          ) : latest ? (
            <Pressable
              accessibilityRole="button"
              style={s.line}
              onPress={() => open('Bookings')}
            >
              <View style={s.icon}>
                <Ionicons
                  name="calendar-outline"
                  size={21}
                  color={colors.accent}
                />
              </View>
              <View style={[s.flex, s.smallGap]}>
                <Text style={s.label}>
                  {latest.guestName} · {latest.resourceName}
                </Text>
                <Text style={s.hint}>
                  Received {timestamp(latest.createdAt)}
                </Text>
              </View>
              <Ionicons name="chevron-forward" size={18} color={colors.muted} />
            </Pressable>
          ) : (
            <Text style={s.hint}>No enquiries yet.</Text>
          )}
        </Card>
      </View>
      <View style={s.stack}>
        <Text style={s.section} accessibilityRole="header">
          This month
        </Text>
        <Card>
          {usage.isPending ? (
            <ActivityIndicator color={colors.accent} />
          ) : rollup ? (
            <View style={s.metrics}>
              {(
                [
                  [rollup.totalMessages, 'Messages'],
                  [rollup.totalInputTokens + rollup.totalOutputTokens, 'Tokens']
                ] as const
              ).map(([count, label]) => (
                <View key={label} style={s.metric}>
                  <Text adjustsFontSizeToFit numberOfLines={1} style={s.stat}>
                    {count.toLocaleString()}
                  </Text>
                  <Text style={s.hint}>{label}</Text>
                </View>
              ))}
            </View>
          ) : (
            <Feedback
              message={usage.error?.message || 'Usage unavailable.'}
              retry={() => void usage.refetch()}
            />
          )}
        </Card>
      </View>
      <View>
        <Section
          title={'Agents · ' + agents.length}
          seeAll={() => open('Agents')}
        />
        <Card>
          {!top.length && (
            <Button
              label="Create your first agent"
              onPress={() => open('Agents')}
            />
          )}
          {top.map(agent => (
            <Pressable
              key={agent.id}
              accessibilityRole="button"
              accessibilityLabel={'Test chat with ' + agent.name}
              style={({ pressed }) => [s.line, s.tap, pressed && s.dim]}
              onPress={() => chat(agent.id)}
            >
              <View style={[s.flex, s.smallGap]}>
                <Text style={s.label}>{agent.name}</Text>
                <Text style={s.hint}>
                  {agent.count.toLocaleString()}{' '}
                  {rollup ? 'messages this month' : 'lifetime replies'}
                </Text>
              </View>
              <Text style={s.link}>Test chat</Text>
              <Ionicons name="arrow-forward" size={17} color={colors.accent} />
            </Pressable>
          ))}
        </Card>
      </View>
    </ScrollView>
  )
}

const s = StyleSheet.create({
  page: { padding: 18, gap: 14, paddingBottom: 38 },
  stack: { gap: 12 },
  smallGap: { gap: 4 },
  flex: { flex: 1 },
  line: { flexDirection: 'row', gap: 9, alignItems: 'center' },
  topLine: {
    flexDirection: 'row',
    gap: 10,
    alignItems: 'flex-start',
    minHeight: 46
  },
  tap: { minHeight: 46, justifyContent: 'center' },
  dim: { opacity: 0.72 },
  hero: {
    backgroundColor: colors.accent,
    borderRadius: 22,
    padding: 21,
    gap: 10
  },
  kicker: {
    color: colors.soft,
    fontSize: 13,
    fontWeight: '700',
    letterSpacing: 0.7,
    textTransform: 'uppercase'
  },
  headline: {
    color: colors.surface,
    fontSize: 28,
    lineHeight: 34,
    fontWeight: '700',
    letterSpacing: -0.8
  },
  caption: { color: colors.soft, fontSize: 15, lineHeight: 22 },
  shortcut: {
    alignItems: 'center',
    paddingVertical: 14,
    gap: 6,
    flex: 1,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 16
  },
  section: {
    color: colors.ink,
    fontSize: 19,
    fontWeight: '700',
    letterSpacing: -0.35
  },
  notice: { gap: 2, paddingVertical: 3 },
  label: { fontSize: 15, lineHeight: 21, fontWeight: '600', color: colors.ink },
  detail: { fontSize: 15, lineHeight: 21, color: colors.ink },
  hint: { fontSize: 14, lineHeight: 20, color: colors.muted },
  badge: {
    fontSize: 11,
    lineHeight: 16,
    color: colors.accent,
    backgroundColor: colors.soft,
    fontWeight: '700',
    borderRadius: 8,
    overflow: 'hidden',
    paddingVertical: 2,
    paddingHorizontal: 6
  },
  icon: {
    width: 38,
    height: 38,
    borderRadius: 13,
    backgroundColor: colors.soft,
    alignItems: 'center',
    justifyContent: 'center'
  },
  read: {
    flexDirection: 'row',
    gap: 6,
    alignItems: 'center',
    alignSelf: 'flex-end',
    minHeight: 44
  },
  link: { fontSize: 14, fontWeight: '700', color: colors.accent },
  filter: {
    borderRadius: 24,
    paddingHorizontal: 18,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surface
  },
  selected: { backgroundColor: colors.ink },
  white: { color: colors.surface },
  metrics: { flexDirection: 'row', gap: 16 },
  metric: { flex: 1, gap: 6 },
  stat: {
    fontSize: 26,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
    color: colors.accent
  }
})
