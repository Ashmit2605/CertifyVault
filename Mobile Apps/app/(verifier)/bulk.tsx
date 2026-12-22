/**
 * Verify multiple credentials from a CSV (website: /verifierdashboard/bulk).
 * The file is read on the device and each row is looked up in local sample
 * data. The website's wide results table becomes a list of cards.
 */
import { useEffect, useRef, useState } from 'react'
import { Share, StyleSheet, Text, View } from 'react-native'
import * as DocumentPicker from 'expo-document-picker'
import { File } from 'expo-file-system'
import { H } from '@/constants/dashboardTheme'
import { Banner, Button, HolderScreen, StatusPill } from '@/components/dashboard/ui'
import {
  MAX_BULK_CSV_BYTES,
  MAX_BULK_VERIFICATIONS,
  bulkResultsCsv,
  checkSampleCredential,
  parseBulkCredentialCsv,
  parseCredentialReference,
  safeReference,
  statusText,
  type BulkReference,
  type BulkResult,
} from '@/components/verifier/credentialCheck'
import { Heading, InfoBox, Panel, SampleNotice, v } from '@/components/verifier/ui'

const CSV_TYPES = ['text/csv', 'text/comma-separated-values', 'application/csv', 'application/vnd.ms-excel', 'text/plain']
const errorText = (error: unknown, fallback: string) => (error instanceof Error ? error.message : fallback)

function ResultCard({ item }: { item: BulkResult }) {
  const { result, error } = item
  return (
    <View style={s.result}>
      <View style={s.resultHead}>
        <Text style={v.small}>CSV row {item.lineNumber}</Text>
        {result
          ? <StatusPill label={result.valid ? 'Verified' : statusText(result.status)} tone={result.valid ? 'green' : 'amber'} />
          : <StatusPill label="Error" tone="red" />}
      </View>
      <Text style={s.id} selectable>{item.certificateId ?? safeReference(item.input)}</Text>
      {result ? (
        <>
          <Text style={v.small}>{result.credential.title}</Text>
          <Text style={v.small}>
            Signed proof: {result.signedProofValid ? 'Valid' : 'Invalid'} · Blockchain: {statusText(result.blockchainProofStatus)}
          </Text>
        </>
      ) : null}
      {error ? <Text style={s.error}>{error}</Text> : null}
    </View>
  )
}

export default function BulkVerification() {
  const [fileName, setFileName] = useState('')
  const [references, setReferences] = useState<BulkReference[]>([])
  const [results, setResults] = useState<BulkResult[]>([])
  const [error, setError] = useState('')
  const [verifying, setVerifying] = useState(false)
  const mounted = useRef(true)

  useEffect(() => {
    mounted.current = true
    return () => { mounted.current = false }
  }, [])

  const chooseFile = async () => {
    try {
      // Read the picked file directly: Expo Go can't read the picker's cached copy.
      const picked = await DocumentPicker.getDocumentAsync({ type: CSV_TYPES, copyToCacheDirectory: false })
      if (picked.canceled) return
      const file = picked.assets[0]
      setError('')
      setResults([])
      setReferences([])
      setFileName('')
      if (!file.name.toLowerCase().endsWith('.csv')) return setError('Choose a CSV file.')
      const source = new File(file.uri)
      if ((file.size ?? source.size ?? 0) > MAX_BULK_CSV_BYTES) return setError('The CSV must be no larger than 1 MB.')
      const text = await source.text().catch(() => { throw new Error('The CSV could not be read.') })
      setReferences(parseBulkCredentialCsv(text))
      setFileName(file.name)
    } catch (readError) {
      setError(errorText(readError, 'The CSV could not be read.'))
    }
  }

  const verifyBatch = async () => {
    setError('')
    setResults([])
    setVerifying(true)
    for (const { lineNumber, value } of references) {
      const row: BulkResult = { lineNumber, input: value }
      try {
        row.certificateId = parseCredentialReference(value).certificateId
        row.result = await checkSampleCredential(row.certificateId, 250)
      } catch (checkError) {
        row.error = errorText(checkError, 'This credential could not be verified.')
      }
      if (!mounted.current) return
      setResults(current => [...current, row])
    }
    setVerifying(false)
  }

  const exportCsv = () => {
    Share.share({ title: 'certifyvault-bulk-verification-results.csv', message: bulkResultsCsv(results) })
      .catch(shareError => setError(errorText(shareError, 'The results could not be shared.')))
  }

  const completed = results.length
  const verified = results.filter(item => item.result?.valid).length
  const errors = results.filter(item => item.error).length

  return (
    <HolderScreen>
      <Heading
        eyebrow="Batch verification"
        title="Verify multiple credentials"
        subtitle="Select a CSV containing certificate IDs or credential QR URLs to see each entry’s signed proof, lifecycle state, and available blockchain record."
      />

      <Panel>
        <InfoBox icon="document-text-outline" title="CSV format">
          <Text style={v.body}>
            Use one ID or URL per row, or include a <Text style={s.code}>certificate_id</Text> or{' '}
            <Text style={s.code}>credential_url</Text> column. Up to {MAX_BULK_VERIFICATIONS} entries and 1 MB per file.
          </Text>
          <Text style={v.small}>Rows are checked one at a time against sample data. The CSV stays on this device.</Text>
        </InfoBox>

        <Button label="Choose CSV" icon="document-attach-outline" variant="outline" disabled={verifying} onPress={() => void chooseFile()} />
        {fileName ? (
          <Text style={v.body} numberOfLines={2}>{fileName} · {references.length} credential{references.length === 1 ? '' : 's'}</Text>
        ) : null}
        <Button
          label={verifying ? `Checking ${completed} of ${references.length}…` : 'Verify batch'}
          icon="shield-checkmark-outline"
          loading={verifying}
          disabled={references.length === 0}
          onPress={() => void verifyBatch()}
        />
        {error ? <Banner tone="error">{error}</Banner> : null}

        {verifying ? (
          <View style={{ gap: 8 }}>
            <View style={s.resultHead}>
              <Text style={v.small}>Verifying credentials sequentially</Text>
              <Text style={v.small}>{completed}/{references.length}</Text>
            </View>
            <View
              style={s.track}
              accessibilityRole="progressbar"
              accessibilityLabel="Bulk verification progress"
              accessibilityValue={{ min: 0, max: references.length, now: completed }}
            >
              <View style={[s.fill, { width: `${(completed / references.length) * 100}%` }]} />
            </View>
          </View>
        ) : null}
      </Panel>

      {completed > 0 ? (
        <Panel>
          <View style={{ gap: 4 }}>
            <Text style={v.sectionTitle}>Batch results</Text>
            <Text style={v.small}>{verified} verified · {completed - verified - errors} not verified · {errors} errors</Text>
          </View>
          <SampleNotice>Sample results, not real verifications.</SampleNotice>
          {!verifying ? <Button label="Export CSV" icon="download-outline" variant="outline" onPress={exportCsv} /> : null}
          {results.map((item, index) => <ResultCard key={`${item.lineNumber}-${index}`} item={item} />)}
        </Panel>
      ) : null}
    </HolderScreen>
  )
}

const s = StyleSheet.create({
  code: { fontFamily: 'monospace', fontSize: 12.5, color: H.navy },
  track: { height: 8, borderRadius: 4, backgroundColor: H.soft, overflow: 'hidden' },
  fill: { height: '100%', borderRadius: 4, backgroundColor: H.brand },
  result: { borderTopWidth: 1, borderTopColor: H.border, paddingTop: 14, gap: 4 },
  resultHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  id: { fontFamily: 'monospace', fontSize: 13, fontWeight: '600', color: H.navy },
  error: { fontSize: 12.5, lineHeight: 18, color: H.roseDark },
})
