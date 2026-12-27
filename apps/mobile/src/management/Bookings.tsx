import { useState } from 'react'
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Linking,
  Text,
  View
} from 'react-native'
import { useQuery } from '@tanstack/react-query'
import { Button, Card, Feedback, Field, Heading, colors } from '../ui'
import {
  type Scope,
  meetingUrl,
  appointmentTime,
  contactUrl,
  wallTime
} from './model'
import { Back, Chip, NavRow, styles as s } from './controls'

type Enquiry = {
  id: string
  tenantId: string
  guestName: string
  guestCount?: number
  guestPhone: string
  guestEmail: string
  resourceName: string
  notes?: string
  timezone: string
  startDatetime: string
  endDatetime: string
  createdAt: string
}

function Contact({ value, kind }: { value: string; kind: 'email' | 'phone' }) {
  const url = contactUrl(kind, value)
  if (!url)
    return (
      <Text selectable style={s.text}>
        {value}
      </Text>
    )
  return (
    <Button
      variant="secondary"
      label={kind === 'phone' ? 'Call guest' : 'Email guest'}
      onPress={() =>
        void Linking.openURL(url).catch(() =>
          Alert.alert(
            'No compatible app',
            'You can copy the contact details above.'
          )
        )
      }
    />
  )
}

function Enquiries({ api, tenantId }: Pick<Scope, 'api' | 'tenantId'>) {
  const [search, setSearch] = useState('')
  const [selected, setSelected] = useState<string>()
  const query = useQuery({
    queryKey: ['management', tenantId, 'bookings'],
    queryFn: ({ signal }) =>
      api<{ enquiries: Enquiry[] }>(
        '/api/booking-enquiries?tenant_id=' + encodeURIComponent(tenantId),
        { signal }
      )
  })
  if (query.isPending) return <ActivityIndicator color={colors.accent} />
  if (query.isError)
    return (
      <Feedback
        message={query.error.message}
        retry={() => void query.refetch()}
      />
    )
  const all = query.data.enquiries.filter(row => row.tenantId === tenantId)
  const detail = all.find(row => row.id === selected)
  const rows = all.filter(row =>
    [row.guestName, row.guestPhone, row.guestEmail, row.resourceName]
      .join(' ')
      .toLocaleLowerCase()
      .includes(search.trim().toLocaleLowerCase())
  )
  return (
    <FlatList
      key={detail?.id || 'all'}
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={s.page}
      refreshing={query.isRefetching}
      onRefresh={() => void query.refetch()}
      keyExtractor={item => item.id}
      data={detail ? [] : rows}
      ListHeaderComponent={
        detail ? (
          <View style={s.stack}>
            <Back label="Bookings" onPress={() => setSelected(undefined)} />
            <Heading>{detail.resourceName}</Heading>
            <Card style={s.stack}>
              <Text style={s.tag}>Requested dates</Text>
              <Text style={s.label}>
                {wallTime(detail.startDatetime)}
                {'\n'}to {wallTime(detail.endDatetime)}
              </Text>
              <Text style={s.hint}>{detail.timezone}</Text>
              {detail.guestCount != null && (
                <Text style={s.text}>Guests · {detail.guestCount}</Text>
              )}
              {!!detail.notes && (
                <Text selectable style={s.text}>
                  {detail.notes}
                </Text>
              )}
            </Card>
            <Card style={s.stack}>
              <Text style={s.tag}>Contact</Text>
              <Text style={s.label}>{detail.guestName}</Text>
              {!!detail.guestPhone && (
                <Text selectable style={s.text}>
                  {detail.guestPhone}
                </Text>
              )}
              {!!detail.guestEmail && (
                <Text selectable style={s.text}>
                  {detail.guestEmail}
                </Text>
              )}
              {contactUrl('phone', detail.guestPhone) && (
                <Contact value={detail.guestPhone} kind="phone" />
              )}
              {contactUrl('email', detail.guestEmail) && (
                <Contact value={detail.guestEmail} kind="email" />
              )}
            </Card>
            <Text style={s.hint}>
              Received {new Date(detail.createdAt).toLocaleString()}
            </Text>
          </View>
        ) : (
          <View style={s.stack}>
            <Text style={s.hint}>
              Recent enquiries · {all.length}
              {all.length === 100 ? ' most recent' : ''}
            </Text>
            <Field
              label="Search enquiries"
              placeholder="Guest or resource"
              value={search}
              onChangeText={setSearch}
              autoCorrect={false}
            />
          </View>
        )
      }
      ListEmptyComponent={
        detail ? undefined : (
          <Card>
            <Text style={s.hint}>
              {all.length
                ? 'No matching enquiries.'
                : 'New booking enquiries will appear here.'}
            </Text>
          </Card>
        )
      }
      renderItem={({ item }) => (
        <Card style={s.stack}>
          <Text style={s.tag}>{item.resourceName}</Text>
          <NavRow
            icon="calendar-outline"
            title={item.guestName}
            hint={wallTime(item.startDatetime) + ' · ' + item.timezone}
            onPress={() => setSelected(item.id)}
          />
        </Card>
      )}
    />
  )
}

type Appointment = {
  id: string
  title: string
  startTime: string
  endTime: string
  timezone: string
  attendeeName: string
  attendeeEmail: string
  description: string | null
  meetLink: string | null
  status: string
}

function Appointments({ api, tenantId }: Pick<Scope, 'api' | 'tenantId'>) {
  const query = useQuery({
    queryKey: ['management', tenantId, 'appointments'],
    queryFn: ({ signal }) =>
      api<{ bookings: Appointment[] }>(
        '/api/mobile/v1/bookings?tenant_id=' + encodeURIComponent(tenantId),
        { signal }
      ),
    refetchInterval: 60000
  })
  if (query.isPending) return <ActivityIndicator color={colors.accent} />
  if (query.isError)
    return (
      <View style={s.page}>
        <Feedback
          message={query.error.message}
          retry={() => void query.refetch()}
        />
      </View>
    )
  return (
    <FlatList
      contentContainerStyle={s.page}
      refreshing={query.isRefetching}
      onRefresh={() => void query.refetch()}
      data={query.data.bookings}
      keyExtractor={item => item.id}
      ListEmptyComponent={
        <Card>
          <Text style={s.hint}>No upcoming appointments.</Text>
        </Card>
      }
      renderItem={({ item }) => {
        const url = meetingUrl(item.meetLink)
        return (
          <Card>
            <Text style={s.tag}>{item.status}</Text>
            <Text style={s.label}>{item.title}</Text>
            <Text style={s.text}>
              {appointmentTime(item.startTime, item.timezone)}
              {'\n'}to {appointmentTime(item.endTime, item.timezone)}
            </Text>
            <Text style={s.hint}>{item.timezone}</Text>
            <Text selectable style={s.text}>
              {item.attendeeName} · {item.attendeeEmail}
            </Text>
            {!!item.description && (
              <Text style={s.hint}>{item.description}</Text>
            )}
            {!!url && (
              <Button
                label="Join Google Meet"
                onPress={() =>
                  void Linking.openURL(url).catch(() =>
                    Alert.alert('Unable to open meeting')
                  )
                }
              />
            )}
            {contactUrl('email', item.attendeeEmail) && (
              <Contact kind="email" value={item.attendeeEmail} />
            )}
          </Card>
        )
      }}
    />
  )
}

export function BookingsScreen(props: Pick<Scope, 'api' | 'tenantId'>) {
  const [upcoming, setUpcoming] = useState(false)
  return (
    <View style={s.grow}>
      <View style={[s.stack, { paddingHorizontal: 18, paddingTop: 18 }]}>
        <Heading>Bookings</Heading>
        <View style={s.wrap}>
          <Chip
            label="Enquiries"
            active={!upcoming}
            onPress={() => setUpcoming(false)}
          />
          <Chip
            label="Upcoming"
            active={upcoming}
            onPress={() => setUpcoming(true)}
          />
        </View>
      </View>
      {upcoming ? <Appointments {...props} /> : <Enquiries {...props} />}
    </View>
  )
}
