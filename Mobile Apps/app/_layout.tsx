import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { ClerkProvider } from '@clerk/expo';
import { tokenCache } from '@clerk/expo/token-cache';
import 'react-native-reanimated';
import '../global.css';
import { clerkPublishableKey } from '@/lib/auth/config';

export const unstable_settings = {
  anchor: '(auth)',
};

if (!clerkPublishableKey) {
  throw new Error(
    'Missing EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY. Copy .env.example to .env and use the same Clerk publishable key as the website.',
  );
}

export default function RootLayout() {
  return (
    // Same Clerk instance as the website. tokenCache keeps the session in the
    // device keychain/keystore (expo-secure-store), so it survives restarts.
    <ClerkProvider publishableKey={clerkPublishableKey} tokenCache={tokenCache}>
      <Stack>
        <Stack.Screen name="(auth)" options={{ headerShown: false }} />
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        <Stack.Screen name="(verifier)" options={{ headerShown: false }} />
        <Stack.Screen name="(issuer)" options={{ headerShown: false }} />
        <Stack.Screen name="(holder)" options={{ headerShown: false }} />
        <Stack.Screen name="modal" options={{ presentation: 'modal', title: 'Modal' }} />
      </Stack>

      {/* Every screen has a light design, also when the phone is in dark mode. */}
      <StatusBar style="dark" />
    </ClerkProvider>
  );
}
