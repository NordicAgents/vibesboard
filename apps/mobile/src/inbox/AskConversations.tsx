import { useRef, useState } from 'react'
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  ScrollView,
  Text,
  View
} from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { useMutation } from '@tanstack/react-query'
import { Button, Card, colors, Feedback, Field } from '../ui'
import type { Api } from '../api'
import type { Agent } from './model'
import { ask } from './insights'
import { useVoice } from '../voice'

export function Insights({ api, agent }: { api: Api; agent: Agent }) {
  const [visible, show] = useState(false)
  const [question, edit] = useState('')
  const [turns, save] = useState<Awaited<ReturnType<typeof ask>>[]>([])
  const scroll = useRef<React.ComponentRef<typeof ScrollView>>(null)
  const action = useMutation({
    mutationFn: (text: string) =>
      ask(api, agent.id, text, turns.at(-1)?.sessionId),
    retry: false,
    onSuccess: reply => {
      save(rows => [...rows, reply])
      edit('')
    }
  })
  const voice = useVoice({
    draft: question,
    edit,
    reply: turns.at(-1)?.answer,
    busy: action.isPending,
    submit: text => action.mutateAsync(text)
  })
  function close() {
    voice.stop()
    show(false)
  }
  const disabled = action.isPending || voice.active
  return (
    <>
      <Button
        label="Ask AI"
        variant="secondary"
        onPress={() => show(true)}
      />
      <Modal visible={visible} animationType="slide" onRequestClose={close}>
        <SafeAreaView style={{ flex: 1, backgroundColor: colors.bg }}>
          <KeyboardAvoidingView
            style={{ flex: 1, gap: 13, padding: 18 }}
            behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          >
            <View
              style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}
            >
              <Text
                numberOfLines={2}
                style={{
                  flex: 1,
                  fontSize: 19,
                  fontWeight: '700',
                  color: colors.ink
                }}
              >
                {agent.name}
              </Text>
              <Button variant="secondary" label="Done" onPress={close} />
            </View>
            <ScrollView
              ref={scroll}
              style={{ flex: 1 }}
              contentContainerStyle={{ gap: 12 }}
              keyboardShouldPersistTaps="handled"
              onContentSizeChange={() => scroll.current?.scrollToEnd()}
            >
              <Text style={{ color: colors.muted, lineHeight: 21 }}>
                Ask AI about visitor conversations. Answers use matching
                excerpts and may miss recent messages. Questions are saved and
                use your workspace quota.
              </Text>
              {turns.length === 0 &&
                [
                  ['Summarize chats', 'Summarize the main topics in visitor chats with examples.'],
                  ['Find follow-ups', 'Which visitors need a follow-up and why?'],
                  ['Compare answers', 'Compare visitor answers and highlight differences.']
                ].map(([label, q]) => (
                  <Button
                    key={q}
                    label={label}
                    variant="secondary"
                    disabled={disabled}
                    onPress={() => edit(q)}
                  />
                ))}
              {turns.map((turn, i) => (
                <Card key={i}>
                  <Text
                    style={{
                      color: colors.accent,
                      fontSize: 16,
                      fontWeight: '600'
                    }}
                  >
                    {turn.question}
                  </Text>
                  <Text
                    selectable
                    style={{ color: colors.ink, fontSize: 16, lineHeight: 23 }}
                  >
                    {turn.answer}
                  </Text>
                </Card>
              ))}
            </ScrollView>
            {action.error && <Feedback message={action.error.message} />}
            {voice.controls}
            <Field
              label="Your question"
              placeholder={turns.length ? 'Ask a follow-up…' : 'Ask about your visitor conversations…'}
              value={question}
              onChangeText={edit}
              maxLength={2000}
              editable={!disabled}
              onSubmitEditing={() => {
                if (question.trim() && !disabled) action.mutate(question)
              }}
            />
            <Button
              label="Send"
              onPress={() => action.mutate(question)}
              busy={action.isPending}
              disabled={!question.trim() || voice.active}
            />
          </KeyboardAvoidingView>
        </SafeAreaView>
      </Modal>
    </>
  )
}
