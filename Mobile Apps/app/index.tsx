import { Redirect } from 'expo-router';
import { useAuth } from '@clerk/expo';
import { FullScreenLoader } from '@/components/auth/AuthUI';

export default function Index() {
  const { isLoaded, isSignedIn } = useAuth();

  // Wait for Clerk to restore the session from secure storage, then send a
  // signed-in user to their role dashboard; everyone else sees the landing page.
  if (!isLoaded) return <FullScreenLoader />;
  if (isSignedIn) return <Redirect href="/(auth)/auth-callback" />;
  return <Redirect href="/(tabs)/home" />;
}
