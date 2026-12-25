import { useState } from 'react'
import * as DocumentPicker from 'expo-document-picker'
import { Text } from 'react-native'
import { Banner, Button, HolderScreen } from '@/components/dashboard/ui'
import { Heading, Panel, v } from '@/components/verifier/ui'
import { createBulkVerification } from '@/lib/api/verification'
import { useApiToken } from '@/lib/api/useApiQuery'

export default function BulkVerification() {
  const requireToken = useApiToken()
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [job, setJob] = useState<{ jobId: string; status: string } | null>(null)

  const choosePdf = async () => {
    if (loading) return
    setError('')
    const picked = await DocumentPicker.getDocumentAsync({
      type: 'application/pdf',
      copyToCacheDirectory: true,
    })
    if (picked.canceled) return
    const file = picked.assets[0]
    if ((file.size ?? 0) > 25 * 1024 * 1024) {
      setError('The consolidated PDF must be 25 MB or smaller.')
      return
    }
    setLoading(true)
    try {
      const token = await requireToken()
      setJob(await createBulkVerification(token, { uri: file.uri, name: file.name, mimeType: file.mimeType }))
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'Could not start bulk verification.')
    } finally {
      setLoading(false)
    }
  }

  return (
    <HolderScreen>
      <Heading eyebrow="Batch verification" title="Verify multiple credentials" subtitle="Upload a consolidated PDF through the existing bulk verification service." />
      {error ? <Banner tone="error">{error}</Banner> : null}
      <Panel>
        <Text style={v.body}>Choose one PDF containing the certificates to verify. Maximum size: 25 MB.</Text>
        <Button label={loading ? 'Starting verification…' : 'Choose consolidated PDF'} icon="document-attach-outline" loading={loading} onPress={() => void choosePdf()} />
        {job ? (
          <>
            <Text style={v.sectionTitle}>Bulk verification started</Text>
            <Text style={v.body}>Job ID: {job.jobId}</Text>
            <Text style={v.body}>Status: {job.status}</Text>
          </>
        ) : null}
      </Panel>
    </HolderScreen>
  )
}
