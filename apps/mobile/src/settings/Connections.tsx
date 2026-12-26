import { useRef, useState } from 'react'
import { Linking, Text, View } from 'react-native'
import { useQueryClient } from '@tanstack/react-query'
import { Button, Card, Feedback, Field } from '../ui'
import { Chip, styles as s } from '../management/controls'
import { isAdmin, type Scope } from '../management/model'
import {
  browserLink,
  connectChannel,
  connectionServices,
  type Channel,
  type Service
} from './onboarding'

type Props = Scope & { server: string; slug: string }

export function Connections(props: Props) {
  const { server, slug, tenantId, role, userId } = props
  const [expanded, setExpanded] = useState(false)
  const [error, setError] = useState('')

  async function open(service: Service) {
    setError('')
    try {
      await Linking.openURL(browserLink(server, service, tenantId, userId))
    } catch {
      setError('Could not open the browser. Try again.')
    }
  }

  return (
    <Card>
      <Button
        label={
          expanded ? 'Hide connections and tools' : 'Connections and tools'
        }
        variant="secondary"
        onPress={() => setExpanded(!expanded)}
      />
      {expanded && (
        <>
          <Text style={s.hint}>
            Continue in your browser with the same account and confirm the
            workspace ({slug}). Return here when finished.
          </Text>
          {connectionServices(role).map(([service, label]) => (
            <Button
              key={service}
              label={label}
              variant="secondary"
              onPress={() => void open(service)}
            />
          ))}
          {!!error && <Feedback message={error} />}
          {isAdmin(role) && <MetaSetup key={tenantId} {...props} />}
        </>
      )}
    </Card>
  )
}

function MetaSetup({ api, tenantId, server, slug }: Props) {
  const client = useQueryClient()
  const [channel, choose] = useState<Channel>()
  const [byoa, setByoa] = useState(false)
  const [fields, edit] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  const [error, fail] = useState('')
  const [success, confirm] = useState('')
  const lock = useRef(false)

  function reset(next?: Channel, ownApp = false) {
    if (lock.current) return
    edit({})
    fail('')
    confirm('')
    choose(next)
    setByoa(ownApp)
  }

  async function submit() {
    if (!channel || lock.current) return
    lock.current = true
    setBusy(true)
    fail('')
    try {
      await connectChannel(api, tenantId, channel, byoa, fields)
      edit({})
      choose(undefined)
      confirm('Account connected. Open Inbox to view it.')
      void client.invalidateQueries({
        queryKey: ['inbox', tenantId, 'accounts', channel]
      })
    } catch (e) {
      fail(e instanceof Error ? e.message : 'Could not connect this account.')
    } finally {
      lock.current = false
      setBusy(false)
    }
  }

  function field(key: string, label: string, secret = false) {
    return (
      <Field
        label={label}
        value={fields[key] ?? ''}
        editable={!busy}
        secureTextEntry={secret}
        autoCapitalize="none"
        autoCorrect={false}
        autoComplete="off"
        keyboardType={secret ? 'default' : 'number-pad'}
        onChangeText={(value) => edit((prev) => ({ ...prev, [key]: value }))}
      />
    )
  }

  return (
    <>
      <Text style={s.tag}>Connect with a Meta access token</Text>
      <View style={s.wrap}>
        <Chip
          label="WhatsApp"
          active={channel === 'whatsapp'}
          onPress={() => reset('whatsapp')}
        />
        <Chip
          label="Instagram"
          active={channel === 'instagram'}
          onPress={() => reset('instagram')}
        />
      </View>
      {!!success && <Text style={s.hint}>{success}</Text>}
      {channel && (
        <>
          <Text style={s.hint}>
            Credentials will be sent to {server} for {slug}.
          </Text>
          <View style={s.wrap}>
            <Chip
              label="Access token"
              active={!byoa}
              onPress={() => byoa && reset(channel)}
            />
            <Chip
              label="My Meta app"
              active={byoa}
              onPress={() => !byoa && reset(channel, true)}
            />
          </View>
          {field(
            'account',
            channel === 'whatsapp' ? 'WhatsApp Business Account ID' : 'Page ID'
          )}
          {field('accessToken', 'Access token', true)}
          {byoa && (
            <>
              {field('metaAppId', 'Meta app ID')}
              {field('metaAppSecret', 'Meta app secret', true)}
              {field('webhookVerifyToken', 'Webhook verification token', true)}
            </>
          )}
          {!!error && <Feedback message={error} />}
          <Button
            label="Connect account"
            busy={busy}
            onPress={() => void submit()}
          />
          <Button
            label="Cancel"
            disabled={busy}
            variant="secondary"
            onPress={() => reset()}
          />
        </>
      )}
    </>
  )
}
