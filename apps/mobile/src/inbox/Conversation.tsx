import { useEffect, useRef, useState, type ReactNode } from 'react'
import {
  ActivityIndicator,
  Alert,
  AppState,
  FlatList,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View
} from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import Ionicons from '@expo/vector-icons/Ionicons'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Button, Feedback, colors } from '../ui'
import type { Api } from '../api'
import { AttachButton, MediaLink, useClosePreview } from './Attachments'
import {
  accountsPath,
  activeAccounts,
  canReply,
  detailPath,
  labels,
  loadDetail,
  loadMessages,
  maxLength,
  mergeHistory,
  pageSize,
  reply,
  requestDraft,
  toggleBot,
  type Bubble,
  type ConnectedAccount,
  type Source,
  type Thread
} from './model'
import { useVoice } from '../voice'
import { sendTurn, type Session } from './chat'

export type Selection = { source: Source; id?: string }
interface Props {
  tenantId: string
  api: Api
  selection: Selection
  close: () => void
}

export function Conversation({ api, tenantId, selection, close }: Props) {
  useClosePreview()
  const [linked, setLinked] = useState<Selection>()
  const { source, id } = linked || selection
  const [draft, setDraft] = useState('')
  const back = () => {
    function leave() {
      setDraft('')
      if (linked) setLinked(undefined)
      else close()
    }
    if (!draft.trim()) return leave()
    Alert.alert('Discard draft?', 'Your unsent message will be lost.', [
      { text: 'Keep writing', style: 'cancel' },
      { text: 'Discard', style: 'destructive', onPress: leave }
    ])
  }
  return (
    <Modal visible animationType="slide" onRequestClose={back}>
      <SafeAreaView style={s.page}>
        <KeyboardAvoidingView
          style={s.flex}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
          <View style={s.header}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Back"
              style={s.icon}
              onPress={back}
            >
              <Ionicons name="arrow-back" color={colors.ink} size={24} />
            </Pressable>
            <View style={s.flex}>
              <Text style={s.tag}>
                {id ? labels[source.kind] : 'Test chat'}
              </Text>
              <Text style={s.title} numberOfLines={1}>
                {source.name}
              </Text>
            </View>
          </View>
          {id ? (
            <Detail
              key={JSON.stringify([source.kind, source.id, id])}
              tenantId={tenantId}
              api={api}
              id={id}
              source={source}
              open={setLinked}
              draft={draft}
              setDraft={setDraft}
            />
          ) : (
            <TestChat
              api={api}
              source={source}
              tenantId={tenantId}
              draft={draft}
              setDraft={setDraft}
            />
          )}
        </KeyboardAvoidingView>
      </SafeAreaView>
    </Modal>
  )
}

type Viewer = { api: Api; path: string }
function Message({ item, viewer }: { item: Bubble; viewer?: Viewer }) {
  const stamp =
    item.timestamp &&
    new Date(item.timestamp).toLocaleString(undefined, {
      day: 'numeric',
      month: 'short',
      hour: 'numeric',
      minute: '2-digit'
    })
  const meta = [item.sender, stamp, item.outgoing && item.status]
    .filter(Boolean)
    .join(' · ')
  return (
    <View style={[s.bubble, item.outgoing ? s.out : s.in]}>
      <Text selectable style={[s.body, item.outgoing && s.white]}>
        {item.text}
      </Text>
      {item.attachment && viewer && (
        <MediaLink
          {...viewer}
          id={item.id}
          kind={item.attachment}
          outgoing={item.outgoing}
        />
      )}
      {!!meta && <Text style={[s.meta, item.outgoing && s.white]}>{meta}</Text>}
    </View>
  )
}

function Timeline({
  viewer,
  messages,
  older,
  busy,
  summary
}: {
  viewer?: Viewer
  messages: Bubble[]
  older?: () => void
  busy?: boolean
  summary?: string | null
}) {
  return (
    <FlatList
      inverted
      style={s.flex}
      data={messages.slice().reverse()}
      keyboardDismissMode="on-drag"
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={s.messages}
      keyExtractor={item => item.id}
      ListEmptyComponent={<Text style={s.info}>No messages yet</Text>}
      ListFooterComponent={
        older ? (
          <Button
            label="Load earlier messages"
            onPress={older}
            variant="secondary"
            busy={busy}
          />
        ) : undefined
      }
      ListHeaderComponent={
        summary ? (
          <View style={s.summary}>
            <Text style={s.tag}>AI summary</Text>
            <Text style={s.body} selectable>
              {summary}
            </Text>
          </View>
        ) : undefined
      }
      renderItem={({ item }) => <Message item={item} viewer={viewer} />}
    />
  )
}

function Composer({
  attach,
  limit,
  draft,
  change,
  send,
  busy,
  placeholder
}: {
  attach?: ReactNode
  limit: number
  draft: string
  change: (text: string) => void
  send: () => void
  busy: boolean
  placeholder: string
}) {
  const disabled = !draft.trim() || busy || draft.length > limit
  return (
    <View style={s.editor}>
      {attach}
      <View style={s.flex}>
        <TextInput
          accessibilityLabel={placeholder}
          placeholder={placeholder}
          placeholderTextColor={colors.muted}
          multiline
          maxLength={limit}
          style={s.textInput}
          editable={!busy}
          value={draft}
          onChangeText={change}
        />
        {draft.length > limit - 80 && (
          <Text style={s.meta}>
            {draft.length} / {limit}
          </Text>
        )}
      </View>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Send message"
        disabled={disabled}
        accessibilityState={{ disabled, busy }}
        onPress={send}
        style={[s.send, disabled && s.disabled]}
      >
        {busy ? (
          <ActivityIndicator color={colors.surface} />
        ) : (
          <Ionicons name="arrow-up" size={24} color={colors.surface} />
        )}
      </Pressable>
    </View>
  )
}

interface DraftProps {
  draft: string
  setDraft: (text: string) => void
}

function TestChat({
  api,
  tenantId,
  source,
  draft,
  setDraft
}: Pick<Props, 'api' | 'tenantId'> & DraftProps & { source: Source }) {
  const [session, setSession] = useState<Session>({ messages: [] })
  const client = useQueryClient()
  const turn = useMutation({
    mutationFn: (value: string) => sendTurn(api, source.id, session, value),
    retry: false,
    onSuccess: result => {
      setDraft('')
      setSession(result)
      void client.invalidateQueries({
        queryKey: ['inbox', tenantId, 'list', 'agent', source.id]
      })
    }
  })
  const voice = useVoice({
    draft,
    edit: setDraft,
    reply: session.messages.at(-1)?.content,
    complete: session.complete,
    busy: turn.isPending,
    liveActions: true,
    submit: async text => {
      const next = await turn.mutateAsync(text)
      return {
        answer: next.messages.at(-1)?.content || '',
        complete:
          next.complete || next.handoffAgentId !== session.handoffAgentId
      }
    }
  })
  const messages = session.messages.map((m, index) => ({
    id: String(index),
    outgoing: m.role === 'user',
    text: m.content || 'The agent ended or transferred this conversation.'
  }))
  return (
    <>
      <Text style={s.info}>
        This chat is saved, uses your quota and can run the agent’s live
        actions.
      </Text>
      <Timeline messages={messages} />
      {voice.controls}
      {turn.isError && <Feedback message={turn.error.message} />}
      {session.complete ? (
        <Button
          label="Start another chat"
          disabled={voice.active}
          onPress={() => setSession({ messages: [] })}
        />
      ) : (
        <Composer
          limit={2000}
          draft={draft}
          change={setDraft}
          send={() => turn.mutate(draft)}
          busy={turn.isPending || voice.active}
          placeholder="Type your message"
        />
      )}
    </>
  )
}

type Update = { method: 'PATCH' | 'POST'; suffix?: string; body?: object }
interface DetailProps extends Pick<Props, 'api' | 'tenantId'>, DraftProps {
  id: string
  source: Source
  open: (next: Selection) => void
}

function Detail({
  api,
  tenantId,
  source,
  id,
  open,
  draft,
  setDraft
}: DetailProps) {
  const client = useQueryClient()
  const key = ['inbox', tenantId, 'detail', source.kind, source.id, id]
  const listKey = ['inbox', tenantId, 'list']
  const path = detailPath(tenantId, source, id)
  const suggest = useMutation({
    mutationFn: (thread: Thread) => requestDraft(api, thread),
    retry: false
  })
  const query = useQuery({
    queryKey: key,
    queryFn: () => loadDetail(api, tenantId, source, id),
    retry: false,
    gcTime: 0,
    refetchInterval: 8000
  })
  const thread = query.data
  const save = useMutation({
    mutationFn: (update: Update) =>
      api(path + (update.suffix || ''), {
        method: update.method,
        body: JSON.stringify(update.body)
      }),
    retry: false,

    onSettled: async () => {
      await Promise.all([
        client.invalidateQueries({ queryKey: key }),
        client.invalidateQueries({ queryKey: listKey })
      ])
    }
  })
  const linked = useMutation({
    retry: false,
    mutationFn: async (link: NonNullable<Thread['link']>) => {
      const accounts = await api<ConnectedAccount[]>(
        accountsPath(tenantId, link.kind)
      )
      const account = activeAccounts(tenantId, link.kind, accounts).find(
        a => a.id === link.accountId
      )
      if (!account) throw new Error('This account is no longer active.')
      return { source: account, id: link.contactId }
    }
  })

  const read = useRef('')
  useEffect(() => {
    if (query.isError || !thread?.unread || AppState.currentState !== 'active')
      return
    const lastId = thread.messages.at(-1)?.id
    if (!lastId || read.current === lastId) return
    read.current = lastId
    void api(path, {
      method: 'PATCH',
      body: JSON.stringify({ markAsRead: true })
    })
      .then(() =>
        client.invalidateQueries({ queryKey: ['inbox', tenantId, 'list'] })
      )
      .catch(() => {
        read.current = ''
      })
  }, [api, client, path, query.isError, query.dataUpdatedAt, tenantId, thread])

  if (query.isError)
    return (
      <Feedback
        message={query.error.message}
        retry={() => void query.refetch()}
      />
    )
  if (!thread) return <ActivityIndicator color={colors.accent} />
  const isChannel = source.kind !== 'agent'
  const patch = (body: object) => save.mutate({ method: 'PATCH', body })
  const send = () => {
    try {
      const action = reply(thread, draft)
      save.mutate(
        { method: 'POST', ...action },
        {
          onSuccess: () => {
            setDraft('')
            suggest.reset()
          }
        }
      )
    } catch (error) {
      Alert.alert(
        'Could not send',
        error instanceof Error ? error.message : 'Refresh this conversation.'
      )
      void query.refetch()
    }
  }
  const link = thread.link
  const disabled = save.isPending || linked.isPending || suggest.isPending
  return (
    <>
      <View style={s.tools}>
        <Text numberOfLines={1} selectable style={s.title}>
          {thread.title}
        </Text>
        {isChannel && (
          <Text style={s.meta}>
            {thread.id} · {thread.status}
          </Text>
        )}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={s.actions}
          keyboardShouldPersistTaps="handled"
        >
          {link && (
            <Button
              label={'Open in ' + labels[link.kind]}
              disabled={disabled}
              onPress={() => linked.mutate(link, { onSuccess: open })}
            />
          )}
          {thread.hasBot && (
            <Button
              disabled={disabled}
              label={thread.paused ? 'Resume AI' : 'Take over'}
              variant={thread.paused ? 'secondary' : 'primary'}
              onPress={() => patch(toggleBot(thread))}
            />
          )}
          {thread.context && thread.paused && canReply(thread) && !draft && (
            <Button
              label="Draft with AI"
              disabled={disabled}
              variant="secondary"
              onPress={() => suggest.mutate(thread, { onSuccess: setDraft })}
            />
          )}
          {isChannel && (
            <>
              {thread.status !== 'open' && (
                <Button
                  disabled={disabled}
                  label="Reopen"
                  variant="secondary"
                  onPress={() => patch({ status: 'open' })}
                />
              )}
              {thread.status === 'open' && (
                <Button
                  disabled={disabled}
                  label="Snooze"
                  variant="secondary"
                  onPress={() => patch({ status: 'snoozed' })}
                />
              )}
              {thread.status !== 'resolved' && (
                <Button
                  disabled={disabled}
                  label="Resolve"
                  variant="secondary"
                  onPress={() => patch({ status: 'resolved' })}
                />
              )}
            </>
          )}
          {!isChannel && thread.status === 'open' && !link && (
            <Button
              variant="secondary"
              disabled={disabled}
              label="Close and summarize"
              onPress={() =>
                Alert.alert(
                  'Close conversation?',
                  'Save a summary and close this conversation in Vibesboard.',
                  [
                    { text: 'Cancel', style: 'cancel' },
                    {
                      text: 'Close',
                      onPress: () =>
                        save.mutate({ method: 'POST', suffix: '/close' })
                    }
                  ]
                )
              }
            />
          )}
          {disabled && <ActivityIndicator color={colors.accent} />}
        </ScrollView>
      </View>
      <ThreadMessages api={api} path={path} thread={thread} />
      {linked.isError && <Feedback message={linked.error.message} />}
      {save.isError && <Feedback message={save.error.message} />}
      {suggest.isError && <Feedback message={suggest.error.message} />}
      {suggest.isSuccess && !!draft && (
        <Text style={s.info}>
          Review the AI draft before sending. It may miss recent messages.
        </Text>
      )}
      {thread.kind === 'visitor' ? (
        <Text style={s.info}>Read-only transcript</Text>
      ) : !canReply(thread) ? (
        <Text style={s.info}>
          The 24-hour reply window has closed. Wait for the customer to message
          again.
        </Text>
      ) : thread.hasBot && !thread.paused ? (
        <Text style={s.info}>
          Take over to pause AI replies and respond yourself.
        </Text>
      ) : (
        <Composer
          draft={draft}
          change={setDraft}
          limit={maxLength(thread)}
          busy={disabled}
          attach={
            source.kind !== 'agent' && (
              <AttachButton
                api={api}
                path={path}
                channel={source.kind}
                title={thread.title}
                disabled={disabled}
                refresh={() => {
                  void client.invalidateQueries({ queryKey: key })
                  void client.invalidateQueries({ queryKey: listKey })
                }}
              />
            )
          }
          placeholder="Write a reply"
          send={send}
        />
      )}
    </>
  )
}

// Keep already loaded messages while polling the newest page. A new arrival
// pushes the oldest row off that page, so retain it until the thread closes.
function ThreadMessages({
  api,
  path,
  thread
}: {
  api: Api
  path: string
  thread: Thread
}) {
  const [history, setHistory] = useState<Bubble[]>(thread.messages)
  const [more, setMore] = useState(thread.messages.length === pageSize)
  const paginated = thread.kind === 'whatsapp' || thread.kind === 'instagram'
  useEffect(() => {
    if (!paginated) return
    setHistory(previous => mergeHistory(previous, thread.messages))
  }, [thread.messages, paginated])

  const earlier = useMutation({
    retry: false,
    mutationFn: (before: string) => loadMessages(api, path, before),
    onSuccess: batch => {
      setMore(batch.length === pageSize)
      setHistory(previous => mergeHistory(previous, batch))
    }
  })
  const before = history[0]?.timestamp
  return (
    <>
      <Timeline
        viewer={paginated ? { api, path } : undefined}
        messages={paginated ? history : thread.messages}
        summary={thread.summary}
        older={
          paginated && more && before ? () => earlier.mutate(before) : undefined
        }
        busy={earlier.isPending}
      />
      {earlier.isError && <Feedback message={earlier.error.message} />}
    </>
  )
}

const s = StyleSheet.create({
  flex: { flex: 1 },
  page: { flex: 1, backgroundColor: colors.bg },
  header: {
    flexDirection: 'row',
    gap: 8,
    backgroundColor: colors.surface,
    alignItems: 'center',
    paddingVertical: 9,
    paddingHorizontal: 12,
    borderBottomWidth: 1,
    borderColor: colors.border
  },
  icon: {
    width: 44,
    height: 44,
    justifyContent: 'center',
    alignItems: 'center'
  },
  tag: {
    fontWeight: '700',
    color: colors.accent,
    fontSize: 12,
    textTransform: 'uppercase',
    letterSpacing: 1
  },
  title: { fontWeight: '600', color: colors.ink, fontSize: 17, lineHeight: 24 },
  tools: {
    paddingVertical: 10,
    paddingHorizontal: 16,
    backgroundColor: colors.surface,
    gap: 5
  },
  actions: { gap: 8, alignItems: 'center' },
  messages: { gap: 10, padding: 14 },
  bubble: {
    maxWidth: '87%',
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 18,
    gap: 5
  },
  out: {
    alignSelf: 'flex-end',
    backgroundColor: colors.accent,
    borderBottomRightRadius: 5
  },
  in: {
    alignSelf: 'flex-start',
    backgroundColor: colors.surface,
    borderBottomLeftRadius: 5
  },
  body: { color: colors.ink, fontSize: 16, lineHeight: 23 },
  meta: { color: colors.muted, fontSize: 12, lineHeight: 17 },
  white: { color: colors.surface },
  summary: {
    padding: 16,
    gap: 8,
    backgroundColor: colors.soft,
    borderRadius: 16
  },
  info: {
    color: colors.muted,
    padding: 16,
    fontSize: 14,
    lineHeight: 21,
    textAlign: 'center'
  },
  editor: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    paddingVertical: 10,
    paddingHorizontal: 14,
    backgroundColor: colors.surface,
    borderTopWidth: 1,
    borderColor: colors.border,
    gap: 10
  },
  textInput: {
    fontSize: 16,
    paddingHorizontal: 16,
    paddingVertical: 11,
    borderRadius: 20,
    maxHeight: 120,
    minHeight: 46,
    backgroundColor: colors.bg,
    color: colors.ink
  },
  send: {
    width: 46,
    height: 46,
    borderRadius: 23,
    backgroundColor: colors.accent,
    alignItems: 'center',
    justifyContent: 'center'
  },
  disabled: { opacity: 0.6 }
})
