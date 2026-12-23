import type { ComponentProps } from 'react'
// eslint-disable-next-line no-restricted-imports -- this is the wrapper the rule points to
import { Pressable as NativePressable } from 'react-native'

/**
 * React Native's Pressable, opted out of NativeWind.
 *
 * NativeWind 4 wraps Pressable and treats `style` as a plain object, so a
 * function style (`style={({ pressed }) => [...]}`) becomes `{}`: rows collapse
 * into columns and buttons lose their background, size and border. Always use
 * this one with function styles. It does not support `className`.
 */
export function Pressable(props: ComponentProps<typeof NativePressable>) {
  return <NativePressable {...props} cssInterop={false} />
}
