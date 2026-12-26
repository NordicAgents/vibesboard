import { type ReactNode } from 'react'
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
  type TextInputProps,
  type StyleProp,
  type ViewStyle
} from 'react-native'

export const colors = {
  ink: '#152822',
  accent: '#006B55',
  muted: '#536961',
  border: '#DCE5E0',
  surface: '#FFFFFF',
  bg: '#F4F7F5',
  soft: '#DEF4EA',
  danger: '#AC3232'
}
export function Card({
  children,
  style
}: {
  children: ReactNode
  style?: StyleProp<ViewStyle>
}) {
  return <View style={[s.card, style]}>{children}</View>
}
export function Heading({ children }: { children: ReactNode }) {
  return (
    <Text accessibilityRole="header" style={s.heading}>
      {children}
    </Text>
  )
}
export function Button({
  label,
  onPress,
  variant = 'primary',
  disabled,
  busy
}: {
  label: string
  onPress: () => void
  variant?: 'primary' | 'secondary' | 'danger'
  disabled?: boolean
  busy?: boolean
}) {
  const fg = variant === 'secondary' ? colors.accent : colors.surface
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      disabled={busy || disabled}
      accessibilityState={{ disabled: busy || disabled, busy }}
      onPress={onPress}
      style={({ pressed }) => [
        s.button,
        {
          backgroundColor:
            variant === 'primary'
              ? colors.accent
              : variant === 'secondary'
                ? colors.soft
                : colors.danger,
          opacity: disabled ? 0.48 : pressed ? 0.75 : 1
        }
      ]}
    >
      {busy ? (
        <ActivityIndicator color={fg} />
      ) : (
        <Text
          style={{
            fontWeight: '700',
            fontSize: 15,
            color: fg,
            textAlign: 'center'
          }}
        >
          {label}
        </Text>
      )}
    </Pressable>
  )
}
export function Field({
  label,
  style,
  ...props
}: { label: string } & TextInputProps) {
  return (
    <View style={{ gap: 7 }}>
      <Text style={s.label}>{label}</Text>
      <TextInput
        accessibilityLabel={label}
        placeholderTextColor={colors.muted}
        selectionColor={colors.accent}
        {...props}
        style={[
          s.input,
          props.multiline && { minHeight: 100, textAlignVertical: 'top' },
          style
        ]}
      />
    </View>
  )
}
export function Feedback({
  message,
  retry
}: {
  message: string
  retry?: () => void
}) {
  return (
    <View style={{ gap: 8, paddingVertical: 8 }}>
      <Text
        accessibilityRole="alert"
        style={{ fontSize: 15, lineHeight: 21, color: colors.danger }}
      >
        {message}
      </Text>
      {retry && (
        <Button label="Try again" variant="secondary" onPress={retry} />
      )}
    </View>
  )
}
const s = StyleSheet.create({
  card: {
    padding: 16,
    gap: 13,
    borderRadius: 18,
    borderColor: colors.border,
    borderWidth: 1,
    backgroundColor: colors.surface
  },
  heading: {
    color: colors.ink,
    fontSize: 28,
    fontWeight: '700',
    letterSpacing: -0.85
  },
  button: {
    paddingHorizontal: 16,
    paddingVertical: 12,
    minHeight: 46,
    borderRadius: 13,
    justifyContent: 'center',
    alignItems: 'center'
  },
  label: { fontSize: 14, fontWeight: '600', color: colors.ink },
  input: {
    fontSize: 16,
    minHeight: 48,
    paddingHorizontal: 13,
    paddingVertical: 12,
    borderRadius: 12,
    color: colors.ink,
    borderColor: colors.border,
    borderWidth: 1,
    backgroundColor: colors.surface
  }
})
