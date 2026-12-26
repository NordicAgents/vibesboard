import type { ComponentProps } from 'react'
import { useEffect } from 'react'
import {
  Alert,
  BackHandler,
  Pressable,
  StyleSheet,
  Switch,
  Text,
  View
} from 'react-native'
import Ionicons from '@expo/vector-icons/Ionicons'
import { colors } from '../ui'

export const styles = StyleSheet.create({
  page: { padding: 18, paddingBottom: 40, gap: 14 },
  stack: { gap: 12 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  grow: { flex: 1 },
  label: { fontSize: 16, lineHeight: 22, fontWeight: '600', color: colors.ink },
  text: { fontSize: 15, lineHeight: 22, color: colors.ink },
  hint: { fontSize: 14, lineHeight: 21, color: colors.muted },
  stat: {
    fontSize: 26,
    fontWeight: '700',
    color: colors.accent,
    fontVariant: ['tabular-nums']
  },
  tag: {
    fontWeight: '700',
    color: colors.accent,
    fontSize: 12,
    letterSpacing: 1,
    textTransform: 'uppercase'
  },
  tap: { minHeight: 46, paddingVertical: 5 },
  icon: {
    width: 42,
    height: 42,
    borderRadius: 14,
    backgroundColor: colors.soft,
    justifyContent: 'center',
    alignItems: 'center'
  },
  pill: {
    paddingHorizontal: 14,
    minHeight: 44,
    justifyContent: 'center',
    borderRadius: 22,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface
  },
  selected: { backgroundColor: colors.accent, borderColor: colors.accent }
})

export function NavRow({
  icon,
  title,
  hint,
  onPress
}: {
  icon: ComponentProps<typeof Ionicons>['name']
  title: string
  hint?: string
  onPress: () => void
}) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [
        styles.row,
        styles.tap,
        pressed && { opacity: 0.62 }
      ]}
    >
      <View style={styles.icon}>
        <Ionicons name={icon} size={22} color={colors.accent} />
      </View>
      <View style={styles.grow}>
        <Text style={styles.label}>{title}</Text>
        {hint && <Text style={styles.hint}>{hint}</Text>}
      </View>
      <Ionicons name="chevron-forward" size={18} color={colors.muted} />
    </Pressable>
  )
}

export function Chip({
  active,
  label,
  onPress
}: {
  active: boolean
  label: string
  onPress: () => void
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: active }}
      accessibilityLabel={label}
      onPress={onPress}
      style={[styles.pill, active && styles.selected]}
    >
      <Text
        style={[
          styles.hint,
          { fontWeight: '600', color: active ? colors.surface : colors.ink }
        ]}
      >
        {label}
      </Text>
    </Pressable>
  )
}

export function Toggle({
  label,
  hint,
  value,
  onChange,
  disabled
}: {
  label: string
  hint?: string
  value: boolean
  onChange: (value: boolean) => void
  disabled?: boolean
}) {
  return (
    <View style={[styles.row, styles.tap]}>
      <View style={styles.grow}>
        <Text style={styles.label}>{label}</Text>
        {hint && <Text style={styles.hint}>{hint}</Text>}
      </View>
      <Switch
        accessibilityLabel={label}
        value={value}
        disabled={disabled}
        onValueChange={onChange}
        trackColor={{ true: colors.accent }}
      />
    </View>
  )
}

export function confirm(
  title: string,
  message: string,
  label: string,
  onPress: () => void,
  destructive = false
) {
  Alert.alert(title, message, [
    { text: 'Cancel', style: 'cancel' },
    { text: label, style: destructive ? 'destructive' : 'default', onPress }
  ])
}

export function Back({
  onPress,
  label
}: {
  onPress: () => void
  label: string
}) {
  useEffect(() => {
    const listener = BackHandler.addEventListener('hardwareBackPress', () => {
      onPress()
      return true
    })
    return () => listener.remove()
  }, [onPress])
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={'Back to ' + label}
      onPress={onPress}
      style={[styles.row, styles.tap]}
    >
      <Ionicons name="arrow-back" size={20} color={colors.accent} />
      <Text style={[styles.label, { color: colors.accent }]}>{label}</Text>
    </Pressable>
  )
}
