import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState
} from 'react'
import {
  Alert,
  AppState,
  Keyboard,
  Linking,
  ScrollView,
  Text,
  View
} from 'react-native'
import { hasDictation, prepareDictation, speech } from '../speech'
import { Button, colors, Feedback } from '../ui'
import { runVoice, type Step, type Submit, type VoiceMode } from './flow'

type Options = {
  draft: string
  edit: (value: string) => void
  submit: Submit
  reply?: string
  busy: boolean
  complete?: boolean
  liveActions?: boolean
}

const labels = {
  preparing: 'Preparing on-device speech…',
  listening: 'Listening… Pause to finish.',
  sending: 'Waiting for a reply…',
  reading: 'Reading aloud…'
}

// The caller owns the thread and its server session across all voice turns.
export function useVoice(options: Options) {
  const [step, setStep] = useState<Step>()
  const [error, setError] = useState('')
  const current = useRef(options)
  useLayoutEffect(() => {
    current.current = options
  })
  const task = useRef<AbortController | null>(null)
  const mounted = useRef(false)
  const stop = useCallback(() => {
    if (!task.current) return
    task.current.abort()
    task.current = null
    void speech?.stop().catch(() => {})
    if (mounted.current) setStep(undefined)
  }, [])

  useEffect(() => {
    mounted.current = true
    const state = AppState.addEventListener('change', next => {
      if (next === 'background') stop()
    })
    return () => {
      mounted.current = false
      state.remove()
      stop()
    }
  }, [stop])

  async function start(mode: VoiceMode) {
    const native = speech
    if (!native || !mounted.current || task.current || current.current.busy)
      return
    if (AppState.currentState !== 'active') return
    const controller = new AbortController()
    task.current = controller
    Keyboard.dismiss()
    setError('')
    let phase: Step | undefined
    try {
      await runVoice(mode, {
        signal: controller.signal,
        draft: current.current.draft,
        reply: current.current.reply,
        prepare: prepareDictation,
        listen: async () => {
          if (AppState.currentState === 'background') return null
          return native.listen ? native.listen() : null
        },
        speak: async text =>
          AppState.currentState === 'active' && native.speak(text),
        edit: text => current.current.edit(text),
        submit: text => current.current.submit(text),
        status: next => {
          phase = next
          setStep(next)
        }
      })
    } catch (cause) {
      // The chat itself shows delivery errors and preserves the last draft.
      if (!controller.signal.aborted && phase !== 'sending')
        setError(
          cause instanceof Error
            ? cause.message
            : 'Voice unavailable. Type your message instead.'
        )
    } finally {
      if (task.current === controller) {
        task.current = null
        setStep(undefined)
      }
    }
  }

  const confirm = () =>
    Alert.alert(
      'Start hands-free chat?',
      'Your phone will transcribe speech on device, automatically send the text to Vibesboard and read replies aloud. Nearby voices can be picked up. Messages are saved and use your quota.' +
        (options.liveActions ? ' The agent can run live actions.' : '') +
        ' Say “stop listening” during a listening turn or tap Stop. Sent requests can still finish.',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Start', onPress: () => void start('conversation') }
      ]
    )

  const canRecord = !options.complete && hasDictation
  const controls =
    speech && (step || canRecord || options.reply) ? (
      <View style={{ gap: 6, paddingHorizontal: 8, paddingVertical: 6 }}>
        {step ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <Text
              accessibilityLiveRegion="polite"
              style={{ flex: 1, color: colors.ink }}
            >
              {labels[step]}
            </Text>
            <Button label="Stop" onPress={stop} variant="danger" />
          </View>
        ) : (
          <ScrollView
            horizontal
            keyboardShouldPersistTaps="handled"
            style={{ flexGrow: 0 }}
            contentContainerStyle={{ gap: 8 }}
          >
            {canRecord && (
              <>
                <Button
                  label="Dictate"
                  variant="secondary"
                  onPress={() => void start('dictate')}
                  disabled={options.busy}
                />
                <Button
                  label="Hands-free"
                  variant="secondary"
                  onPress={confirm}
                  disabled={options.busy || !!options.draft.trim()}
                />
              </>
            )}
            {!!options.reply && (
              <Button
                label="Read aloud"
                variant="secondary"
                onPress={() => void start('read')}
                disabled={options.busy}
              />
            )}
          </ScrollView>
        )}
        {!!error && (
          <>
            <Feedback message={error} />
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <Button
                label="Settings"
                variant="secondary"
                onPress={() => void Linking.openSettings().catch(() => {})}
              />
              <Button
                label="Dismiss"
                variant="secondary"
                onPress={() => setError('')}
              />
            </View>
          </>
        )}
      </View>
    ) : null
  return { active: !!step, stop, controls }
}
