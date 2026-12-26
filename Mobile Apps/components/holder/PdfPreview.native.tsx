import { forwardRef, useImperativeHandle, useRef } from 'react'
import Pdf, { type PdfRef } from 'react-native-pdf'
import type { PdfPreviewHandle, PdfPreviewProps } from './PdfPreview.types'

const PdfPreview = forwardRef<PdfPreviewHandle, PdfPreviewProps>(function PdfPreview(
  { uri, scale, onLoadComplete, onPageChanged, onError },
  ref,
) {
  const pdfRef = useRef<PdfRef>(null)

  useImperativeHandle(ref, () => ({
    setPage: page => pdfRef.current?.setPage(page),
  }), [])

  return (
    <Pdf
      ref={pdfRef}
      source={{ uri, cache: true }}
      scale={scale}
      minScale={0.5}
      maxScale={3}
      fitPolicy={2}
      enablePaging
      enableDoubleTapZoom
      style={{ flex: 1, width: '100%', backgroundColor: '#3C3D40' }}
      onLoadComplete={onLoadComplete}
      onPageChanged={onPageChanged}
      onError={error => onError(error instanceof Error ? error.message : String(error))}
    />
  )
})

export default PdfPreview
