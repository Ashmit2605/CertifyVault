/** Certificate ID / credential link form (website VerificationInput). */
import { useState } from 'react'
import { StyleSheet, Text, TextInput, View } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { H } from '@/constants/dashboardTheme'
import { Button, Chip } from '@/components/dashboard/ui'
import { SAMPLE_CREDENTIAL_IDS } from '@/data/verifierMockData'
import { parseCredentialReference } from './credentialCheck'
import { InfoBox, v } from './ui'

export default function VerificationInput({ onVerify, loading }: { onVerify: (certificateId: string) => void; loading: boolean }) {
  const [value, setValue] = useState('')
  const [error, setError] = useState('')
  const [focused, setFocused] = useState(false)

  const submit = () => {
    if (loading) return
    try {
      const { certificateId } = parseCredentialReference(value)
      setError('')
      onVerify(certificateId)
    } catch (parseError) {
      setError(parseError instanceof Error ? parseError.message : 'Enter a valid credential.')
    }
  }
  const change = (next: string) => {
    setValue(next)
    setError('')
  }

  return (
    <View style={{ gap: 18 }}>
      <InfoBox icon="shield-checkmark-outline" title="Verify a credential’s proof">
        <Text style={v.body}>
          Enter its ID or paste the credential URL encoded in its QR code to see its signed proof, lifecycle status, and
          available blockchain record.
        </Text>
      </InfoBox>

      <View style={{ gap: 8 }}>
        <Text style={s.label}>Certificate ID or credential QR link</Text>
        <View style={[s.field, focused && { borderColor: H.brand }, !!error && { borderColor: H.red }]}>
          <Ionicons name="link-outline" size={17} color={H.muted2} />
          <TextInput
            value={value}
            onChangeText={change}
            onFocus={() => setFocused(true)}
            onBlur={() => setFocused(false)}
            onSubmitEditing={submit}
            editable={!loading}
            placeholder="CV-2026-… or https://…"
            placeholderTextColor={H.muted3}
            autoCapitalize="none"
            autoCorrect={false}
            returnKeyType="go"
            accessibilityLabel="Certificate ID or credential QR link"
            style={s.input}
          />
        </View>
        {error
          ? <Text style={s.error} accessibilityRole="alert">{error}</Text>
          : <Text style={v.small}>Private credentials require a permitted share link. No document is uploaded by this check.</Text>}
      </View>

      <Button label={loading ? 'Checking proof…' : 'Verify credential'} icon="shield-checkmark-outline" loading={loading} onPress={submit} />

      <View style={{ gap: 8 }}>
        <Text style={v.small}>Sample IDs to try</Text>
        <View style={s.chips}>
          {SAMPLE_CREDENTIAL_IDS.map(sample => (
            <Chip
              key={sample.certificateId}
              label={sample.label}
              active={value === sample.certificateId}
              onPress={() => { if (!loading) change(sample.certificateId) }}
            />
          ))}
        </View>
      </View>
    </View>
  )
}

const s = StyleSheet.create({
  label: { fontSize: 14, fontWeight: '600', color: H.navy },
  field: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 48, paddingHorizontal: 14, borderRadius: 12, borderWidth: 1, borderColor: '#DCE3F0', backgroundColor: '#FFFFFF' },
  input: { flex: 1, paddingVertical: 10, fontSize: 14, color: H.navy },
  error: { fontSize: 13, lineHeight: 18, color: H.roseDark },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
})
