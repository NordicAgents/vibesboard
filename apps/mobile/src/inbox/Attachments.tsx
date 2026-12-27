import { useEffect, useRef, useState } from 'react'
import {
  ActivityIndicator,
  Alert,
  AppState,
  Image,
  Keyboard,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View
} from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { requireOptionalNativeModule } from 'expo'
import { File, Paths } from 'expo-file-system'
import * as Documents from 'expo-document-picker'
import * as Photos from 'expo-image-picker'
import Ionicons from '@expo/vector-icons/Ionicons'
import { Button, Feedback, colors } from '../ui'
import type { Api } from '../api'
import type { Channel } from './model'
import { allowedTypes, attachment, download, upload } from './media'

const viewer = requireOptionalNativeModule<{
  show: (bytes: Uint8Array, extension: string) => Promise<void>
  close: () => Promise<void>
}>('VibesboardPreview')

export function MediaLink({
  api,
  path,
  id,
  kind,
  outgoing
}: {
  api: Api
  path: string
  id: string
  kind: string
  outgoing: boolean
}) {
  const [busy, setBusy] = useState(false)
  const ref = useRef<AbortController | null>(null)
  useEffect(
    () => () => {
      ref.current?.abort()
      ref.current = null
    },
    []
  )
  async function open() {
    if (ref.current) return
    if (!viewer) {
      Alert.alert('Install a native build to open attachments.')
      return
    }
    const controller = new AbortController()
    ref.current = controller
    setBusy(true)
    try {
      const file = await download(api, path, id, controller.signal)
      if (!controller.signal.aborted && AppState.currentState === 'active')
        await viewer.show(file.bytes, file.extension)
    } catch (error) {
      if (!controller.signal.aborted)
        Alert.alert(
          'Attachment unavailable',
          error instanceof Error
            ? error.message
            : 'Check your connection or try a different file format.'
        )
    } finally {
      if (ref.current === controller) {
        setBusy(false)
        ref.current = null
      }
    }
  }
  const color = outgoing ? colors.surface : colors.accent
  const title = ['audio', 'video', 'document', 'image'].includes(kind)
    ? kind
    : 'attachment'
  return (
    <Pressable
      style={s.link}
      accessibilityRole="button"
      disabled={busy}
      onPress={() => void open()}
    >
      {busy ? (
        <ActivityIndicator color={color} />
      ) : (
        <Ionicons name="open-outline" size={20} color={color} />
      )}
      <Text style={{ color, fontSize: 16, fontWeight: '700' }}>
        {'Open ' + title}
      </Text>
    </Pressable>
  )
}

interface Selection {
  file: File
  type: string
  extension: string
  name: string
}
type Choice = 'camera' | 'library' | 'files'

function cleanup(file?: File) {
  // Delete only the app's cache copy. Never modify an original asset.
  try {
    if (
      file &&
      file.uri.startsWith(Paths.cache.uri.replace(/\/$/, '') + '/') &&
      file.exists
    )
      file.delete()
  } catch {
    // The OS may already have reclaimed this item.
  }
}

async function pick(
  channel: Channel,
  choice: Choice
): Promise<Selection | undefined> {
  let file: File
  let name: string
  let supplied: string | undefined
  if (choice === 'files') {
    const result = await Documents.getDocumentAsync({
      type: [...allowedTypes(channel), 'audio/x-m4a', 'audio/m4a'],
      copyToCacheDirectory: true,
      multiple: false
    })
    if (result.canceled) return
    const asset = result.assets[0]
    file = new File(asset.uri)
    supplied = asset.mimeType
    name = asset.name
  } else {
    if (
      choice === 'camera' &&
      !(await Photos.requestCameraPermissionsAsync()).granted
    )
      throw new Error(
        'Allow camera access in your phone settings to take a photo.'
      )
    const result =
      choice === 'camera'
        ? await Photos.launchCameraAsync({
            mediaTypes: ['images'],
            quality: 0.8
          })
        : await Photos.launchImageLibraryAsync({
            mediaTypes: ['images', 'videos'],
            quality: 0.8,
            preferredAssetRepresentationMode:
              Photos.UIImagePickerPreferredAssetRepresentationMode.Compatible
          })
    if (result.canceled) return
    const asset = result.assets[0]
    file = new File(asset.uri)
    supplied = asset.mimeType
    name = asset.fileName || file.name
  }
  try {
    const mime =
      file.type && file.type !== 'application/octet-stream'
        ? file.type
        : supplied
    const result = attachment(channel, mime || '', file.size)
    return { file, name, ...result }
  } catch (error) {
    cleanup(file)
    throw error
  }
}

export function AttachButton({
  api,
  path,
  channel,
  title,
  disabled,
  refresh
}: {
  api: Api
  path: string
  channel: Channel
  title: string
  disabled: boolean
  refresh: () => void
}) {
  const [visible, show] = useState(false)
  const [selected, select] = useState<Selection>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const lock = useRef(false)
  const mounted = useRef(true)
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])
  useEffect(() => () => cleanup(selected?.file), [selected])
  function close() {
    if (lock.current) return
    show(false)
    select(undefined)
    setError('')
  }
  async function run(action: () => Promise<void>) {
    if (lock.current) return
    lock.current = true
    setBusy(true)
    setError('')
    try {
      await action()
    } catch (error) {
      if (mounted.current)
        setError(
          error instanceof Error ? error.message : 'Could not use this file.'
        )
    } finally {
      lock.current = false
      if (mounted.current) setBusy(false)
    }
  }
  function choose(choice: Choice) {
    void run(async () => {
      const result = await pick(channel, choice)
      if (mounted.current) select(result)
      else cleanup(result?.file)
    })
  }
  function send(file: Selection) {
    void run(async () => {
      const data = await file.file.arrayBuffer()
      if (!mounted.current) return
      try {
        await upload(api, path, channel, file.type, data)
        show(false)
        select(undefined)
      } finally {
        refresh()
      }
    })
  }
  return (
    <>
      <Pressable
        style={s.icon}
        accessibilityLabel="Attach file"
        accessibilityRole="button"
        disabled={disabled}
        onPress={() => {
          Keyboard.dismiss()
          show(true)
        }}
      >
        <Ionicons
          name="attach"
          color={disabled ? colors.muted : colors.accent}
          size={26}
        />
      </Pressable>
      <Modal
        visible={visible}
        onRequestClose={close}
        animationType="slide"
        presentationStyle="pageSheet"
      >
        <SafeAreaView style={s.sheet}>
          <ScrollView contentContainerStyle={s.content}>
            <Text style={s.heading}>Send an attachment</Text>
            <Text style={s.body}>To {title}</Text>
            {selected ? (
              <>
                {selected.type.startsWith('image/') && (
                  <Image
                    source={{ uri: selected.file.uri }}
                    resizeMode="contain"
                    style={s.photo}
                  />
                )}
                <Text style={s.body} numberOfLines={3}>
                  {selected.name} ·{' '}
                  {(selected.file.size / 1_000_000).toFixed(2)} MB
                </Text>
                <Text style={s.hint}>
                  The file will be sent separately. Any text draft stays in the
                  composer.
                </Text>
                {!!viewer && !selected.type.startsWith('image/') && (
                  <Button
                    variant="secondary"
                    disabled={busy}
                    label="Preview file"
                    onPress={() =>
                      void run(async () => {
                        const bytes = await selected.file.bytes()
                        if (mounted.current)
                          await viewer.show(bytes, selected.extension)
                      })
                    }
                  />
                )}
                <Button
                  label="Send attachment"
                  busy={busy}
                  disabled={disabled}
                  onPress={() => send(selected)}
                />
                <Button
                  label="Choose another file"
                  variant="secondary"
                  disabled={busy}
                  onPress={() => {
                    select(undefined)
                    setError('')
                  }}
                />
              </>
            ) : (
              <>
                <Text style={s.hint}>
                  JPEG or PNG up to 5 MB. MP4 video, MP3, AAC or M4A audio
                  {channel === 'whatsapp' ? ', Ogg Opus or PDF' : ''} up to 16
                  MB.
                </Text>
                <Button
                  label="Photo or video"
                  disabled={busy}
                  onPress={() => choose('library')}
                />
                <Button
                  label="Take a photo"
                  variant="secondary"
                  disabled={busy}
                  onPress={() => choose('camera')}
                />
                <Button
                  label="Choose a file"
                  variant="secondary"
                  disabled={busy}
                  onPress={() => choose('files')}
                />
              </>
            )}
            {!!error && <Feedback message={error} />}
            <Button
              label="Cancel"
              variant="secondary"
              disabled={busy}
              onPress={close}
            />
          </ScrollView>
        </SafeAreaView>
      </Modal>
    </>
  )
}

export function useClosePreview() {
  useEffect(
    () => () => {
      void viewer?.close().catch(() => {})
    },
    []
  )
}

const s = StyleSheet.create({
  link: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 8 },
  icon: {
    height: 46,
    width: 42,
    alignItems: 'center',
    justifyContent: 'center'
  },
  sheet: { flex: 1, backgroundColor: colors.surface },
  content: { padding: 22, gap: 14 },
  heading: { fontSize: 24, fontWeight: '700', color: colors.ink },
  body: { fontSize: 16, color: colors.ink, lineHeight: 22 },
  hint: { fontSize: 15, color: colors.muted, lineHeight: 21 },
  photo: {
    height: 230,
    width: '100%',
    borderRadius: 18,
    backgroundColor: colors.bg
  }
})
