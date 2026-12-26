import { requireOptionalNativeModule } from 'expo'
import { PermissionsAndroid, Platform } from 'react-native'

type Speech = {
  /** Returns false if playback was stopped or interrupted. */
  speak: (text: string) => Promise<boolean>
  stop: () => Promise<void>
  prepare?: () => Promise<void>
  listen?: () => Promise<string | null>
}

// Expo Go and older native builds can still run the rest of the app.
export const speech = requireOptionalNativeModule<Speech>('VibesboardSpeech')
export const hasDictation = Boolean(
  speech?.listen &&
  speech?.prepare &&
  (Platform.OS === 'ios' ||
    (Platform.OS === 'android' && Number(Platform.Version) >= 31))
)

export async function prepareDictation() {
  if (!hasDictation || !speech?.prepare)
    throw new Error(
      'On-device speech is unavailable. Type your message instead.'
    )
  await speech.prepare()
  if (Platform.OS === 'android') {
    const permission = PermissionsAndroid.PERMISSIONS.RECORD_AUDIO
    if (await PermissionsAndroid.check(permission)) return
    if (
      (await PermissionsAndroid.request(permission)) !==
      PermissionsAndroid.RESULTS.GRANTED
    )
      throw new Error(
        'Allow microphone access in Settings or type your message.'
      )
  }
}
