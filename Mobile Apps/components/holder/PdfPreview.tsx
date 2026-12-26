import { forwardRef, useImperativeHandle } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import type { PdfPreviewHandle, PdfPreviewProps } from './PdfPreview.types'

const PdfPreview = forwardRef<PdfPreviewHandle, PdfPreviewProps>(function PdfPreview(_props, ref) {
  useImperativeHandle(ref, () => ({ setPage: () => undefined }), [])

  return (
    <View style={s.container}>
      <Text style={s.message}>PDF preview is available in the CertifyVault mobile app.</Text>
    </View>
  )
})

export default PdfPreview

const s = StyleSheet.create({
  container: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
  message: { maxWidth: 420, textAlign: 'center', color: '#FFFFFF', fontSize: 14, lineHeight: 20 },
})
