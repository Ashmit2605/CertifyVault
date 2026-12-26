export interface PdfPreviewHandle {
  setPage(page: number): void
}

export interface PdfPreviewProps {
  uri: string
  scale: number
  onLoadComplete(pages: number): void
  onPageChanged(page: number): void
  onError(message: string): void
}
