import { useEffect } from 'react'
import { Linking, Platform, Text } from 'react-native'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import Constants from 'expo-constants'
import * as Notifications from 'expo-notifications'
import { Button, Card, Feedback, colors } from './ui'
import type { Api } from './api'

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: false,
    shouldSetBadge: false
  })
})

type Preferences = { enabled: boolean; available: boolean }
const projectId =
  Constants.easConfig?.projectId ?? Constants.expoConfig?.extra?.eas?.projectId

async function requestToken(requestPermission: boolean) {
  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync('activity', {
      name: 'Agent activity',
      importance: Notifications.AndroidImportance.HIGH
    })
  }
  let permissions = await Notifications.getPermissionsAsync()
  if (!permissions.granted && requestPermission)
    permissions = await Notifications.requestPermissionsAsync()
  if (!permissions.granted)
    throw new Error('Allow Vibesboard notifications in your phone settings.')
  return (await Notifications.getExpoPushTokenAsync({ projectId })).data
}

export function Alerts({ api, tenantId }: { api: Api; tenantId: string }) {
  const client = useQueryClient()
  const path = '/api/mobile/v1/push?tenant_id=' + encodeURIComponent(tenantId)
  const queryKey = ['push', tenantId]
  const state = useQuery({
    queryKey,
    queryFn: () => api<Preferences>(path),
    retry: false
  })
  const save = useMutation({
    mutationFn: async (enable: boolean) =>
      enable
        ? api<Preferences>(path, {
            method: 'PUT',
            body: JSON.stringify({ token: await requestToken(true) })
          })
        : api<Preferences>(path, { method: 'DELETE' }),
    onSuccess: result => client.setQueryData(queryKey, result)
  })
  const enabled = !!state.data?.enabled
  const available = !!state.data?.available && !!projectId
  const error = save.error || state.error
  return (
    <Card>
      <Text style={{ fontSize: 18, fontWeight: '700', color: colors.ink }}>
        Push notifications
      </Text>
      <Text style={{ fontSize: 15, lineHeight: 21, color: colors.muted }}>
        {available
          ? 'Get alerts on this phone for agent events enabled in this workspace. Expo receives your device token, server address and account, workspace and conversation IDs. Message text stays out of the notification.'
          : state.isPending
            ? 'Checking availability…'
            : 'Push is unavailable for this build or server. You can still view activity in the app.'}
      </Text>
      {(enabled || available) && (
        <Button
          variant={enabled ? 'secondary' : 'primary'}
          label={enabled ? 'Turn off alerts' : 'Turn on alerts'}
          busy={save.isPending}
          onPress={() => save.mutate(!enabled)}
        />
      )}
      {error && (
        <Feedback message={error.message} retry={() => void state.refetch()} />
      )}
      {save.error && (
        <Button
          variant="secondary"
          label="Phone settings"
          onPress={() => void Linking.openSettings()}
        />
      )}
    </Card>
  )
}

export function useAlertSync(api: Api, tenantId: string) {
  const client = useQueryClient()
  useEffect(() => {
    const received = Notifications.addNotificationReceivedListener(() => {
      void client.invalidateQueries({ queryKey: ['alerts', tenantId] })
    })
    return () => received.remove()
  }, [client, tenantId])
  useEffect(() => {
    if (!projectId) return
    let stopped = false
    const path = '/api/mobile/v1/push?tenant_id=' + encodeURIComponent(tenantId)
    async function sync() {
      const state = await api<Preferences>(path)
      if (stopped || !state.enabled || !state.available) return
      const token = await requestToken(false)
      if (!stopped)
        await api(path, { method: 'PATCH', body: JSON.stringify({ token }) })
    }
    const refresh = () =>
      void sync().catch(() => {
        /* Opt-in remains manageable in More. */
      })
    refresh()
    const tokenChange = Notifications.addPushTokenListener(refresh)
    return () => {
      stopped = true
      tokenChange.remove()
    }
  }, [api, tenantId])
}
