import { Text, View } from 'react-native'
import { Button, Card, Field } from '../ui'
import { Chip, styles as s, Toggle } from './controls'
import type {
  Agent,
  CollectionField,
  Events,
  NotificationConfig
} from './model'

const formats = {
  text: 'Text',
  long_text: 'Long text',
  email: 'Email',
  phone: 'Phone',
  number: 'Number',
  choice: 'Choice'
} as const
type CollectionProps = {
  mode: Agent['mode']
  fields: CollectionField[]
  mappings?: { collectionFieldId: string }[]
  onMode: (mode: Agent['mode']) => void
  onChange: (fields: CollectionField[]) => void
}

export function Collection({
  mode,
  fields,
  mappings,
  onMode,
  onChange
}: CollectionProps) {
  function append() {
    const field: CollectionField = {
      id: 'field-' + Date.now(),
      label: '',
      type: 'text',
      order: fields.length,
      required: true
    }
    onChange([...fields, field])
  }
  return (
    <Card>
      <Text style={s.label}>Agent mode</Text>
      <View style={s.wrap}>
        <Chip
          label="Answer questions"
          active={mode === 'provider'}
          onPress={() => onMode('provider')}
        />
        <Chip
          label="Collect details"
          active={mode === 'collector'}
          onPress={() => onMode('collector')}
        />
      </View>
      {mode === 'collector' && (
        <>
          <Text style={s.hint}>
            Ask for these details during the conversation.
          </Text>
          {fields.map((field, index) => {
            const mapped = mappings?.some(
              item => item.collectionFieldId === field.id
            )
            function modify(patch: Partial<CollectionField>) {
              onChange(
                fields.map(f => (f.id === field.id ? { ...f, ...patch } : f))
              )
            }
            return (
              <View key={field.id} style={s.stack}>
                <Field
                  label={'Field ' + (index + 1)}
                  maxLength={100}
                  value={field.label}
                  onChangeText={label => modify({ label })}
                />
                <View style={s.wrap}>
                  {(Object.keys(formats) as CollectionField['type'][]).map(
                    type => (
                      <Chip
                        key={type}
                        label={formats[type]}
                        active={type === field.type}
                        onPress={() => modify({ type })}
                      />
                    )
                  )}
                </View>
                {field.type === 'choice' && (
                  <Field
                    label="Choices, one per line"
                    value={field.choices?.join('\n') ?? ''}
                    multiline
                    onChangeText={value =>
                      modify({ choices: value.split('\n') })
                    }
                  />
                )}
                <Toggle
                  label="Required"
                  value={field.required}
                  onChange={required => modify({ required })}
                />
                {mapped ? (
                  <Text style={s.hint}>
                    Remove the data mapping on the web before deleting this
                    field.
                  </Text>
                ) : (
                  <Button
                    label="Remove field"
                    variant="secondary"
                    onPress={() =>
                      onChange(fields.filter(f => f.id !== field.id))
                    }
                  />
                )}
              </View>
            )
          })}
          <Button
            label="Add field"
            variant="secondary"
            disabled={fields.length >= 20}
            onPress={append}
          />
        </>
      )}
    </Card>
  )
}

const eventLabels: Record<Events, string> = {
  handoff: 'Human requested',
  agent_handoff: 'Agent transfer',
  completed: 'Completed'
}
export function AgentAlerts({
  value,
  onChange
}: {
  value: NotificationConfig
  onChange: (config: NotificationConfig) => void
}) {
  return (
    <Card>
      <Toggle
        label="Agent notifications"
        hint="Alert the workspace about conversations."
        value={value.enabled}
        onChange={enabled => onChange({ ...value, enabled })}
      />
      {value.enabled && (
        <>
          <Toggle
            label="In-app alerts"
            hint="Includes push for subscribed devices."
            value={value.inApp.enabled}
            onChange={enabled => onChange({ ...value, inApp: { enabled } })}
          />
          {(value.email.enabled || value.webhook.enabled) && (
            <Text style={s.hint}>
              These events also trigger the email or webhook channels configured
              on the web.
            </Text>
          )}
          <Text style={s.label}>Events</Text>
          <View style={s.wrap}>
            {(Object.keys(eventLabels) as Events[]).map(event => {
              const active = value.events.includes(event)
              const toggle = () =>
                onChange({
                  ...value,
                  events: active
                    ? value.events.filter(item => item !== event)
                    : [...value.events, event]
                })
              return (
                <Chip
                  key={event}
                  label={eventLabels[event]}
                  active={active}
                  onPress={toggle}
                />
              )
            })}
          </View>
        </>
      )}
    </Card>
  )
}
