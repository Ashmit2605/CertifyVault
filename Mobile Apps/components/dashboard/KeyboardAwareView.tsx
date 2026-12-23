import { useRef, useState, type ComponentRef, type ReactNode } from 'react'
import { KeyboardAvoidingView, StyleSheet, View } from 'react-native'

/**
 * Keeps its content above the keyboard. Expo's Android apps are edge-to-edge,
 * so the window no longer shrinks when the keyboard opens. The view measures
 * its own position because KeyboardAvoidingView does not know about the
 * dashboard header above it.
 */
export function KeyboardAwareView({ children }: { children: ReactNode }) {
  const ref = useRef<ComponentRef<typeof View>>(null)
  const [top, setTop] = useState(0)
  return (
    <View ref={ref} style={s.fill} onLayout={() => ref.current?.measureInWindow((_x, y) => setTop(y))}>
      <KeyboardAvoidingView style={s.fill} behavior="padding" keyboardVerticalOffset={top}>
        {children}
      </KeyboardAvoidingView>
    </View>
  )
}

const s = StyleSheet.create({ fill: { flex: 1 } })
