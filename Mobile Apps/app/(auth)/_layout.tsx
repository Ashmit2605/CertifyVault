import { Stack } from 'expo-router'

/** Public auth screens. Each screen handles an existing session itself. */
export default function AuthLayout() {
  return (
    <Stack screenOptions={{ headerShown: false }}>
      <Stack.Screen name="sign-in" />
      <Stack.Screen name="create_one_free" />
      <Stack.Screen name="forgot-password" />
      <Stack.Screen name="sso-callback" options={{ gestureEnabled: false }} />
      <Stack.Screen name="auth-callback" options={{ gestureEnabled: false }} />
    </Stack>
  )
}
