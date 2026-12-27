import { Resources } from './Resources'
import { useState } from 'react'
import { ActivityIndicator, ScrollView, Text, View } from 'react-native'
import { useMutation, useQuery } from '@tanstack/react-query'
import { Button, Card, Feedback, Field, Heading, colors } from '../ui'
import {
  bookingPayload,
  type BookingConfig,
  initialSchedule,
  json,
  schedulePayload,
  type Agent,
  type Schedule,
  type Scope
} from './model'
import { Back, Chip, styles as s, Toggle } from './controls'

type Calendar = { id: string; name: string; email?: string; status: string }
type Props = { scope: Scope; agent: Agent; back: () => void; saved: () => void }
export function Scheduling({
  agent,
  scope: { api, tenantId },
  back,
  saved
}: Props) {
  const [initial] = useState(() => agent.schedulingConfig ?? initialSchedule())
  const [config, setConfig] = useState(initial)
  const [original] = useState<BookingConfig>(
    () => agent.bookingConfig ?? { enabled: false, resources: [] }
  )
  const [booking, setBooking] = useState(original)

  const [minutes, setMinutes] = useState(String(config.defaultDurationMinutes))
  const [buffer, setBuffer] = useState(String(config.bufferMinutes))
  const set = (patch: Partial<Schedule>) =>
    setConfig(current => ({ ...current, ...patch }))
  const calendars = useQuery({
    queryKey: ['management', tenantId, 'calendars'],
    queryFn: ({ signal }) =>
      api<{ connections: Calendar[] }>(
        '/api/scheduling/connections?tenant_id=' + encodeURIComponent(tenantId),
        { signal }
      )
  })
  const active =
    calendars.data?.connections.filter(item => item.status === 'active') ?? []

  const dirty =
    config !== initial ||
    minutes !== String(initial.defaultDurationMinutes) ||
    buffer !== String(initial.bufferMinutes)
  const save = useMutation({
    mutationFn: () => {
      if (
        dirty &&
        config.enabled &&
        !active.some(c => c.id === config.calendarConnectionId)
      )
        throw new Error('Choose an active calendar connection.')

      const schedulingConfig = dirty
        ? schedulePayload(config, minutes, buffer)
        : undefined
      const bookingConfig =
        booking !== original
          ? bookingPayload(
              booking,
              active.map(c => c.id)
            )
          : undefined

      return api(
        '/api/agents/' + encodeURIComponent(agent.id),
        json('PATCH', { schedulingConfig, bookingConfig })
      )
    },
    onSuccess: saved
  })
  return (
    <ScrollView
      contentContainerStyle={s.page}
      keyboardShouldPersistTaps="handled"
    >
      <Back label={agent.name} onPress={back} />
      <Heading>Scheduling</Heading>
      {calendars.isPending ? (
        <ActivityIndicator color={colors.accent} />
      ) : calendars.isError ? (
        <Feedback
          message={calendars.error.message}
          retry={() => void calendars.refetch()}
        />
      ) : (
        <>
          <Card>
            <Toggle
              label="Book appointments"
              hint="Let this agent schedule meetings."
              value={config.enabled}
              onChange={enabled => set({ enabled })}
            />
            {!active.length && (
              <Text style={s.hint}>
                Connect an active calendar in Vibesboard on the web to enable
                scheduling.
              </Text>
            )}
            {config.enabled &&
              active.map(c => (
                <Chip
                  key={c.id}
                  label={c.name || c.email || 'Google Calendar'}
                  active={config.calendarConnectionId === c.id}
                  onPress={() => set({ calendarConnectionId: c.id })}
                />
              ))}
          </Card>
          {config.enabled && (
            <>
              <Card>
                <Text style={s.label}>Available days</Text>
                <View style={s.wrap}>
                  {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map(
                    (day, index) => {
                      const selected = config.availableDays.includes(index)
                      return (
                        <Chip
                          key={day}
                          label={day}
                          active={selected}
                          onPress={() =>
                            set({
                              availableDays: selected
                                ? config.availableDays.filter(d => d !== index)
                                : [...config.availableDays, index]
                            })
                          }
                        />
                      )
                    }
                  )}
                </View>
                <View style={s.row}>
                  {(['start', 'end'] as const).map(key => (
                    <View key={key} style={s.grow}>
                      <Field
                        label={key === 'start' ? 'From' : 'Until'}
                        placeholder="HH:MM"
                        value={config.availableHours[key]}
                        maxLength={5}
                        onChangeText={value =>
                          set({
                            availableHours: {
                              ...config.availableHours,
                              [key]: value
                            }
                          })
                        }
                      />
                    </View>
                  ))}
                </View>
                <Field
                  label="Time zone"
                  value={config.timezone}
                  placeholder="Asia/Kolkata"
                  autoCorrect={false}
                  autoCapitalize="none"
                  onChangeText={timezone => set({ timezone })}
                />
              </Card>
              <Card>
                <Field
                  label="Duration in minutes"
                  value={minutes}
                  keyboardType="number-pad"
                  onChangeText={setMinutes}
                />
                <Field
                  label="Buffer in minutes"
                  value={buffer}
                  keyboardType="number-pad"
                  onChangeText={setBuffer}
                />
                <Field
                  label="Meeting title template"
                  maxLength={200}
                  value={config.meetingTitleTemplate}
                  onChangeText={meetingTitleTemplate =>
                    set({ meetingTitleTemplate })
                  }
                />
                <Toggle
                  label="Create Google Meet links"
                  value={config.createMeetLink}
                  onChange={createMeetLink => set({ createMeetLink })}
                />
              </Card>
            </>
          )}

          <Resources
            api={api}
            tenantId={tenantId}
            config={booking}
            update={setBooking}
            connections={active}
          />
          {save.error && <Feedback message={save.error.message} />}
          <Button
            label="Save scheduling"
            disabled={!dirty && booking === original}
            busy={save.isPending}
            onPress={() => save.mutate()}
          />
        </>
      )}
    </ScrollView>
  )
}
