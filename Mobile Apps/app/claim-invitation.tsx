import { Redirect, useLocalSearchParams } from 'expo-router'

export default function ClaimInvitationRoute() {
  const { claimId, token } = useLocalSearchParams<{ claimId?: string; token?: string }>()
  if (!claimId || !token) return <Redirect href="/(holder)/claims" />

  return (
    <Redirect
      href={{
        pathname: '/(holder)/claims',
        params: { claimId, token },
      }}
    />
  )
}
