import { useState } from 'react'
import { ActivityIndicator, Text, View } from 'react-native'
import { useQuery } from '@tanstack/react-query'
import { Button, Card, Feedback, Field, colors } from '../ui'
import { type BookingConfig, type Resource, type Scope } from './model'
import { Chip, styles as s, Toggle } from './controls'

type Props = Pick<Scope, 'tenantId' | 'api'> & {
  config: BookingConfig
  update: (next: BookingConfig) => void
  connections: { id: string; name: string; email?: string }[]
}
export function Resources({
  tenantId,
  api,
  config,
  update,
  connections
}: Props) {
  const [account, setAccount] = useState('')
  const calendars = useQuery({
    enabled: !!account && config.enabled,
    queryKey: ['management', tenantId, 'calendars', account],
    queryFn: ({ signal }) =>
      api<{ calendars: { id: string; summary: string }[] }>(
        '/api/scheduling/connections/' +
          encodeURIComponent(account) +
          '/calendars?tenant_id=' +
          encodeURIComponent(tenantId),
        { signal }
      )
  })
  const patch = (p: Partial<BookingConfig>) => update({ ...config, ...p })
  const set = (row: Resource, p: Partial<Resource>) =>
    patch({
      resources: config.resources.map(r =>
        r.id === row.id ? { ...r, ...p } : r
      )
    })
  const add = (id: string, summary: string) => {
    patch({
      resources: [
        ...config.resources,
        {
          id: 'room-' + Date.now(),
          name: summary.slice(0, 100),
          calendarId: id,
          calendarName: summary,
          calendarConnectionId: account,
          timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
        }
      ]
    })
    setAccount('')
  }
  return (
    <Card>
      <Toggle
        label="Resource bookings"
        hint="Manage availability for rooms, rentals and other resources."
        value={config.enabled}
        onChange={enabled => patch({ enabled })}
      />
      {config.enabled && (
        <>
          <View style={s.wrap}>
            <Chip
              label="Enquiries"
              active={config.mode !== 'direct'}
              onPress={() => patch({ mode: 'enquiry' })}
            />
            <Chip
              label="Direct booking"
              active={config.mode === 'direct'}
              onPress={() => patch({ mode: 'direct' })}
            />
          </View>
          {config.mode === 'direct' && (
            <>
              <Text style={s.hint}>
                The agent can create calendar events without your approval.
              </Text>
              <Toggle
                label="All-day events"
                value={config.eventTimeMode !== 'timed'}
                onChange={value =>
                  patch({ eventTimeMode: value ? 'all-day' : 'timed' })
                }
              />
              <Toggle
                label="Prevent overlapping events"
                value={config.overlapProtection !== false}
                onChange={overlapProtection => patch({ overlapProtection })}
              />
            </>
          )}
          {config.resources.map(row => (
            <View style={s.stack} key={row.id}>
              <Text style={s.tag}>{row.calendarName}</Text>
              <Field
                label="Resource name"
                value={row.name}
                maxLength={100}
                onChangeText={name => set(row, { name })}
              />
              <Field
                label="Time zone"
                value={row.timezone}
                autoCapitalize="none"
                autoCorrect={false}
                onChangeText={timezone => set(row, { timezone })}
              />
              <Button
                label="Remove resource"
                variant="secondary"
                onPress={() =>
                  patch({
                    resources: config.resources.filter(r => r.id !== row.id)
                  })
                }
              />
            </View>
          ))}
          {!!connections.length && (
            <Text style={s.label}>Add a calendar as a resource</Text>
          )}
          {connections.map(c => (
            <Chip
              key={c.id}
              label={c.name || c.email || 'Google Calendar'}
              active={account === c.id}
              onPress={() => setAccount(c.id === account ? '' : c.id)}
            />
          ))}
          {!!account && (
            <>
              {calendars.isPending && (
                <ActivityIndicator color={colors.accent} />
              )}
              {calendars.error && (
                <Feedback
                  message={calendars.error.message}
                  retry={() => void calendars.refetch()}
                />
              )}
              {calendars.data?.calendars.length === 0 && (
                <Text style={s.hint}>No writable calendars found.</Text>
              )}
              {calendars.data?.calendars.map(c => (
                <Button
                  key={c.id}
                  variant="secondary"
                  label={'Add ' + c.summary}
                  disabled={config.resources.some(r => r.calendarId === c.id)}
                  onPress={() => add(c.id, c.summary)}
                />
              ))}
            </>
          )}
        </>
      )}
    </Card>
  )
}
