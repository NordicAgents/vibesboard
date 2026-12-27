import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  ActivityIndicator,
  Alert,
  AppState,
  BackHandler,
  KeyboardAvoidingView,
  Linking,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  View
} from 'react-native'
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context'
import Ionicons from '@expo/vector-icons/Ionicons'
import * as Notifications from 'expo-notifications'
import {
  focusManager,
  QueryClient,
  QueryClientProvider,
  useQuery,
  useQueryClient
} from '@tanstack/react-query'
import {
  ApiError,
  createApi,
  validTarget,
  type Api,
  type Session,
  type Workspace
} from './api'
import { Join } from './settings/Join'
import { Account } from './settings/Account'
import { Connections } from './settings/Connections'
import { clearSession, restore, transport,updateLocalName } from './session'
import { Button, Card, colors, Feedback, Heading } from './ui'
import { Login } from './Login'
import { Alerts, useAlertSync } from './Alerts'
import { Home } from './Home'
import { Inbox } from './inbox'
import { AgentsScreen, BookingsScreen, WorkspaceScreen } from './management'

const tabs = [
  ['Home', 'home-outline', 'home'],
  ['Inbox', 'chatbubbles-outline', 'chatbubbles'],
  ['Agents', 'sparkles-outline', 'sparkles'],
  ['Bookings', 'calendar-outline', 'calendar'],
  ['More', 'menu-outline', 'menu']
] as const
type Tab = (typeof tabs)[number][0] | 'Activity'
type Destination = {
  tab: Tab
  tenantId: string
  agentId?: string
  conversationId?: string
}
type Directory = {
  agents: { id: string; name: string; totalResponseCount: number }[]
}

function newClient() {
  return new QueryClient({
    defaultOptions: {
      queries: {
        retry: (n, error) =>
          n < 1 && !(error instanceof ApiError && error.status < 500),
        staleTime: 15000,
        gcTime: 120000
      }
    }
  })
}

export function App() {
  const [session, setSession] = useState<Session | null>()
  const [unreadable, failed] = useState(false)
  useEffect(() => {
    void restore()
      .then(setSession)
      .catch(() => failed(true))
    const state = AppState.addEventListener('change', next =>
      focusManager.setFocused(next === 'active')
    )
    return () => state.remove()
  }, [])
  const reset = useCallback(() => {
    setSession(null)
    failed(false)
    void clearSession().catch(() =>
      Alert.alert(
        'Could not clear local session',
        'Sign out again before sharing this device.'
      )
    )
    void Notifications.dismissAllNotificationsAsync().catch(() => {})
    Notifications.clearLastNotificationResponse()
  }, [])
  return (
    <SafeAreaProvider>
      <StatusBar barStyle="dark-content" />
      <SafeAreaView style={s.container}>
        {unreadable ? (
          <View style={s.center}>
            <Feedback message="Could not restore your saved sign-in." />
            <Button label="Clear session" onPress={reset} />
          </View>
        ) : session === undefined ? (
          <View style={s.center}>
            <ActivityIndicator color={colors.accent} />
          </View>
        ) : session ? (
          <SignedIn session={session} reset={reset} />
        ) : (
          <Login signedIn={setSession} />
        )}
      </SafeAreaView>
    </SafeAreaProvider>
  )
}

function SignedIn({ session, reset }: { session: Session; reset: () => void }) {
  const [client] = useState(newClient)
  const active = useRef(true)
  const api = useMemo(
    () =>
      createApi(
        session.server,
        session.token,
        () => {
          if (active.current) {
            active.current = false
            reset()
          }
        },
        transport
      ),
    [session, reset]
  )
  useEffect(() => {
    active.current = true
    return () => {
      active.current = false
    }
  }, [])
  useEffect(() => () => client.clear(), [client])
  return (
    <QueryClientProvider client={client}>
      <WorkspacePicker api={api} session={session} reset={reset} />
    </QueryClientProvider>
  )
}

function WorkspacePicker({
  session,
  api,
  reset
}: {
  session: Session
  api: Api
  reset: () => void
}) {
  const [route, go] = useState<Destination>({ tab: 'Home', tenantId: '' })
  const [selecting, pick] = useState(false)
  const [loggingOut, signingOut] = useState(false)
  const query = useQuery({
    queryKey: ['workspaces'],
    queryFn: ({ signal }) =>
      api<{ workspaces: Workspace[] }>('/api/mobile/v1/workspaces', { signal }),
    refetchOnWindowFocus: 'always'
  })
  const workspaces = query.data?.workspaces
  const current =
    workspaces?.find(w => w.id === route.tenantId) || workspaces?.[0]
  const notification = Notifications.useLastNotificationResponse()
  useEffect(() => {
    if (!workspaces || !notification) return
    const target = validTarget(
      notification.notification.request.content.data ?? {},
      session,
      workspaces
    )
    Notifications.clearLastNotificationResponse()
    if (target) {
      pick(false)
      go({ ...target, tab: 'Inbox' })
    }
  }, [notification, workspaces, session])
  const logout = async () => {
    signingOut(true)
    try {
      await api('/api/auth/sign-out', { method: 'POST', body: '{}' })
    } catch {
      Alert.alert(
        'Signed out locally',
        'The server could not confirm revocation. Your session may still receive alerts until it expires.'
      )
    } finally {
      reset()
    }
  }
  function opened(tenantId:string){
    pick(false)
    go({tenantId,tab:'Home'})
    void query.refetch()
  }
  if (query.isPending)
    return (
      <View style={s.center}>
        <ActivityIndicator color={colors.accent} />
      </View>
    )
  if (query.isError || !current || !workspaces)
    return (
      <View style={s.center}>
        <Feedback
          message={
            query.error?.message ||
            'No active workspaces. Ask your team administrator for access.'
          }
          retry={() => void query.refetch()}
        />
        {!query.isError&&<Join api={api} server={session.server} opened={opened}/>}
        <Button
          label="Sign out"
          variant="secondary"
          onPress={() => void logout()}
          busy={loggingOut}
        />
      </View>
    )
  const destination =
    route.tenantId === current.id
      ? route
      : { tenantId: current.id, tab: 'Home' as const }
  return (
    <>
      <Workspace
        key={current.id + ':' + current.role}
        workspace={current}
        session={session}
        api={api}
        route={destination}
        go={go}
        switcher={() => {
          pick(true)
          void query.refetch()
        }}
        logout={() => void logout()}
        loggingOut={loggingOut}
        reset={reset}
      />
      <Modal
        visible={selecting}
        animationType="slide"
        presentationStyle="pageSheet"
        onRequestClose={() => pick(false)}
      >
        <SafeAreaView style={s.container}>
          <ScrollView contentContainerStyle={s.page}>
            <Heading>Workspaces</Heading>
            <Text style={s.hint}>{session.user.email}</Text>
            <Card>
              {workspaces.map(w => (
                <Pressable
                  key={w.id}
                  accessibilityRole="button"
                  accessibilityState={{ selected: w.id === current.id }}
                  style={s.row}
                  onPress={() => {
                    pick(false)
                    if (w.id !== current.id) go({ tenantId: w.id, tab: 'Home' })
                  }}
                >
                  <View style={s.avatar}>
                    <Text style={s.title}>
                      {w.name.charAt(0).toUpperCase()}
                    </Text>
                  </View>
                  <View style={s.flex}>
                    <Text style={s.title}>{w.name}</Text>
                    <Text style={s.hint}>
                      {w.isPersonal ? 'Personal' : w.slug}
                    </Text>
                  </View>
                  {w.id === current.id && (
                    <Ionicons
                      name="checkmark-circle"
                      size={24}
                      color={colors.accent}
                    />
                  )}
                </Pressable>
              ))}
            </Card>
            <Join api={api} server={session.server} opened={opened}/>
            <Button
              label="Done"
              variant="secondary"
              onPress={() => pick(false)}
            />
          </ScrollView>
        </SafeAreaView>
      </Modal>
    </>
  )
}

interface WorkspaceProps {
  workspace: Workspace
  session: Session
  api: Api
  route: Destination
  go: (to: Destination) => void
  switcher: () => void
  logout: () => void
  loggingOut: boolean
  reset:()=>void
}

function Workspace({
  workspace,
  session,
  api,
  route,
  go,
  switcher,
  logout,
  reset,
  loggingOut
}: WorkspaceProps) {
  // Each workspace has its own cache lifetime, including pending mutations.
  const [client] = useState(newClient)
  useEffect(() => () => client.clear(), [client])
  return (
    <QueryClientProvider client={client}>
      <Screens
        {...{
          workspace,
          session,
          api,
          route,
          go,
          switcher,
          logout,
          reset,
          loggingOut
        }}
      />
    </QueryClientProvider>
  )
}

function Screens({
  workspace,
  session,
  api,
  route,
  go,
  switcher,
  logout,
  reset,
  loggingOut
}: WorkspaceProps) {
  const { tab } = route
  const [name,setName]=useState(session.user.name)
  const viewer={...session,user:{...session.user,name}}
  const { id: tenantId, role, isPersonal } = workspace
  const scope = { api, tenantId, userId: session.user.id, role, isPersonal }
  const client = useQueryClient()
  const open = (next: Tab) => go({ tenantId, tab: next })
  const chat = (agentId: string, conversationId?: string) => {
    void client.invalidateQueries({ queryKey: ['directory', tenantId] })
    go({ tab: 'Inbox', tenantId, agentId, conversationId })
  }
  useAlertSync(api, tenantId)
  const directory = useQuery({
    queryKey: ['directory', tenantId],
    enabled: tab === 'Home' || tab === 'Activity' || tab === 'Inbox',
    queryFn: ({ signal }) =>
      api<Directory>(
        '/api/mobile/v1/agents?tenant_id=' + encodeURIComponent(tenantId),
        { signal }
      )
  })
  const count = useQuery({
    queryKey: ['alerts', tenantId, 'count'],
    refetchInterval: 45000,
    queryFn: ({ signal }) =>
      api<{ count: number }>(
        '/api/notifications/count?tenant_id=' + encodeURIComponent(tenantId),
        { signal }
      )
  })
  const unread = count.data?.count ?? 0
  useEffect(() => {
    const back = BackHandler.addEventListener('hardwareBackPress', () => {
      if (tab === 'Home') return false
      go({ tenantId, tab: 'Home' })
      return true
    })
    return () => back.remove()
  }, [tab, go, tenantId])
  return (
    <KeyboardAvoidingView
      style={s.flex}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <View style={s.header}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={'Switch workspace, ' + workspace.name}
          style={[s.row, s.flex]}
          onPress={switcher}
        >
          <View style={s.avatar}>
            <Text style={s.title}>
              {workspace.name.charAt(0).toUpperCase()}
            </Text>
          </View>
          <Text numberOfLines={1} style={[s.title, { flexShrink: 1 }]}>
            {workspace.name}
          </Text>
          <Ionicons name="chevron-down" color={colors.muted} size={16} />
        </Pressable>
        <Pressable
          style={s.bell}
          accessibilityRole="button"
          accessibilityLabel={'Activity, ' + unread + ' unread'}
          onPress={() => open(tab === 'Activity' ? 'Home' : 'Activity')}
        >
          <Ionicons
            name={tab === 'Activity' ? 'close' : 'notifications-outline'}
            color={colors.ink}
            size={23}
          />
          {unread > 0 && tab !== 'Activity' && <View style={s.dot} />}
        </Pressable>
      </View>
      <View style={s.flex}>
        {tab === 'More' ? (
          <ScrollView
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={s.page}
          >
            <Heading>More</Heading>
            <Card>
              <Text style={s.title}>
                {name || session.user.email}
              </Text>
              {!!name && (
                <Text selectable style={s.hint}>
                  {session.user.email}
                </Text>
              )}
              <Text selectable style={s.hint}>
                {session.server}
              </Text>
              <Button
                label="Switch workspace"
                variant="secondary"
                onPress={switcher}
              />
            </Card>
            <Connections {...scope} server={session.server} slug={workspace.slug}/>
            <WorkspaceScreen {...scope} />
            <Account api={api} session={viewer} reset={reset} rename={async value=>{await updateLocalName(session,value);setName(value)}}/>
            <Alerts api={api} tenantId={tenantId} />
            <Button
              variant="secondary"
              label="Privacy policy"
              onPress={() =>
                void Linking.openURL(session.server + '/privacy-policy')
              }
            />
            <Button
              variant="danger"
              label="Sign out"
              onPress={logout}
              busy={loggingOut}
            />
          </ScrollView>
        ) : tab === 'Agents' ? (
          <AgentsScreen {...scope} onChat={chat} />
        ) : tab === 'Bookings' ? (
          <BookingsScreen api={api} tenantId={tenantId} />
        ) : directory.isPending ? (
          <View style={s.center}>
            <ActivityIndicator color={colors.accent} />
          </View>
        ) : directory.isError ? (
          <View style={s.center}>
            <Feedback
              message={directory.error.message}
              retry={() => void directory.refetch()}
            />
          </View>
        ) : tab === 'Inbox' ? (
          <Inbox
            api={api}
            tenantId={tenantId}
            agents={directory.data.agents}
            initialAgentId={route.agentId}
            initialConversationId={route.conversationId}
          />
        ) : (
          <Home
            key={tab}
            api={api}
            tenantId={tenantId}
            agents={directory.data.agents}
            chat={chat}
            conversation={chat}
            open={open}
            activityOnly={tab === 'Activity'}
          />
        )}
      </View>
      <View style={s.tabs}>
        {tabs.map(([name, icon, activeIcon]) => {
          const active = tab === name
          return (
            <Pressable
              key={name}
              testID={'tab-' + name}
              accessibilityLabel={name}
              accessibilityRole="tab"
              accessibilityState={{ selected: active }}
              style={s.tab}
              onPress={() => open(name)}
            >
              <View
                style={[s.icon, active && { backgroundColor: colors.soft }]}
              >
                <Ionicons
                  name={active ? activeIcon : icon}
                  size={21}
                  color={active ? colors.accent : colors.muted}
                />
              </View>
              <Text
                numberOfLines={1}
                adjustsFontSizeToFit
                style={{
                  fontWeight: active ? '700' : '500',
                  fontSize: 12,
                  color: active ? colors.accent : colors.muted
                }}
              >
                {name}
              </Text>
            </Pressable>
          )
        })}
      </View>
    </KeyboardAvoidingView>
  )
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.bg },
  flex: { flex: 1 },
  page: { padding: 19, gap: 16, paddingBottom: 40 },
  center: { flex: 1, justifyContent: 'center', padding: 24, gap: 14 },
  header: {
    paddingLeft: 18,
    paddingRight: 12,
    paddingVertical: 6,
    flexDirection: 'row',
    alignItems: 'center'
  },
  row: { minHeight: 46, alignItems: 'center', flexDirection: 'row', gap: 10 },
  avatar: {
    width: 36,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 12,
    backgroundColor: colors.soft
  },
  title: {
    fontWeight: '700',
    fontSize: 17,
    color: colors.ink,
    letterSpacing: -0.3
  },
  hint: { fontSize: 14, lineHeight: 20, color: colors.muted },
  bell: {
    alignItems: 'center',
    justifyContent: 'center',
    width: 46,
    height: 46
  },
  dot: {
    position: 'absolute',
    top: 9,
    right: 10,
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: '#DC633D',
    borderWidth: 1.5,
    borderColor: colors.bg
  },
  tabs: {
    flexDirection: 'row',
    borderTopWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    paddingVertical: 6,
    backgroundColor: colors.surface
  },
  tab: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
    minHeight: 54
  },
  icon: {
    width: 48,
    height: 30,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center'
  }
})
