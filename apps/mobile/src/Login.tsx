import { useEffect, useRef, useState } from 'react'
import {
  ActivityIndicator,
  Image,
  Keyboard,
  KeyboardAvoidingView,
  Linking,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View
} from 'react-native'
import Ionicons from '@expo/vector-icons/Ionicons'
import {
  ApiError,
  clientId,
  createApi,
  pollLogin,
  serverOrigin,
  type Grant,
  type Session
} from './api'
import { credentials, readMode, type AuthSettings } from './settings/auth-mode'
import { Registration, type Entry } from './settings/Registration'
import { connect, transport } from './session'
import { Button, Card, colors, Feedback, Field, Heading } from './ui'

const defaultServer =
  process.env.EXPO_PUBLIC_SERVER_URL || 'https://www.vibesboard.com'

function initialServer() {
  try {
    return serverOrigin(defaultServer)
  } catch {
    return ''
  }
}

function wait(ms: number, signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', cancel)
      resolve()
    }, ms)
    function cancel() {
      clearTimeout(timer)
      reject(new Error('Sign-in cancelled'))
    }
    if (signal.aborted) cancel()
    else signal.addEventListener('abort', cancel, { once: true })
  })
}

// The device grant reports normal "pending" and "slow_down" states as HTTP
// errors. Preserve their JSON body while keeping the same origin and transport.
async function exchange(server: string, body: object, signal: AbortSignal) {
  const controller = new AbortController()
  const abort = () => controller.abort()
  if (signal.aborted) abort()
  signal.addEventListener('abort', abort)
  const timeout = setTimeout(abort, 30000)
  try {
    const response = await transport(server + '/api/auth/device/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'omit',
      redirect: 'error',
      body: JSON.stringify(body),
      signal: controller.signal
    })
    const result = await response.json()
    if (response.ok && typeof result?.access_token === 'string')
      return { access_token: result.access_token }
    return { error: result?.error }
  } finally {
    signal.removeEventListener('abort', abort)
    clearTimeout(timeout)
  }
}

type Stage = 'email' | 'browser' | 'connecting'

export function Login({ signedIn }: { signedIn: (session: Session) => void }) {
  const [server, setServer] = useState(initialServer)
  const [address, setAddress] = useState(defaultServer)
  const [editing, setEditing] = useState(!server)
  const [entry, setEntry] = useState<Entry>()
  function showEntry(mode?: Entry) {
    setEntry(mode)
    setPassword('')
    setError('')
  }
  const [settings, setSettings] = useState<AuthSettings>()
  const [retry, setRetry] = useState(0)
  const [sent, setSent] = useState(false)
  const [otp, setOtp] = useState('')
  const [remaining, setRemaining] = useState(0)
  const useCode = settings?.mode === 'otp'
  useEffect(() => {
    if (!remaining) return
    const id = setTimeout(() => setRemaining(remaining - 1), 1000)
    return () => clearTimeout(id)
  }, [remaining])
  useEffect(() => {
    if (!server || editing) return
    const task = new AbortController()
    setSettings(undefined)
    setError('')
    const api = createApi(server, '', () => {}, transport)
    api('/api/auth/mode', { signal: task.signal })
      .then(readMode)
      .then(value => {
        if (!task.signal.aborted) setSettings(value)
      })
      .catch(() => {
        if (!task.signal.aborted)
          setError(
            'Could not load sign-in options. Check the server address and version.'
          )
      })
    return () => task.abort()
  }, [server, editing, retry])
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [code, setCode] = useState('')
  const [error, setError] = useState('')
  const [stage, setStage] = useState<Stage | null>(null)
  const active = useRef<AbortController | null>(null)
  const busy = stage !== null

  useEffect(
    () => () => {
      active.current?.abort()
      active.current = null
    },
    []
  )

  function cancel() {
    active.current?.abort()
    active.current = null
    setStage(null)
    setError('')
    setCode('')
  }

  function changeServer() {
    try {
      const next = serverOrigin(address)
      if (next !== server) {
        setEmail('')
        setPassword('')
      }
      setServer(next)
      setEditing(false)
      setError('')
    } catch {
      setError(
        'Use the HTTPS address of your Vibesboard server without a path or credentials.'
      )
    }
  }

  function open(path: string) {
    void Linking.openURL(server + path).catch(() =>
      setError('Could not open your browser. Check your browser settings.')
    )
  }

  async function login(method: 'email' | 'browser', resend = false) {
    if (active.current || editing || !server || !settings) return
    Keyboard.dismiss()
    const task = new AbortController()
    active.current = task
    const signal = task.signal
    setStage(method)
    setError('')
    const api = createApi(server, '', () => {}, transport)
    try {
      let token: string
      if (method === 'email') {
        if (useCode && (!sent || resend)) {
          await api('/api/auth/email-otp/send-verification-otp', {
            method: 'POST',
            signal,
            body: JSON.stringify({
              email: email.trim().toLowerCase(),
              type: 'sign-in'
            })
          })
          if (!signal.aborted) {
            setSent(true)
            setRemaining(30)
            setOtp('')
          }
          return
        }
        const result = await api<{ token: string }>(
          useCode ? '/api/auth/sign-in/email-otp' : '/api/auth/sign-in/email',
          {
            method: 'POST',
            signal,
            body: JSON.stringify(
              credentials(settings.mode, email, useCode ? otp : password)
            )
          }
        )
        token = result.token
      } else {
        setPassword('')
        const grant = await api<Grant>('/api/auth/device/code', {
          method: 'POST',
          signal,
          body: JSON.stringify({ client_id: clientId })
        })
        if (signal.aborted) return
        if (
          typeof grant?.device_code !== 'string' ||
          !grant.device_code ||
          typeof grant.user_code !== 'string' ||
          !/^[A-Z0-9]{8}$/i.test(grant.user_code.replace(/-/g, '')) ||
          !Number.isFinite(grant.expires_in) ||
          grant.expires_in <= 0 ||
          !Number.isFinite(grant.interval)
        ) {
          throw new Error('This server does not support mobile sign-in.')
        }
        setCode(grant.user_code)
        token = await pollLogin(
          grant,
          payload => exchange(server, payload, signal),
          ms => wait(ms, signal)
        )
      }
      if (signal.aborted) return
      if (typeof token !== 'string' || !token)
        throw new Error('Your server did not return a session. Try again.')
      setStage('connecting')
      setCode('')
      const session = await connect(server, token)
      if (!signal.aborted) signedIn(session)
    } catch (err) {
      if (signal.aborted) return
      if (err instanceof ApiError && err.status === 401)
        setError(
          useCode
            ? 'Check the code or request a new one.'
            : 'Check your email address and password.'
        )
      else if (
        err instanceof Error &&
        (err instanceof ApiError || err.name === 'Error')
      )
        setError(err.message)
      else
        setError('Could not sign in. Check your connection and server address.')
    } finally {
      if (active.current === task) {
        active.current = null
        setStage(null)
        setCode('')
      }
    }
  }

  return (
    <KeyboardAvoidingView
      style={s.screen}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <ScrollView
        contentContainerStyle={s.container}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
      >
        <View style={s.body}>
          <View style={s.brand}>
            <Image
              source={require('../assets/icon.png')}
              style={s.icon}
              accessible={false}
            />
            <Text style={s.wordmark}>vibesboard</Text>
          </View>
          <Card style={s.card}>
            <Heading>
              {entry
                ? entry === 'signup'
                  ? 'Create your account'
                  : entry === 'recover'
                    ? 'Reset your password'
                    : 'Verify your email'
                : editing
                  ? 'Choose a server'
                  : stage === 'browser'
                    ? 'Connect your phone'
                    : useCode
                      ? 'Welcome to Vibesboard'
                      : 'Welcome back'}
            </Heading>
            {entry ? (
              <Registration
                server={server}
                mode={entry}
                email={email}
                setEmail={setEmail}
                done={() => showEntry()}
              />
            ) : editing ? (
              <>
                <Text style={s.hint}>
                  Use the address provided by your workspace administrator. Only
                  choose a server you trust. It will receive your sign-in
                  details.
                </Text>
                <Field
                  label="Server address"
                  value={address}
                  onChangeText={setAddress}
                  autoComplete="off"
                  keyboardType="url"
                  autoCapitalize="none"
                  autoCorrect={false}
                  placeholder="https://www.vibesboard.com"
                  returnKeyType="done"
                  onSubmitEditing={changeServer}
                />
                {!!error && <Feedback message={error} />}
                <Button
                  label="Use server"
                  onPress={changeServer}
                  disabled={!address.trim()}
                />
                {!!server && (
                  <Button
                    variant="secondary"
                    label="Cancel"
                    onPress={() => {
                      setError('')
                      setEditing(false)
                    }}
                  />
                )}
              </>
            ) : (
              <>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={'Server ' + server + '. Change server'}
                  disabled={busy}
                  style={s.server}
                  onPress={() => {
                    setAddress(server)
                    setPassword('')
                    setError('')
                    setSettings(undefined)
                    setOtp('')
                    setSent(false)
                    setRemaining(0)
                    setEditing(true)
                  }}
                >
                  <Ionicons
                    name="server-outline"
                    size={17}
                    color={colors.muted}
                  />
                  <Text style={s.host}>
                    {server.replace(/^https:\/\//, '')}
                  </Text>
                  {!busy && <Text style={s.link}>Change</Text>}
                </Pressable>
                {!settings ? (
                  error ? (
                    <>
                      <Feedback message={error} />
                      <Button
                        label="Try again"
                        onPress={() => setRetry(retry + 1)}
                      />
                    </>
                  ) : (
                    <ActivityIndicator color={colors.accent} />
                  )
                ) : stage === 'browser' ? (
                  <>
                    {code ? (
                      <>
                        <Text style={s.hint}>
                          Press and hold to copy your code. Open the browser,
                          sign in, then enter this code to approve your phone.
                        </Text>
                        <Text
                          selectable
                          accessibilityLabel={
                            'Device code ' + code.split('').join(' ')
                          }
                          style={s.code}
                        >
                          {code}
                        </Text>
                        <Button
                          label="Open browser"
                          onPress={() => open('/mobile-access')}
                        />
                        <View style={s.status}>
                          <ActivityIndicator color={colors.accent} />
                          <Text accessibilityLiveRegion="polite" style={s.hint}>
                            Waiting for approval…
                          </Text>
                        </View>
                      </>
                    ) : (
                      <ActivityIndicator
                        accessibilityLabel="Requesting code"
                        color={colors.accent}
                      />
                    )}
                    {!!error && <Feedback message={error} />}
                    <Button
                      label="Cancel"
                      variant="secondary"
                      onPress={cancel}
                    />
                  </>
                ) : (
                  <>
                    <Field
                      testID="login-email"
                      label="Email"
                      value={email}
                      onChangeText={setEmail}
                      editable={!busy && !sent}
                      placeholder="you@company.com"
                      keyboardType="email-address"
                      autoCorrect={false}
                      autoComplete="username"
                      autoCapitalize="none"
                      textContentType="username"
                    />
                    {useCode ? (
                      <>
                        {sent && (
                          <>
                            <Text style={s.hint}>
                              Enter the code from your email. It expires in 10
                              minutes.
                            </Text>
                            <Field
                              key="otp"
                              label="Six-digit code"
                              testID="login-otp"
                              keyboardType="number-pad"
                              autoComplete={
                                Platform.OS === 'android'
                                  ? 'sms-otp'
                                  : 'one-time-code'
                              }
                              textContentType="oneTimeCode"
                              autoFocus
                              value={otp}
                              editable={!busy}
                              onChangeText={v =>
                                setOtp(v.replace(/\D/g, '').slice(0, 6))
                              }
                            />
                          </>
                        )}
                        {!!error && <Feedback message={error} />}
                        <Button
                          label={sent ? 'Verify and continue' : 'Continue'}
                          busy={busy}
                          disabled={!email.trim() || (sent && otp.length !== 6)}
                          onPress={() => void login('email')}
                        />
                        {sent && (
                          <>
                            <Button
                              variant="secondary"
                              label={
                                remaining
                                  ? 'Resend in ' + remaining + 's'
                                  : 'Resend code'
                              }
                              disabled={busy || remaining > 0}
                              onPress={() => void login('email', true)}
                            />
                            <Button
                              variant="secondary"
                              label="Change email"
                              disabled={busy}
                              onPress={() => {
                                setSent(false)
                                setOtp('')
                                setError('')
                              }}
                            />
                          </>
                        )}
                      </>
                    ) : (
                      <>
                        <Field
                          testID="login-password"
                          label="Password"
                          value={password}
                          onChangeText={setPassword}
                          editable={!busy}
                          autoComplete="current-password"
                          textContentType="password"
                          secureTextEntry
                          returnKeyType="go"
                          onSubmitEditing={() => {
                            if (email.trim() && password) void login('email')
                          }}
                        />
                        {settings.emailDelivery && (
                          <Pressable
                            accessibilityRole="link"
                            style={s.forgot}
                            disabled={busy}
                            onPress={() => showEntry('recover')}
                          >
                            <Text style={s.link}>Forgot password?</Text>
                          </Pressable>
                        )}
                        {!!error && <Feedback message={error} />}
                        <Button
                          label="Sign in"
                          onPress={() => void login('email')}
                          busy={busy}
                          disabled={!email.trim() || !password}
                        />
                        {settings.emailDelivery ? (
                          <>
                            <Button
                              label="Create account"
                              variant="secondary"
                              disabled={busy}
                              onPress={() => showEntry('signup')}
                            />
                            <Pressable
                              style={s.legal}
                              accessibilityRole="button"
                              disabled={busy}
                              onPress={() => showEntry('verify')}
                            >
                              <Text style={s.link}>
                                Resend verification email
                              </Text>
                            </Pressable>
                          </>
                        ) : (
                          <Text style={s.hint}>
                            Ask the administrator to create your account or
                            reset your password.
                          </Text>
                        )}
                        <View style={s.divider}>
                          <View style={s.rule} />
                          <Text style={s.hint}>or</Text>
                          <View style={s.rule} />
                        </View>
                        <Button
                          label="Continue in browser"
                          variant="secondary"
                          disabled={busy}
                          onPress={() => void login('browser')}
                        />
                        <Text style={[s.hint, s.center]}>
                          Use an existing browser session.
                        </Text>
                      </>
                    )}
                  </>
                )}
              </>
            )}
          </Card>
          {!editing && (
            <View style={s.footer}>
              <Pressable
                accessibilityRole="link"
                style={s.legal}
                onPress={() => open('/privacy-policy')}
              >
                <Text style={s.link}>Privacy policy</Text>
              </Pressable>
              <Pressable
                accessibilityRole="link"
                style={s.legal}
                onPress={() => open('/terms-of-service')}
              >
                <Text style={s.link}>Terms of service</Text>
              </Pressable>
            </View>
          )}
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  )
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  container: {
    flexGrow: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 18,
    paddingVertical: 26
  },
  body: { width: '100%', maxWidth: 440, gap: 14 },
  brand: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    marginBottom: 8
  },
  icon: { width: 46, height: 46, borderRadius: 13 },
  wordmark: {
    fontSize: 28,
    fontWeight: '700',
    color: colors.ink,
    letterSpacing: -1.2
  },
  card: { gap: 14, padding: 21, borderRadius: 22 },
  server: {
    minHeight: 44,
    borderRadius: 11,
    backgroundColor: colors.bg,
    paddingHorizontal: 12,
    paddingVertical: 9,
    gap: 9,
    flexDirection: 'row',
    alignItems: 'center'
  },
  host: { flex: 1, color: colors.ink, fontWeight: '500', fontSize: 14 },
  link: { fontSize: 14, fontWeight: '600', color: colors.accent },
  forgot: {
    alignSelf: 'flex-end',
    justifyContent: 'center',
    minHeight: 44,
    marginVertical: -10
  },
  hint: { color: colors.muted, fontSize: 14, lineHeight: 20 },
  center: { textAlign: 'center' },
  status: {
    flexDirection: 'row',
    gap: 10,
    justifyContent: 'center',
    alignItems: 'center'
  },
  code: {
    backgroundColor: colors.bg,
    borderRadius: 13,
    paddingVertical: 15,
    textAlign: 'center',
    fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
    fontWeight: '700',
    color: colors.ink,
    fontSize: 24,
    letterSpacing: 2
  },
  divider: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  rule: { height: 1, flex: 1, backgroundColor: colors.border },
  footer: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 16
  },
  legal: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 5 }
})
